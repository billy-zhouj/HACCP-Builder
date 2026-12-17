-- CreateTable
CREATE TABLE "SourceFile" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "parser" TEXT NOT NULL,
    "template" BOOLEAN NOT NULL DEFAULT false,
    "example" BOOLEAN NOT NULL DEFAULT false,
    "previousId" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "sourceFileId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PARSED',
    "parser" TEXT NOT NULL,
    "issues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fingerprint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceAnchor" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "raw" TEXT NOT NULL,
    "heading" TEXT NOT NULL DEFAULT '',
    "field" TEXT,
    "hold" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "transcriptionBy" TEXT,
    "transcriptionAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceAnchor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewRecord" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "anchorId" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "reviewerName" TEXT NOT NULL,
    "raw" TEXT NOT NULL,
    "heading" TEXT NOT NULL DEFAULT '',
    "hold" TEXT,
    "sha256" TEXT NOT NULL,
    "parser" TEXT NOT NULL,
    "transcriptionBy" TEXT,
    "transcriptionAt" TIMESTAMP(3),
    "time" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SourceFile_planId_idx" ON "SourceFile"("planId");

-- CreateIndex
CREATE INDEX "SourceFile_uploadedById_idx" ON "SourceFile"("uploadedById");

-- CreateIndex
CREATE UNIQUE INDEX "SourceFile_planId_sha256_key" ON "SourceFile"("planId", "sha256");

-- CreateIndex
CREATE INDEX "ImportBatch_planId_idx" ON "ImportBatch"("planId");

-- CreateIndex
CREATE INDEX "ImportBatch_sourceFileId_idx" ON "ImportBatch"("sourceFileId");

-- CreateIndex
CREATE INDEX "ImportBatch_createdById_idx" ON "ImportBatch"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_sourceFileId_fingerprint_key" ON "ImportBatch"("sourceFileId", "fingerprint");

-- CreateIndex
CREATE INDEX "SourceAnchor_batchId_idx" ON "SourceAnchor"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceAnchor_batchId_at_key" ON "SourceAnchor"("batchId", "at");

-- CreateIndex
CREATE INDEX "ReviewRecord_batchId_idx" ON "ReviewRecord"("batchId");

-- CreateIndex
CREATE INDEX "ReviewRecord_anchorId_idx" ON "ReviewRecord"("anchorId");

-- CreateIndex
CREATE INDEX "ReviewRecord_reviewerId_idx" ON "ReviewRecord"("reviewerId");

-- AddForeignKey
ALTER TABLE "SourceFile" ADD CONSTRAINT "SourceFile_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceFile" ADD CONSTRAINT "SourceFile_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "SourceFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceFile" ADD CONSTRAINT "SourceFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "SourceFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceAnchor" ADD CONSTRAINT "SourceAnchor_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRecord" ADD CONSTRAINT "ReviewRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRecord" ADD CONSTRAINT "ReviewRecord_anchorId_fkey" FOREIGN KEY ("anchorId") REFERENCES "SourceAnchor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewRecord" ADD CONSTRAINT "ReviewRecord_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
