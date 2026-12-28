-- CreateEnum
CREATE TYPE "FieldFactStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CONFLICTED', 'REJECTED');

-- DropForeignKey
ALTER TABLE "Plan" DROP CONSTRAINT "Plan_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "SemanticEvent" DROP CONSTRAINT "SemanticEvent_actor_fkey";

-- DropForeignKey
ALTER TABLE "SemanticEvent" DROP CONSTRAINT "SemanticEvent_revision_fkey";

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "revisionId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "isPersonal" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "personalOwnerId" TEXT,
ADD COLUMN     "retentionExemptUntil" TIMESTAMP(3),
ADD COLUMN     "sodEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "legacyStudyId" TEXT;

-- AlterTable
ALTER TABLE "PlanRevision" ADD COLUMN     "asOf" TIMESTAMP(3),
ADD COLUMN     "frozenAt" TIMESTAMP(3),
ADD COLUMN     "frozenById" TEXT,
ADD COLUMN     "periodFrom" TIMESTAMP(3),
ADD COLUMN     "periodTo" TIMESTAMP(3),
ADD COLUMN     "purpose" TEXT,
ADD COLUMN     "scope" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "selfApproved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "snapshotSha256" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "submittedById" TEXT;

-- CreateTable
CREATE TABLE "FieldFact" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "status" "FieldFactStatus" NOT NULL DEFAULT 'PENDING',
    "context" JSONB NOT NULL DEFAULT '{}',
    "sourceAnchorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldFact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldFactDecision" (
    "id" TEXT NOT NULL,
    "factId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "value" TEXT,
    "reason" TEXT NOT NULL,
    "raw" TEXT,
    "anchorId" TEXT,
    "reviewerId" TEXT,
    "reviewerName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldFactDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FieldFact_revisionId_status_idx" ON "FieldFact"("revisionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "FieldFact_revisionId_field_scope_key" ON "FieldFact"("revisionId", "field", "scope");

-- CreateIndex
CREATE INDEX "FieldFactDecision_factId_createdAt_idx" ON "FieldFactDecision"("factId", "createdAt");

-- CreateIndex
CREATE INDEX "FieldFactDecision_anchorId_idx" ON "FieldFactDecision"("anchorId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldFactDecision_factId_version_key" ON "FieldFactDecision"("factId", "version");

-- CreateIndex
CREATE INDEX "ImportBatch_revisionId_idx" ON "ImportBatch"("revisionId");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_personalOwnerId_key" ON "Organization"("personalOwnerId");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_legacyStudyId_key" ON "Plan"("legacyStudyId");

-- CreateIndex
CREATE INDEX "PlanRevision_planId_status_idx" ON "PlanRevision"("planId", "status");

-- AddForeignKey
ALTER TABLE "SemanticEvent" ADD CONSTRAINT "SemanticEvent_revision_fkey" FOREIGN KEY ("revision") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SemanticEvent" ADD CONSTRAINT "SemanticEvent_actor_fkey" FOREIGN KEY ("actor") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanRevision" ADD CONSTRAINT "PlanRevision_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanRevision" ADD CONSTRAINT "PlanRevision_frozenById_fkey" FOREIGN KEY ("frozenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldFact" ADD CONSTRAINT "FieldFact_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PlanRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldFactDecision" ADD CONSTRAINT "FieldFactDecision_factId_fkey" FOREIGN KEY ("factId") REFERENCES "FieldFact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PlanRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- GIN index for FieldFact.sourceAnchorIds (ADR-004)
CREATE INDEX "FieldFact_sourceAnchorIds_gin" ON "FieldFact" USING GIN ("sourceAnchorIds");

-- Lift NoAction user/revision deletion blockage on SemanticEvent while preserving append-only integrity.
-- Normal UPDATE is always forbidden. DELETE requires an explicit audited maintenance transaction
-- (SET LOCAL app.semantic_event_maintenance = 'on') performed after offline JSONL archive export.
CREATE OR REPLACE FUNCTION deny_semantic_event_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.semantic_event_maintenance', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'append only';
END $$;
DROP TRIGGER IF EXISTS semantic_history ON "SemanticEvent";
CREATE TRIGGER semantic_history BEFORE UPDATE OR DELETE ON "SemanticEvent" FOR EACH ROW EXECUTE FUNCTION deny_semantic_event_change();

-- Site relation aligned with Organization cascade (safe for NOT NULL after backfill)
ALTER TABLE "Plan" DROP CONSTRAINT "Plan_siteId_fkey";
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
