-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "converter" TEXT,
ADD COLUMN     "parsedDocumentId" TEXT;

-- CreateIndex
CREATE INDEX "ImportBatch_parsedDocumentId_idx" ON "ImportBatch"("parsedDocumentId");

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_parsedDocumentId_fkey" FOREIGN KEY ("parsedDocumentId") REFERENCES "SourceDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill the parsed document for existing M1 batches; legacy plan-level batches remain NULL.
UPDATE "ImportBatch" b
SET "parsedDocumentId" = v."documentId"
FROM "SourceFileVersion" v
WHERE b."sourceFileVersionId" = v."id"
  AND b."parsedDocumentId" IS NULL;