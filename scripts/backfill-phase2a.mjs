#!/usr/bin/env node
// Phase 2A batched data backfill (V2 §7 2A.2). Safe to re-run (idempotent).
//
// What it does (each batch of `--batch-size` Plans, default 50):
//   1. Plan.organizationId IS NULL -> find/create personal Organization (isPersonal=true,
//      personalOwnerId=userId) + default Site + active org-wide ORG_ADMIN Membership.
//   2. Plan with organizationId but siteId NULL -> attach to org's default Site (created if none).
//   3. Plan.createdById NULL -> backfill = userId (dual-write preserved).
//   4. Multiple DRAFT PlanRevisions -> keep latest revision (tie-break newest createdAt),
//      mark the others SUPERSEDED. Missing DRAFT -> create one with max(revision)+1
//      (never renumbering FROZEN/APPROVED history).
//   5. Link Plan-level ImportBatch rows with revisionId IS NULL to the current DRAFT revision.
//   6. Guarantee original Plan.userId owner has active in-scope AUTHOR/ORG_ADMIN membership
//      (so read/write survives even after Plan.userId is later dropped).
//
// Safety & preconditions:
//   - REQUIRES --confirm-backup-file=<path> pointing to an existing non-empty backup file.
//   - Runs inside per-batch transactions with post-write assertions; ANY assertion
//     failure rolls back the batch and exits non-zero.
//   - Never executes DDL (run scripts/apply-phase2a-constraints.mjs afterwards).
//
// Usage:
//   node scripts/backfill-phase2a.mjs --url="$DATABASE_URL" --confirm-backup-file=/path/pg_dump.dump
//   node scripts/backfill-phase2a.mjs --confirm-backup-file=/path/backup.dump --dry-run
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(
  fs.existsSync(path.join(process.cwd(), 'node_modules', '@prisma', 'client'))
    ? path.join(process.cwd(), 'package.json')
    : import.meta.url,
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
  console.error('ERROR: DATABASE_URL env or --url=... required');
  process.exit(2);
}
const backupFile = args['confirm-backup-file'];
if (!backupFile) {
  console.error('ERROR: missing --confirm-backup-file=<path> (refusing backfill without verified backup)');
  process.exit(2);
}
const resolvedBackup = path.resolve(backupFile);
if (!fs.existsSync(resolvedBackup) || !fs.statSync(resolvedBackup).isFile() || fs.statSync(resolvedBackup).size <= 0) {
  console.error(`ERROR: --confirm-backup-file does not exist or is empty: ${resolvedBackup}`);
  process.exit(2);
}

const dryRun = args['dry-run'] === 'true' || args['dry-run'] === true;
const batchSize = Math.min(500, Math.max(1, Number(args['batch-size'] || 50)));
const prisma = new PrismaClient({ datasources: { db: { url } } });

const READ_ROLES = new Set(['ORG_ADMIN', 'AUTHOR', 'EVALUATOR', 'RESPONSIBLE', 'REVIEWER', 'APPROVER']);
const WRITE_ROLES = new Set(['ORG_ADMIN', 'AUTHOR']);

function isActive(m, now) {
  return m.activeFrom.getTime() <= now && (!m.activeTo || m.activeTo.getTime() > now);
}

