BEGIN;
ALTER TABLE "Hazard"
  ADD COLUMN "significance" TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "controlMethod" TEXT,
  ADD COLUMN "managementMode" TEXT NOT NULL DEFAULT 'AUTO',
  ADD COLUMN "actionCriterion" TEXT,
  ADD COLUMN "otherCriterion" TEXT,
  ADD COLUMN "monitoringTasks" JSONB;
-- Preserve all historical ratings and booleans. Their provenance cannot be inferred.
ALTER TABLE "Hazard" ALTER COLUMN "significance" SET DEFAULT 'PENDING',
  ALTER COLUMN "severity" SET DEFAULT 'PENDING', ALTER COLUMN "likelihood" SET DEFAULT 'PENDING';
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_significance_check" CHECK ("significance" IN ('LEGACY','PENDING','INSUFFICIENT','YES','NO')),
  ADD CONSTRAINT "Hazard_management_check" CHECK ("managementMode" IN ('AUTO','PENDING','CCP','OPRP','PRP','PRW','OTHER'));
COMMIT;
