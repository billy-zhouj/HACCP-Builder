CREATE TABLE "PlanEvidence" (
  "id" TEXT PRIMARY KEY, "planId" TEXT NOT NULL REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "series" TEXT NOT NULL, "revision" INTEGER NOT NULL, "productId" TEXT, "payload" JSONB NOT NULL,
  "actor" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PlanEvidence_planId_series_revision_key" ON "PlanEvidence"("planId","series","revision");
CREATE TABLE "EvidenceReview" (
  "id" TEXT PRIMARY KEY, "sourceId" TEXT NOT NULL REFERENCES "PlanEvidence"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "position" INTEGER NOT NULL, "decision" TEXT NOT NULL, "actor" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EvidenceReview_sourceId_position_idx" ON "EvidenceReview"("sourceId","position");