async function processPlan(tx, planRow, stats, nowDate) {
  const now = nowDate.getTime();
  const ownerId = planRow.userId;
  let organizationId = planRow.organizationId;
  let siteId = planRow.siteId;

  if (!organizationId) {
    let org = await tx.organization.findUnique({ where: { personalOwnerId: ownerId } });
    if (!org) {
      org = await tx.organization.create({
        data: { name: '个人空间', isPersonal: true, personalOwnerId: ownerId, sodEnabled: true },
      });
      stats.personalSpacesCreated++;
    } else if (!org.isPersonal) {
      await tx.organization.update({ where: { id: org.id }, data: { isPersonal: true } });
      stats.organizationsFixed++;
    }
    organizationId = org.id;

    let site = await tx.site.findFirst({ where: { organizationId }, orderBy: { createdAt: 'asc' } });
    if (!site) {
      site = await tx.site.create({ data: { organizationId, name: '默认场所' } });
      stats.sitesCreated++;
    }
    siteId = site.id;
  } else if (!siteId) {
    let site = await tx.site.findFirst({ where: { organizationId }, orderBy: { createdAt: 'asc' } });
    if (!site) {
      site = await tx.site.create({ data: { organizationId, name: '默认场所' } });
      stats.sitesCreated++;
    }
    siteId = site.id;
  }

  // Ensure owner has an active org-wide ORG_ADMIN membership in their personal space.
  const isPersonalSpaceOrg = (await tx.organization.findUnique({ where: { id: organizationId }, select: { isPersonal: true } }))?.isPersonal;
  const ownerMemberships = await tx.membership.findMany({
    where: { organizationId, userId: ownerId },
  });
  const activeOwnerMemberships = ownerMemberships.filter((m) => isActive(m, now));

  if (isPersonalSpaceOrg) {
    const orgAdmin = activeOwnerMemberships.find((m) => m.role === 'ORG_ADMIN' && m.siteId === null);
    if (!orgAdmin) {
      const inactiveAdmin = ownerMemberships.find((m) => m.role === 'ORG_ADMIN' && m.siteId === null);
      if (inactiveAdmin) {
        await tx.membership.update({ where: { id: inactiveAdmin.id }, data: { activeFrom: nowDate, activeTo: null } });
      } else {
        await tx.membership.create({
          data: { organizationId, userId: ownerId, role: 'ORG_ADMIN', siteId: null, activeFrom: nowDate, activeTo: null },
        });
      }
      stats.ownerMembershipsAdded++;
    }
  }

  const freshOwnerMemberships = await tx.membership.findMany({ where: { organizationId, userId: ownerId } });
  const activeFreshOwner = freshOwnerMemberships.filter((m) => isActive(m, now));
  const inScope = (m) => m.siteId === null || m.siteId === siteId;
  const ownerCanWriteByMembership = activeFreshOwner.some((m) => inScope(m) && WRITE_ROLES.has(m.role));
  if (!ownerCanWriteByMembership) {
    await tx.membership.create({
      data: {
        organizationId,
        userId: ownerId,
        role: 'AUTHOR',
        siteId: siteId ?? null,
        activeFrom: nowDate,
        activeTo: null,
      },
    });
    stats.ownerMembershipsAdded++;
  }

  // Update Plan organizationId/siteId/createdById (dual-write userId untouched).
  const data = {};
  if (planRow.organizationId !== organizationId) data.organizationId = organizationId;
  if (planRow.siteId !== siteId) data.siteId = siteId;
  if (!planRow.createdById) data.createdById = ownerId;
  if (Object.keys(data).length) {
    await tx.plan.update({ where: { id: planRow.id }, data });
    stats.plansUpdated++;
  }

  // Ensure at least one active ORG_ADMIN / AUTHOR in the plan scope.
  const allOrgMembers = await tx.membership.findMany({
    where: { organizationId, role: { in: ['ORG_ADMIN', 'AUTHOR'] } },
  });
  if (!allOrgMembers.some((m) => isActive(m, now) && (m.siteId === null || m.siteId === siteId))) {
    await tx.membership.create({
      data: { organizationId, userId: ownerId, role: 'ORG_ADMIN', siteId: null, activeFrom: nowDate, activeTo: null },
    });
    stats.orgAdminBackfilled++;
  }

  // DRAFT cleanup / fill.
  const revisions = await tx.planRevision.findMany({
    where: { planId: planRow.id },
    orderBy: [{ revision: 'desc' }, { createdAt: 'desc' }],
  });
  const drafts = revisions.filter((r) => r.status === 'DRAFT');
  let currentDraftId;
  if (drafts.length > 1) {
    const keep = drafts[0];
    const extra = drafts.slice(1);
    await tx.planRevision.updateMany({
      where: { id: { in: extra.map((d) => d.id) } },
      data: { status: 'SUPERSEDED' },
    });
    stats.draftsSuperseded += extra.length;
    currentDraftId = keep.id;
  } else if (drafts.length === 1) {
    currentDraftId = drafts[0].id;
  } else {
    const maxRev = revisions.length ? revisions[0].revision : 0;
    const created = await tx.planRevision.create({
      data: {
        planId: planRow.id,
        revision: maxRev + 1,
        parentId: revisions.length ? revisions[0].id : null,
        status: 'DRAFT',
        purpose: 'INITIAL',
        note: '2A 回填补建当前草稿修订',
        createdById: planRow.createdById || ownerId,
      },
    });
    stats.draftsCreated++;
    currentDraftId = created.id;
  }

  // Link Plan-level ImportBatch rows lacking revisionId.
  const linked = await tx.importBatch.updateMany({
    where: { planId: planRow.id, revisionId: null },
    data: { revisionId: currentDraftId },
  });
  stats.batchesLinked += linked.count;

  // Post-write assertions inside the same transaction (any throw rolls back).
  const draftCount = await tx.planRevision.count({ where: { planId: planRow.id, status: 'DRAFT' } });
  if (draftCount !== 1) throw new Error(`Plan ${planRow.id} DRAFT count after backfill = ${draftCount} (expected 1)`);

  const finalMembers = await tx.membership.findMany({
    where: { organizationId, role: { in: ['ORG_ADMIN', 'AUTHOR'] } },
  });
  if (!finalMembers.some((m) => isActive(m, now) && (m.siteId === null || m.siteId === siteId))) {
    throw new Error(`Plan ${planRow.id} has no active ORG_ADMIN/AUTHOR member after backfill`);
  }

  const ownerFinal = await tx.membership.findMany({ where: { organizationId, userId: ownerId } });
  const ownerCanRead = ownerFinal.some((m) => isActive(m, now) && (m.siteId === null || m.siteId === siteId) && READ_ROLES.has(m.role));
  const ownerCanWrite = ownerFinal.some((m) => isActive(m, now) && (m.siteId === null || m.siteId === siteId) && WRITE_ROLES.has(m.role));
  if (!ownerCanRead || !ownerCanWrite) {
    throw new Error(`Plan ${planRow.id} original owner ${ownerId} lost read/write membership`);
  }

  stats.plansProcessed++;
}

