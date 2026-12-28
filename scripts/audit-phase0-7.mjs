#!/usr/bin/env node
// Phase 0.7 — Read-only production/development data volume & ownership audit.
//
// Safety:
//   * Runs everything inside ONE explicit READ ONLY transaction and asserts
//     `SHOW transaction_read_only` = 'on' before executing any SELECT.
//   * Sets a 20s statement_timeout so a slow query cannot hang.
//   * Never outputs row contents, emails, study names or document text — only
//     aggregate counts and email *domain* names.
//
// Usage:
//   node scripts/audit-phase0-7.mjs [--url=postgresql://...] [--label=local-dev] [--out=report.json]
// On Render Shell (DATABASE_URL already set in environment):
//   node scripts/audit-phase0-7.mjs --label=production --out=/tmp/audit-0.7.json
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

// Resolve @prisma/client from cwd first so this file also works when copied to /tmp in Render Shell.
const require = createRequire(
  (fs.existsSync(path.join(process.cwd(), 'node_modules', '@prisma', 'client'))
    ? path.join(process.cwd(), 'package.json')
    : import.meta.url),
);
const { PrismaClient } = require('@prisma/client');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  }),
);

const url = args.url || process.env.DATABASE_URL;
if (!url) {
  console.error('ERROR: DATABASE_URL env or --url=... is required');
  process.exit(2);
}

const safeTarget = (() => {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return '(unparseable URL)';
  }
})();

const prisma = new PrismaClient({ datasources: { db: { url } } });

async function scalarCount(tx, sql, params = []) {
  const rows = await tx.$queryRawUnsafe(sql, ...params);
  const v = rows?.[0]?.c;
  return typeof v === 'bigint' ? Number(v) : Number(v ?? 0);
}

