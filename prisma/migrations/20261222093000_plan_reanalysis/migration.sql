CREATE TABLE "PlanReanalysis" (
  "id" TEXT PRIMARY KEY,
  "planId" TEXT NOT NULL REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "input" JSONB NOT NULL,
  "report" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlanReanalysis_planId_createdAt_idx" ON "PlanReanalysis"("planId", "createdAt");
