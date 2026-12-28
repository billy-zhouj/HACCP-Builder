#!/usr/bin/env node
// Applies Phase 2A post-backfill constraints AFTER backfill and data checks pass.
// Usage: node scripts/apply-phase2a-constraints.mjs --confirm-backfill-done [--url=...]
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

if (args['confirm-backfill-done'] !== 'true' && args['confirm-backfill-done'] !== true) {
  console.error('ERROR: pass --confirm-backfill-done after running scripts/backfill-phase2a.mjs');
  process.exit(2);
}

const url = args.url || process.env.DATABASE_URL;
if (!url) {
  console.error('ERROR: DATABASE_URL env or --url=... required');
  process.exit(2);
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

async function main() {
  const nullRow = (
    await prisma.$queryRawUnsafe(`
      SELECT
        count(*) FILTER (WHERE "organizationId" IS NULL)::int AS org_null,
        count(*) FILTER (WHERE "siteId" IS NULL)::int AS site_null,
        count(*) FILTER (WHERE "createdById" IS NULL)::int AS creator_null
      FROM "Plan"
    `)
  )[0];
  const multiDraft = Number(
    (
      await prisma.$queryRawUnsafe(`
        SELECT count(*)::int AS n FROM (
          SELECT "planId" FROM "PlanRevision" WHERE status = 'DRAFT' GROUP BY "planId" HAVING count(*) > 1
        ) t
      `)
    )[0].n,
  );

  if (Number(nullRow.org_null) || Number(nullRow.site_null) || Number(nullRow.creator_null) || multiDraft > 0) {
    console.error('Refusing to apply constraints before data is clean:', { nullRow, multiDraft });
    process.exit(1);
  }

  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS one_draft_revision_per_plan ON "PlanRevision" ("planId") WHERE status = 'DRAFT'`,
  );
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "Plan" ALTER COLUMN "organizationId" SET NOT NULL, ALTER COLUMN "siteId" SET NOT NULL, ALTER COLUMN "createdById" SET NOT NULL`,
  );

  const verify = await prisma.$queryRawUnsafe(`
    SELECT
      (SELECT count(*) FROM pg_indexes WHERE indexname = 'one_draft_revision_per_plan')::int AS idx_exists,
      (SELECT count(*) FROM information_schema.columns WHERE table_name='Plan' AND column_name='organizationId' AND is_nullable='NO')::int AS org_notnull
  `);
  console.log(JSON.stringify({ ok: true, verify: verify[0] }, null, 2));
}

main()
  .catch((err) => {
    console.error('CONSTRAINT APPLICATION FAILED:', err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