async function existingTables(tx, names) {
  const rows = await tx.$queryRawUnsafe(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const set = new Set(rows.map((r) => r.tablename));
  return Object.fromEntries(names.map((n) => [n, set.has(n)]));
}

const TABLES = [
  'Plan', 'PlanRevision', 'Organization', 'User', 'Membership',
  'HaccpStudy', 'StudyRevision', 'SemanticEvent', 'StudyFact', 'StudyFactReview', 'StudyFactSource', 'StudyScope',
  'FieldCandidate', 'FactVersion', 'FactSource', 'ReviewRecord', 'SourceAnchor',
  'ImportBatch', 'SourceDocument', 'SourceFile', 'SourceFileVersion',
  'PlanEvidence', 'EvidenceReview', 'PlanAssessment',
];

async function runAudit() {
  const report = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 20000');
    const roRows = await tx.$queryRawUnsafe('SHOW transaction_read_only');
    const readOnly = roRows?.[0]?.transaction_read_only;
    if (readOnly !== 'on') throw new Error(`Refusing to audit: transaction_read_only=${readOnly}`);

    const serverVersion = (await tx.$queryRawUnsafe('SHOW server_version'))?.[0]?.server_version;
    const tables = await existingTables(tx, TABLES);

    const countIf = async (table, sql) => (tables[table] ? scalarCount(tx, sql) : null);

    const coreCounts = {};
    for (const t of TABLES) {
      coreCounts[t] = tables[t] ? await scalarCount(tx, `SELECT count(*)::bigint AS c FROM "${t}"`) : null;
    }

    // ImportBatch ownership breakdown (planId vs studyRevisionId)
    const importBatchOwnership = tables.ImportBatch
      ? (await tx.$queryRawUnsafe(`
          SELECT
            count(*) FILTER (WHERE "planId" IS NOT NULL AND "studyRevisionId" IS NULL)::int AS "planOnly",
            count(*) FILTER (WHERE "planId" IS NULL AND "studyRevisionId" IS NOT NULL)::int AS "studyOnly",
            count(*) FILTER (WHERE "planId" IS NOT NULL AND "studyRevisionId" IS NOT NULL)::int AS "both",
            count(*) FILTER (WHERE "planId" IS NULL AND "studyRevisionId" IS NULL)::int AS "neither",
            count(DISTINCT "planId")::int AS "distinctPlans",
            count(DISTINCT "studyRevisionId")::int AS "distinctStudyRevisions"
          FROM "ImportBatch"
        `))[0]
      : null;

    // FieldCandidate / FactVersion / ReviewRecord ownership via planId / batch
    const legacyFactOwnership = {
      FieldCandidate: tables.FieldCandidate
        ? (await tx.$queryRawUnsafe(`SELECT count(*)::int AS total, count("planId")::int AS with_plan, count(DISTINCT "planId")::int AS distinct_plans FROM "FieldCandidate"`))[0]
        : null,
      FactVersion: tables.FactVersion
        ? (await tx.$queryRawUnsafe(`SELECT count(*)::int AS total, count("planId")::int AS with_plan, count(DISTINCT "planId")::int AS distinct_plans FROM "FactVersion"`))[0]
        : null,
      ReviewRecord: tables.ReviewRecord
        ? (await tx.$queryRawUnsafe(`
            SELECT count(*)::int AS total,
              count(*) FILTER (WHERE b."planId" IS NOT NULL)::int AS on_plan_batch,
              count(*) FILTER (WHERE b."studyRevisionId" IS NOT NULL)::int AS on_study_batch
            FROM "ReviewRecord" r LEFT JOIN "ImportBatch" b ON b.id = r."batchId"
          `))[0]
        : null,
    };

    // PlanRevision DRAFT distribution
    const planDraftHealth = tables.Plan
      ? (await tx.$queryRawUnsafe(`
          SELECT
            count(*)::int AS total_plans,
            count(*) FILTER (WHERE "organizationId" IS NULL)::int AS org_null_plans,
            count(*) FILTER (WHERE "siteId" IS NULL)::int AS site_null_plans,
            count(*) FILTER (WHERE "organizationId" IS NULL OR "siteId" IS NULL)::int AS org_or_site_null_plans
          FROM "Plan"
        `))[0]
      : null;

    let draftRevisionStats = null;
    if (tables.Plan && tables.PlanRevision) {
      draftRevisionStats = (await tx.$queryRawUnsafe(`
        WITH per_plan AS (
          SELECT p.id, count(r.id) FILTER (WHERE r.status = 'DRAFT')::int AS drafts, count(r.id)::int AS revisions
          FROM "Plan" p LEFT JOIN "PlanRevision" r ON r."planId" = p.id
          GROUP BY p.id
        )
        SELECT
          count(*) FILTER (WHERE drafts > 1)::int AS plans_with_multiple_drafts,
          COALESCE(max(drafts), 0)::int AS max_drafts_on_single_plan,
          count(*) FILTER (WHERE drafts = 0)::int AS plans_without_draft,
          count(*) FILTER (WHERE revisions = 0)::int AS plans_without_any_revision,
          COALESCE((SELECT sum(cnt) FROM (
            SELECT count(*)::int AS cnt FROM "PlanRevision" WHERE status='DRAFT' GROUP BY "planId" HAVING count(*) > 1
          ) extra), 0)::int AS extra_draft_rows
        FROM per_plan
      `))[0];
    }

    const revisionStatusCounts = tables.PlanRevision
      ? Object.fromEntries((await tx.$queryRawUnsafe(`SELECT status, count(*)::int AS c FROM "PlanRevision" GROUP BY status ORDER BY status`)).map((r) => [r.status, r.c]))
      : null;

    // Attribution distribution by email domain (no raw emails or names emitted)
    const classifyDomain = (domain) => {
      const d = (domain || '').toLowerCase();
      return d === 'example.test' || d.endsWith('.test') || d === 'example.com' || d === 'test.local' ? 'internal_test_domain' : 'other_domain';
    };
    const domainBreakdown = (rows, key) => {
      const domains = {};
      let internalTest = 0;
      let other = 0;
      for (const r of rows) {
        const domain = (r.domain || 'unknown').toLowerCase();
        domains[domain] = (domains[domain] || 0) + Number(r[key]);
        if (classifyDomain(domain) === 'internal_test_domain') internalTest += Number(r[key]);
        else other += Number(r[key]);
      }
      return { internalTest, other, byDomain: Object.fromEntries(Object.entries(domains).sort((a, b) => b[1] - a[1]).slice(0, 20)) };
    };

    const studyAttribution = tables.HaccpStudy && tables.User
      ? domainBreakdown(await tx.$queryRawUnsafe(`
          SELECT lower(split_part(u.email, '@', 2)) AS domain, count(s.id)::int AS n
          FROM "HaccpStudy" s LEFT JOIN "User" u ON u.id = s."createdById"
          GROUP BY 1
        `), 'n')
      : null;

    const studyOrgAttribution = tables.HaccpStudy
      ? (await tx.$queryRawUnsafe(`
          SELECT count(DISTINCT "organizationId")::int AS distinct_orgs, count(DISTINCT "siteId")::int AS distinct_sites, count(DISTINCT "createdById")::int AS distinct_creators FROM "HaccpStudy"
        `))[0]
      : null;

    const planAttribution = tables.Plan && tables.User
      ? domainBreakdown(await tx.$queryRawUnsafe(`
          SELECT lower(split_part(u.email, '@', 2)) AS domain, count(p.id)::int AS n
          FROM "Plan" p LEFT JOIN "User" u ON u.id = p."userId"
          GROUP BY 1
        `), 'n')
      : null;

    // Accounts with non-internal domains that own HaccpStudy
    const externalStudyOwners = tables.HaccpStudy && tables.User
      ? (await tx.$queryRawUnsafe(`
          SELECT count(DISTINCT u.id)::int AS user_count
          FROM "HaccpStudy" s JOIN "User" u ON u.id = s."createdById"
          WHERE NOT (lower(split_part(u.email, '@', 2)) = 'example.test' OR lower(split_part(u.email, '@', 2)) LIKE '%.test')
        `))[0].user_count
      : null;

    // SemanticEvent append-only trigger presence (blocks DELETE/UPDATE even in cleanup)
    const triggerRows = await tx.$queryRawUnsafe(`
      SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE (t.tgname = 'deny_m1_audit_change' OR t.tgname = 'semantic_history') AND p.proname IN ('deny_m1_audit_change', 'deny_semantic_event_change') AND t.tgenabled <> 'D'
    `);
    const semanticEventAppendOnlyTrigger = Number(triggerRows?.[0]?.n || 0) > 0;

    // FKs referencing Plan with non-CASCADE delete rules (cleanup blockers check)
    const planRestrictFks = tables.Plan
      ? await tx.$queryRawUnsafe(`
          SELECT conrelid::regclass::text AS child_table, conname, confdeltype
          FROM pg_constraint
          WHERE contype = 'f' AND confrelid = '"Plan"'::regclass AND confdeltype NOT IN ('c', 'a')
          ORDER BY 1
        `)
      : [];

    return {
      readOnlyTransactionVerified: readOnly === 'on',
      serverVersion,
      coreCounts,
      importBatchOwnership,
      legacyFactOwnership,
      planDraftHealth,
      draftRevisionStats,
      revisionStatusCounts,
      attribution: {
        studyByCreatorEmailDomain: studyAttribution,
        studyOrgSpread: studyOrgAttribution,
        externalDomainStudyOwnerCount: externalStudyOwners === null ? null : Number(externalStudyOwners),
        planByOwnerEmailDomain: planAttribution,
      },
      cleanupConstraints: {
        semanticEventAppendOnlyTriggerPresent: semanticEventAppendOnlyTrigger,
        nonCascadeForeignKeysToPlan: planRestrictFks.map((r) => `${r.child_table} (${r.confname}, confdeltype=${r.confdeltype})`),
      },
    };
  }, { timeout: 120000 });

  // Convert any int JSON fields cleanly (already numbers via ::int / Number())
  report.meta = {
    label: args.label || (safeTarget.includes('localhost') || safeTarget.includes('127.0.0.1') ? 'local-database' : 'remote-database'),
    auditedAt: new Date().toISOString(),
    targetWithoutCredentials: safeTarget,
    decisionRule:
      'B0 (archive & retire without migrator) if HaccpStudy=0 OR (HaccpStudy rows all belong to internal test domains/accounts and product owner confirms no retention needed). Otherwise B1 (write scripts/migrate-v3.ts).',
  };
  return report;
}

runAudit()
  .then((r) => {
    const json = JSON.stringify(r, null, 2);
    if (args.out) {
      fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
      fs.writeFileSync(args.out, json + '\n', 'utf8');
      console.error(`Wrote audit report to ${args.out}`);
    }
    console.log(json);
  })
  .catch((err) => {
    console.error('AUDIT FAILED (rolled back, no writes executed):', err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
