-- CreateTable
CREATE TABLE "ProductionLine" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductMaster" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMaster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductGroupMember" (
    "groupId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductGroupMember_pkey" PRIMARY KEY ("groupId","productId")
);

-- CreateTable
CREATE TABLE "ProductLineLink" (
    "productId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductLineLink_pkey" PRIMARY KEY ("productId","lineId")
);

-- CreateTable
CREATE TABLE "HaccpStudy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HaccpStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyRevision" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "parentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "purpose" TEXT,
    "asOf" TIMESTAMP(3),
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frozenAt" TIMESTAMP(3),

    CONSTRAINT "StudyRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyScope" (
    "id" TEXT NOT NULL,
    "studyRevisionId" TEXT NOT NULL,
    "productId" TEXT,
    "productGroupId" TEXT,
    "productionLineId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceDocument" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mimeType" TEXT,
    "byteSize" INTEGER,
    "storageKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceFileVersion" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fileNumber" TEXT,
    "edition" TEXT,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "previousId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceFileVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyFile" (
    "id" TEXT NOT NULL,
    "studyRevisionId" TEXT NOT NULL,
    "fileVersionId" TEXT NOT NULL,
    "role" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductionLine_siteId_idx" ON "ProductionLine"("siteId");

-- CreateIndex
CREATE INDEX "ProductMaster_organizationId_idx" ON "ProductMaster"("organizationId");

-- CreateIndex
CREATE INDEX "ProductGroup_organizationId_idx" ON "ProductGroup"("organizationId");

-- CreateIndex
CREATE INDEX "ProductGroupMember_productId_idx" ON "ProductGroupMember"("productId");

-- CreateIndex
CREATE INDEX "ProductLineLink_lineId_idx" ON "ProductLineLink"("lineId");

-- CreateIndex
CREATE INDEX "HaccpStudy_organizationId_siteId_idx" ON "HaccpStudy"("organizationId", "siteId");

-- CreateIndex
CREATE INDEX "HaccpStudy_createdById_idx" ON "HaccpStudy"("createdById");

-- CreateIndex
CREATE INDEX "StudyRevision_studyId_idx" ON "StudyRevision"("studyId");

-- CreateIndex
CREATE INDEX "StudyRevision_createdById_idx" ON "StudyRevision"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "StudyRevision_studyId_revision_key" ON "StudyRevision"("studyId", "revision");

-- CreateIndex
CREATE INDEX "StudyScope_studyRevisionId_idx" ON "StudyScope"("studyRevisionId");

-- CreateIndex
CREATE INDEX "StudyScope_productId_idx" ON "StudyScope"("productId");

-- CreateIndex
CREATE INDEX "StudyScope_productGroupId_idx" ON "StudyScope"("productGroupId");

-- CreateIndex
CREATE INDEX "StudyScope_productionLineId_idx" ON "StudyScope"("productionLineId");

-- CreateIndex
CREATE INDEX "StudyScope_productId_productionLineId_idx" ON "StudyScope"("productId", "productionLineId");

-- CreateIndex
CREATE UNIQUE INDEX "SourceDocument_storageKey_key" ON "SourceDocument"("storageKey");

-- CreateIndex
CREATE INDEX "SourceDocument_organizationId_idx" ON "SourceDocument"("organizationId");

-- CreateIndex
CREATE INDEX "SourceDocument_createdById_idx" ON "SourceDocument"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "SourceDocument_organizationId_sha256_key" ON "SourceDocument"("organizationId", "sha256");

-- CreateIndex
CREATE INDEX "SourceFileVersion_documentId_idx" ON "SourceFileVersion"("documentId");

-- CreateIndex
CREATE INDEX "SourceFileVersion_createdById_idx" ON "SourceFileVersion"("createdById");

-- CreateIndex
CREATE INDEX "SourceFileVersion_previousId_idx" ON "SourceFileVersion"("previousId");

-- CreateIndex
CREATE INDEX "StudyFile_studyRevisionId_idx" ON "StudyFile"("studyRevisionId");

-- CreateIndex
CREATE INDEX "StudyFile_fileVersionId_idx" ON "StudyFile"("fileVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyFile_studyRevisionId_fileVersionId_key" ON "StudyFile"("studyRevisionId", "fileVersionId");

-- AddForeignKey
ALTER TABLE "ProductionLine" ADD CONSTRAINT "ProductionLine_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMaster" ADD CONSTRAINT "ProductMaster_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductGroup" ADD CONSTRAINT "ProductGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductGroupMember" ADD CONSTRAINT "ProductGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ProductGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductGroupMember" ADD CONSTRAINT "ProductGroupMember_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductLineLink" ADD CONSTRAINT "ProductLineLink_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductLineLink" ADD CONSTRAINT "ProductLineLink_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "ProductionLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HaccpStudy" ADD CONSTRAINT "HaccpStudy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HaccpStudy" ADD CONSTRAINT "HaccpStudy_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HaccpStudy" ADD CONSTRAINT "HaccpStudy_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyRevision" ADD CONSTRAINT "StudyRevision_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "HaccpStudy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyRevision" ADD CONSTRAINT "StudyRevision_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "StudyRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyRevision" ADD CONSTRAINT "StudyRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyScope" ADD CONSTRAINT "StudyScope_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyScope" ADD CONSTRAINT "StudyScope_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ProductMaster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyScope" ADD CONSTRAINT "StudyScope_productGroupId_fkey" FOREIGN KEY ("productGroupId") REFERENCES "ProductGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyScope" ADD CONSTRAINT "StudyScope_productionLineId_fkey" FOREIGN KEY ("productionLineId") REFERENCES "ProductionLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceDocument" ADD CONSTRAINT "SourceDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceDocument" ADD CONSTRAINT "SourceDocument_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceFileVersion" ADD CONSTRAINT "SourceFileVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "SourceDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceFileVersion" ADD CONSTRAINT "SourceFileVersion_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "SourceFileVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceFileVersion" ADD CONSTRAINT "SourceFileVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyFile" ADD CONSTRAINT "StudyFile_studyRevisionId_fkey" FOREIGN KEY ("studyRevisionId") REFERENCES "StudyRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyFile" ADD CONSTRAINT "StudyFile_fileVersionId_fkey" FOREIGN KEY ("fileVersionId") REFERENCES "SourceFileVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

