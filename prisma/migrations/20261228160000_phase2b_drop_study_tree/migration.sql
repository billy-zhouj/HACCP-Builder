-- DropForeignKey
ALTER TABLE "HaccpStudy" DROP CONSTRAINT "HaccpStudy_createdById_fkey";

-- DropForeignKey
ALTER TABLE "HaccpStudy" DROP CONSTRAINT "HaccpStudy_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "HaccpStudy" DROP CONSTRAINT "HaccpStudy_siteId_fkey";

-- DropForeignKey
ALTER TABLE "ImportBatch" DROP CONSTRAINT "ImportBatch_studyRevisionId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewSnapshot" DROP CONSTRAINT "ReviewSnapshot_frozenById_fkey";

-- DropForeignKey
ALTER TABLE "ReviewSnapshot" DROP CONSTRAINT "ReviewSnapshot_studyRevisionId_fkey";

-- DropForeignKey
ALTER TABLE "SemanticEvent" DROP CONSTRAINT "SemanticEvent_actor_fkey";

-- DropForeignKey
ALTER TABLE "SemanticEvent" DROP CONSTRAINT "SemanticEvent_revision_fkey";

-- DropForeignKey
ALTER TABLE "StudyFact" DROP CONSTRAINT "StudyFact_createdById_fkey";

-- DropForeignKey
ALTER TABLE "StudyFact" DROP CONSTRAINT "StudyFact_studyRevisionId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFactReview" DROP CONSTRAINT "StudyFactReview_factId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFactReview" DROP CONSTRAINT "StudyFactReview_reviewerId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFactReview" DROP CONSTRAINT "StudyFactReview_studyRevisionId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFactSource" DROP CONSTRAINT "StudyFactSource_anchorId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFactSource" DROP CONSTRAINT "StudyFactSource_factId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFile" DROP CONSTRAINT "StudyFile_fileVersionId_fkey";

-- DropForeignKey
ALTER TABLE "StudyFile" DROP CONSTRAINT "StudyFile_studyRevisionId_fkey";

-- DropForeignKey
ALTER TABLE "StudyRevision" DROP CONSTRAINT "StudyRevision_createdById_fkey";

-- DropForeignKey
ALTER TABLE "StudyRevision" DROP CONSTRAINT "StudyRevision_parentId_fkey";

-- DropForeignKey
ALTER TABLE "StudyRevision" DROP CONSTRAINT "StudyRevision_studyId_fkey";

-- DropForeignKey
ALTER TABLE "StudyScope" DROP CONSTRAINT "StudyScope_productGroupId_fkey";

-- DropForeignKey
ALTER TABLE "StudyScope" DROP CONSTRAINT "StudyScope_productId_fkey";

-- DropForeignKey
ALTER TABLE "StudyScope" DROP CONSTRAINT "StudyScope_productionLineId_fkey";

-- DropForeignKey
ALTER TABLE "StudyScope" DROP CONSTRAINT "StudyScope_studyRevisionId_fkey";

-- DropTable
DROP TABLE "HaccpStudy";

-- DropTable
DROP TABLE "ReviewSnapshot";

-- DropTable
DROP TABLE "SemanticEvent";

-- DropTable
DROP TABLE "StudyFact";

-- DropTable
DROP TABLE "StudyFactReview";

-- DropTable
DROP TABLE "StudyFactSource";

-- DropTable
DROP TABLE "StudyFile";

-- DropTable
DROP TABLE "StudyRevision";

-- DropTable
DROP TABLE "StudyScope";

-- Drop legacy append-only trigger function (trigger drops with SemanticEvent table).
DROP FUNCTION IF EXISTS "deny_semantic_event_change"();
