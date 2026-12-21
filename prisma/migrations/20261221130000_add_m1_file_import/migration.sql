-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "sourceFileVersionId" TEXT,
ADD COLUMN     "studyRevisionId" TEXT,
ALTER COLUMN "planId" DROP NOT NULL,
ALTER COLUMN "sourceFileId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SourceAnchor" ADD COLUMN     "contentRole" TEXT,
ADD COLUMN     "locator" TEXT,
ADD COLUMN     "locatorKind" TEXT,
ADD COLUMN     "reviewState" TEXT,
ADD COLUMN     "valueState" TEXT;

-- AlterTable
ALTER TABLE "SourceDocument" ADD COLUMN     "content" BYTEA;

-- CreateIndex
CREATE INDEX "ImportBatch_studyRevisionId_idx" ON "ImportBatch"("studyRevisionId");

-- CreateIndex
CREATE INDEX "ImportBatch_sourceFileVersionId_idx" ON "ImportBatch"("sourceFileVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_studyRevisionId_sourceFileVersionId_fingerprint_key" ON "ImportBatch"("studyRevisionId", "sourceFileVersionId", "fingerprint");

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_sourceFileVersionId_fkey" FOREIGN KEY ("sourceFileVersionId") REFERENCES "SourceFileVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

