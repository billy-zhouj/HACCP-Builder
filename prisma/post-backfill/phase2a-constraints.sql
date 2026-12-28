-- Phase 2A post-backfill database constraints (V2 ADR-002, §7 2A.4).
-- NEVER place these in prisma/migrations/ executed automatically by Render's
-- `prisma migrate deploy` on boot: applying them before backfill on a database
-- with NULL organizationId or multiple DRAFT revisions would fail and block deploy.
-- Execute via: node scripts/apply-phase2a-constraints.mjs --confirm-backfill-done
-- (after scripts/backfill-phase2a.mjs has passed its global verification).

CREATE UNIQUE INDEX IF NOT EXISTS one_draft_revision_per_plan
  ON "PlanRevision" ("planId") WHERE status = 'DRAFT';

ALTER TABLE "Plan"
  ALTER COLUMN "organizationId" SET NOT NULL,
  ALTER COLUMN "siteId" SET NOT NULL,
  ALTER COLUMN "createdById" SET NOT NULL;
