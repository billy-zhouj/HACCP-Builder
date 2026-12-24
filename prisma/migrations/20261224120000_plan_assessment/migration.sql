-- B2-4: independent persistence for SYSTEM_ASSESSMENT only.
CREATE TABLE "PlanAssessment" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "inputDigest" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "conclusion" TEXT NOT NULL,
    "report" JSONB NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanAssessment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlanAssessment_identity_check" CHECK ("identity" = 'SYSTEM_ASSESSMENT')
);

CREATE INDEX "PlanAssessment_planId_createdAt_idx" ON "PlanAssessment"("planId", "createdAt");

ALTER TABLE "PlanAssessment" ADD CONSTRAINT "PlanAssessment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
