-- CreateTable
CREATE TABLE "AnalysisSuggestion" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "entryMode" TEXT NOT NULL,
    "scopeType" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "scopeLabel" TEXT,
    "suggestionType" TEXT NOT NULL,
    "inputFacts" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB NOT NULL DEFAULT '{}',
    "rationale" TEXT NOT NULL,
    "basis" JSONB NOT NULL DEFAULT '[]',
    "assumptions" JSONB NOT NULL DEFAULT '[]',
    "limitations" JSONB NOT NULL DEFAULT '[]',
    "missingFacts" JSONB NOT NULL DEFAULT '[]',
    "knowledgeVersion" TEXT NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    "supersedesSuggestionId" TEXT,
    "generatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnterpriseDecision" (
    "id" TEXT NOT NULL,
    "suggestionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "decision" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "modifiedContent" JSONB,
    "evidenceReferences" JSONB NOT NULL DEFAULT '[]',
    "operatorId" TEXT NOT NULL,
    "operatorName" TEXT,
    "operatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnterpriseDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalysisSuggestion_planId_revisionId_idx" ON "AnalysisSuggestion"("planId", "revisionId");

-- CreateIndex
CREATE INDEX "AnalysisSuggestion_revisionId_suggestionType_idx" ON "AnalysisSuggestion"("revisionId", "suggestionType");

-- CreateIndex
CREATE INDEX "AnalysisSuggestion_knowledgeVersion_idx" ON "AnalysisSuggestion"("knowledgeVersion");

-- CreateIndex
CREATE INDEX "EnterpriseDecision_suggestionId_version_idx" ON "EnterpriseDecision"("suggestionId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "EnterpriseDecision_suggestionId_version_key" ON "EnterpriseDecision"("suggestionId", "version");

-- AddForeignKey
ALTER TABLE "AnalysisSuggestion" ADD CONSTRAINT "AnalysisSuggestion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisSuggestion" ADD CONSTRAINT "AnalysisSuggestion_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PlanRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnterpriseDecision" ADD CONSTRAINT "EnterpriseDecision_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "AnalysisSuggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- V3.0 Stage 1: suggestions are immutable; decisions are append-only.
-- Only UPDATE is blocked by triggers so FK CASCADE on Plan/Revision deletion and retention purge keep working.
CREATE FUNCTION deny_v3_suggestion_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'V3 suggestion and decision history is append-only and immutable';
END;
$$;

CREATE TRIGGER analysis_suggestion_immutable
  BEFORE UPDATE ON "AnalysisSuggestion"
  FOR EACH ROW EXECUTE FUNCTION deny_v3_suggestion_mutation();

CREATE TRIGGER enterprise_decision_append_only
  BEFORE UPDATE ON "EnterpriseDecision"
  FOR EACH ROW EXECUTE FUNCTION deny_v3_suggestion_mutation();

ALTER TABLE "EnterpriseDecision" ADD CONSTRAINT "EnterpriseDecision_decision_check"
  CHECK ("decision" IN ('ACCEPTED', 'ACCEPTED_WITH_MODIFICATION', 'REJECTED', 'DEFERRED', 'NEEDS_MORE_INFORMATION'));

ALTER TABLE "EnterpriseDecision" ADD CONSTRAINT "EnterpriseDecision_reason_check"
  CHECK ("decision" = 'ACCEPTED' OR char_length(btrim("reason")) >= 2);

ALTER TABLE "EnterpriseDecision" ADD CONSTRAINT "EnterpriseDecision_modified_check"
  CHECK (("decision" = 'ACCEPTED_WITH_MODIFICATION' AND "modifiedContent" IS NOT NULL AND "modifiedContent" <> '{}'::jsonb)
      OR ("decision" <> 'ACCEPTED_WITH_MODIFICATION' AND "modifiedContent" IS NULL));
