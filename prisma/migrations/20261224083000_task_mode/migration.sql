ALTER TABLE "Plan" ADD COLUMN "taskMode" TEXT, ADD COLUMN "baselineId" TEXT, ADD COLUMN "baselineAt" TIMESTAMP(3),
 ADD CONSTRAINT "Plan_task_mode" CHECK ("taskMode" IN ('CREATE','REVIEW','UPDATE')),
 ADD CONSTRAINT "Plan_base_scope" CHECK (("baselineId" IS NULL AND "baselineAt" IS NULL) OR ("taskMode" IS NOT DISTINCT FROM 'UPDATE' AND "baselineId" IS NOT NULL AND "baselineAt" IS NOT NULL AND "baselineId" <> "id"));
