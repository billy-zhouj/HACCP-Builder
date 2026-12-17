-- CreateTable
CREATE TABLE "StepMatch" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "anchorId" TEXT NOT NULL,
    "processStepId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rule" TEXT,
    "reason" TEXT,
    "reviewerId" TEXT,
    "reviewerName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StepMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldCandidate" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "anchorId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactVersion" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "reviewerName" TEXT NOT NULL,
    "time" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactSource" (
    "factId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,

    CONSTRAINT "FactSource_pkey" PRIMARY KEY ("factId","candidateId")
);

-- CreateIndex
CREATE INDEX "StepMatch_planId_idx" ON "StepMatch"("planId");

-- CreateIndex
CREATE INDEX "StepMatch_anchorId_idx" ON "StepMatch"("anchorId");

-- CreateIndex
CREATE INDEX "StepMatch_processStepId_idx" ON "StepMatch"("processStepId");

-- CreateIndex
CREATE INDEX "StepMatch_status_idx" ON "StepMatch"("status");

-- CreateIndex
CREATE UNIQUE INDEX "StepMatch_anchorId_processStepId_key" ON "StepMatch"("anchorId", "processStepId");

-- CreateIndex
CREATE INDEX "FieldCandidate_planId_field_scope_idx" ON "FieldCandidate"("planId", "field", "scope");

-- CreateIndex
CREATE INDEX "FieldCandidate_anchorId_idx" ON "FieldCandidate"("anchorId");

-- CreateIndex
CREATE INDEX "FieldCandidate_createdById_idx" ON "FieldCandidate"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "FieldCandidate_anchorId_field_scope_key" ON "FieldCandidate"("anchorId", "field", "scope");

-- CreateIndex
CREATE INDEX "FactVersion_planId_field_scope_idx" ON "FactVersion"("planId", "field", "scope");

-- CreateIndex
CREATE INDEX "FactVersion_reviewerId_idx" ON "FactVersion"("reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "FactVersion_planId_field_scope_version_key" ON "FactVersion"("planId", "field", "scope", "version");

-- CreateIndex
CREATE INDEX "FactSource_candidateId_idx" ON "FactSource"("candidateId");

-- AddForeignKey
ALTER TABLE "StepMatch" ADD CONSTRAINT "StepMatch_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepMatch" ADD CONSTRAINT "StepMatch_anchorId_fkey" FOREIGN KEY ("anchorId") REFERENCES "SourceAnchor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepMatch" ADD CONSTRAINT "StepMatch_processStepId_fkey" FOREIGN KEY ("processStepId") REFERENCES "ProcessStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StepMatch" ADD CONSTRAINT "StepMatch_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCandidate" ADD CONSTRAINT "FieldCandidate_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCandidate" ADD CONSTRAINT "FieldCandidate_anchorId_fkey" FOREIGN KEY ("anchorId") REFERENCES "SourceAnchor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldCandidate" ADD CONSTRAINT "FieldCandidate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactVersion" ADD CONSTRAINT "FactVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactVersion" ADD CONSTRAINT "FactVersion_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactSource" ADD CONSTRAINT "FactSource_factId_fkey" FOREIGN KEY ("factId") REFERENCES "FactVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactSource" ADD CONSTRAINT "FactSource_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "FieldCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