async function main() {
  const stats = {
    plansProcessed: 0,
    plansUpdated: 0,
    personalSpacesCreated: 0,
    organizationsFixed: 0,
    sitesCreated: 0,
    ownerMembershipsAdded: 0,
    orgAdminBackfilled: 0,
    draftsSuperseded: 0,
    draftsCreated: 0,
    batchesLinked: 0,
    batchesCommitted: 0,
  };

  let cursor = null;
  const nowDate = new Date();
  const batchSummaries = [];

  while (true) {
    const batch = await prisma.plan.findMany({
      where: cursor ? { id: { gt: cursor } } : {},
      orderBy: { id: 'asc' },
      take: batchSize,
      select: { id: true, userId: true, createdById: true, organizationId: true, siteId: true },
    });
    if (!batch.length) break;
    cursor = batch[batch.length - 1].id;

    const before = { ...stats };
    let resultStats = stats;
    try {
      await prisma.$transaction(
        async (tx) => {
          for (const p of batch) {
            await processPlan(tx, p, resultStats, nowDate);
          }
          if (dryRun) {
            const snapshot = { ...resultStats };
            const err = new Error('DRY_RUN_ROLLBACK');
            err.__dryRunStats = snapshot;
            throw err;
          }
          return resultStats;
        },
        { timeout: 120000, maxWait: 15000 },
      );
      stats.batchesCommitted++;
      batchSummaries.push({ lastPlanId: cursor, size: batch.length, ok: true, dryRun });
    } catch (err) {
      if (err && err.__dryRunStats) {
        // Accumulate dry-run counters without committing writes.
        const dryStats = err.__dryRunStats;
        dryStats.batchesCommitted = stats.batchesCommitted + 1;
        Object.assign(stats, dryStats);
        batchSummaries.push({ lastPlanId: cursor, size: batch.length, ok: true, dryRun: true });
        continue;
      }
      console.error(`BATCH FAILED (rolled back) near lastPlanId=${cursor}:`, err?.message || err);
      throw err;
    }
  }

  // Global verification (non-dry-run) after backfill completes.
  if (!dryRun) {
    const remainingNullOrg = await prisma.plan.count({ where: { organizationId: null } });
    const remainingNullSite = await prisma.plan.count({ where: { siteId: null } });
    const remainingNullCreator = await prisma.plan.count({ where: { createdById: null } });
    const multiDraftGroups = await prisma.$queryRawUnsafe(`
      SELECT count(*)::int AS n FROM (
        SELECT "planId" FROM "PlanRevision" WHERE status = 'DRAFT' GROUP BY "planId" HAVING count(*) > 1
      ) t
    `);
    const multiDraftCount = Number(multiDraftGroups?.[0]?.n || 0);
    if (remainingNullOrg || remainingNullSite || remainingNullCreator || multiDraftCount) {
      throw new Error(
        `Post-backfill global check failed: nullOrg=${remainingNullOrg}, nullSite=${remainingNullSite}, nullCreator=${remainingNullCreator}, multiDraftPlans=${multiDraftCount}`,
      );
    }
    stats.globalCheck = {
      remainingNullOrg,
      remainingNullSite,
      remainingNullCreator,
      plansWithMultipleDrafts: multiDraftCount,
    };
  }

  return {
    ok: true,
    dryRun,
    batchSize,
    backupFile: resolvedBackup,
    backupBytes: fs.statSync(resolvedBackup).size,
    ...stats,
  };
}

main()
  .then((res) => {
    console.log(JSON.stringify(res, null, 2));
  })
  .catch((err) => {
    console.error('BACKFILL FAILED:', err?.stack || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
