-- M1-3: study-scoped fact review and immutable review snapshots.
CREATE TABLE "StudyFact" (
    "id" TEXT NOT NULL,
    "studyRevisionId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "StudyFact_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "StudyFactReview" (
    "id" TEXT NOT NULL,
    "studyRevisionId" TEXT NOT NULL,
    "factId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "value" TEXT,
    "reason" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudyFactReview_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "StudyFactSource" (
    "factId" TEXT NOT NULL,
    "anchorId" TEXT NOT NULL,
    CONSTRAINT "StudyFactSource_pkey" PRIMARY KEY ("factId", "anchorId")
);
CREATE TABLE "ReviewSnapshot" (
    "id" TEXT NOT NULL,
    "studyRevisionId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "sha256" TEXT NOT NULL,
    "frozenById" TEXT NOT NULL,
    "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudyFact_studyRevisionId_field_scope_idx" ON "StudyFact"("studyRevisionId", "field", "scope");
CREATE INDEX "StudyFact_status_idx" ON "StudyFact"("status");
CREATE INDEX "StudyFactReview_factId_reviewedAt_idx" ON "StudyFactReview"("factId", "reviewedAt");
CREATE INDEX "StudyFactReview_reviewerId_idx" ON "StudyFactReview"("reviewerId");
CREATE INDEX "StudyFactSource_anchorId_idx" ON "StudyFactSource"("anchorId");
CREATE UNIQUE INDEX "ReviewSnapshot_studyRevisionId_key" ON "ReviewSnapshot"("studyRevisionId");
ALTER TABLE "StudyFact" ADD CONSTRAINT "StudyFact_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyFact" ADD CONSTRAINT "StudyFact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudyFactReview" ADD CONSTRAINT "StudyFactReview_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyFactReview" ADD CONSTRAINT "StudyFactReview_factId_fkey" FOREIGN KEY ("factId") REFERENCES "StudyFact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyFactReview" ADD CONSTRAINT "StudyFactReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StudyFactSource" ADD CONSTRAINT "StudyFactSource_factId_fkey" FOREIGN KEY ("factId") REFERENCES "StudyFact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudyFactSource" ADD CONSTRAINT "StudyFactSource_anchorId_fkey" FOREIGN KEY ("anchorId") REFERENCES "SourceAnchor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReviewSnapshot" ADD CONSTRAINT "ReviewSnapshot_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReviewSnapshot" ADD CONSTRAINT "ReviewSnapshot_frozenById_fkey" FOREIGN KEY ("frozenById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
