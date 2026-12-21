import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import {
  addStudyManualAnchor,
  uploadStudyFiles,
} from "../src/lib/studyFiles";
import { StudySetupError } from "../src/lib/studySetup";

const past = new Date(Date.now() - 86_400_000);
const future = new Date(Date.now() + 86_400_000);

type State = {
  memberships: any[];
  studies: any[];
  revisions: any[];
  documents: any[];
  fileVersions: any[];
  studyFiles: any[];
  batches: any[];
  anchors: any[];
};

function makeState(): State {
  return {
    memberships: [
      {
        id: "mauthor",
        organizationId: "orgA",
        userId: "author",
        siteId: "siteA1",
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
      },
      {
        id: "mreview",
        organizationId: "orgA",
        userId: "reviewer",
        siteId: "siteA1",
        role: "REVIEWER",
        activeFrom: past,
        activeTo: future,
      },
      {
        id: "mb",
        organizationId: "orgB",
        userId: "memberB",
        siteId: "siteB1",
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
      },
    ],
    studies: [
      {
        id: "study1",
        organizationId: "orgA",
        siteId: "siteA1",
        name: "研究一",
        description: null,
        status: "DRAFT",
        createdById: "author",
        createdAt: past,
        updatedAt: past,
      },
    ],
    revisions: [
      {
        id: "rev1",
        studyId: "study1",
        revision: 1,
        parentId: null,
        status: "DRAFT",
        purpose: null,
        asOf: null,
        periodFrom: null,
        periodTo: null,
        note: null,
        createdById: "author",
        createdAt: past,
        frozenAt: null,
      },
      {
        id: "rev2",
        studyId: "study1",
        revision: 2,
        parentId: "rev1",
        status: "DRAFT",
        purpose: null,
        asOf: null,
        periodFrom: null,
        periodTo: null,
        note: null,
        createdById: "author",
        createdAt: past,
        frozenAt: null,
      },
    ],
    documents: [],
    fileVersions: [],
    studyFiles: [],
    batches: [],
    anchors: [],
  };
}

function makeDb(state: State) {
  let db: any;
  let sequence = 0;
  const id = (prefix: string) => `${prefix}${++sequence}`;
  const now = new Date();
  const documentOf = (documentId: string) =>
    state.documents.find((document) => document.id === documentId);
  const versionView = (version: any) => ({ ...version });

  const matches = (row: any, where: any): boolean => {
    if (!where) return true;
    return Object.entries(where).every(([key, value]) => {
      if (key === "OR") return (value as any[]).some((condition) => matches(row, condition));
      if (key === "AND") return (value as any[]).every((condition) => matches(row, condition));
      if (key === "document" && value && typeof value === "object") {
        const document = documentOf(row.documentId);
        return document ? matches(document, value) : false;
      }
      if (value && typeof value === "object" && !Array.isArray(value)) {
        if ("in" in value) return (value as any).in.includes(row[key]);
        if ("not" in value) return row[key] !== (value as any).not;
        if ("lte" in value) return row[key] <= (value as any).lte;
        if ("gt" in value) return row[key] > (value as any).gt;
      }
      return row[key] === value;
    });
  };

  const documentView = (document: any) => ({
    ...document,
    versions: state.fileVersions
      .filter((version) => version.documentId === document.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 1)
      .map(versionView),
  });
  const batchView = (batch: any) => ({
    ...batch,
    parsedDocument: batch.parsedDocumentId
      ? state.documents.find((document) => document.id === batch.parsedDocumentId) ?? null
      : null,
    _count: { anchors: state.anchors.filter((anchor) => anchor.batchId === batch.id).length },
  });

  db = {
    $queryRaw: async () => [{ status: "DRAFT" }],
    $transaction: async (work: (tx: any) => Promise<any>) => {
      const snapshot = Object.fromEntries(
        Object.entries(state).map(([key, rows]) => [key, [...rows]]),
      ) as State;
      try {
        return await work(db);
      } catch (error) {
        for (const key of Object.keys(snapshot) as Array<keyof State>) {
          state[key].splice(0, state[key].length, ...snapshot[key]);
        }
        throw error;
      }
    },
    membership: {
      findMany: async ({ where }: any) =>
        state.memberships.filter(
          (membership) =>
            membership.userId === where.userId &&
            membership.organizationId === where.organizationId &&
            membership.activeFrom <= now &&
            (!membership.activeTo || membership.activeTo > now),
        ),
    },
    haccpStudy: {
      findUnique: async ({ where }: any) =>
        state.studies.find((study) => study.id === where.id) ?? null,
    },
    studyRevision: {
      findFirst: async ({ where }: any) =>
        state.revisions.find(
          (revision) =>
            revision.studyId === where.studyId &&
            (where.id ? revision.id === where.id : revision.revision === where.revision),
        ) ?? null,
    },
    sourceDocument: {
      findUnique: async ({ where, include }: any) => {
        const key = where.organizationId_sha256;
        const document = state.documents.find(
          (item) => item.organizationId === key.organizationId && item.sha256 === key.sha256,
        );
        if (!document) return null;
        if (!include?.versions?.where?.name) return documentView(document);
        return {
          ...document,
          versions: state.fileVersions
            .filter((version) => version.documentId === document.id && version.name === include.versions.where.name)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, include.versions.take ?? 1)
            .map(versionView),
        };
      },
      create: async ({ data }: any) => {
        const document = {
          id: id("doc"),
          organizationId: data.organizationId,
          sha256: data.sha256,
          mimeType: data.mimeType ?? null,
          byteSize: data.byteSize ?? null,
          storageKey: data.storageKey ?? null,
          content: data.content,
          createdById: data.createdById,
          createdAt: new Date(),
        };
        state.documents.push(document);
        const versionCreate = data.versions?.create;
        if (versionCreate) {
          state.fileVersions.push({
            id: id("file"),
            documentId: document.id,
            name: versionCreate.name,
            fileNumber: null,
            edition: null,
            effectiveFrom: null,
            effectiveTo: null,
            status: "ACTIVE",
            previousId: versionCreate.previousId ?? null,
            createdById: data.createdById,
            createdAt: new Date(),
          });
        }
        return documentView(document);
      },
    },
    sourceFileVersion: {
      findFirst: async ({ where, orderBy }: any) => {
        const { next, ...filters } = where;
        let rows = state.fileVersions.filter((version) => matches(version, filters) &&
          (!next?.none || !state.fileVersions.some(v => v.previousId === version.id)));
        if (orderBy?.createdAt === "desc") {
          rows = rows.slice().sort((a, b) => b.createdAt - a.createdAt);
        }
        return rows[0] ? versionView(rows[0]) : null;
      },
      create: async ({ data }: any) => {
        const version = {
          id: id("file"),
          documentId: data.documentId,
          name: data.name,
          fileNumber: null,
          edition: null,
          effectiveFrom: null,
          effectiveTo: null,
          status: "ACTIVE",
          previousId: data.previousId ?? null,
          createdById: data.createdById,
          createdAt: new Date(),
        };
        state.fileVersions.push(version);
        return versionView(version);
      },
    },
    studyFile: {
      findUnique: async ({ where }: any) => {
        const key = where.studyRevisionId_fileVersionId;
        return (
          state.studyFiles.find(
            (link) =>
              link.studyRevisionId === key.studyRevisionId &&
              link.fileVersionId === key.fileVersionId,
          ) ?? null
        );
      },
      create: async ({ data }: any) => {
        const link = {
          id: id("link"),
          studyRevisionId: data.studyRevisionId,
          fileVersionId: data.fileVersionId,
          role: data.role ?? null,
          createdAt: new Date(),
        };
        state.studyFiles.push(link);
        return link;
      },
      update: async ({ where, data }: any) => {
        const link = state.studyFiles.find((item) => item.id === where.id);
        if (!link) return null;
        Object.assign(link, data);
        return link;
      },
    },
    importBatch: {
      findFirst: async ({ where, orderBy }: any) => {
        let rows = state.batches.filter((batch) => matches(batch, where));
        if (orderBy?.createdAt === "desc") {
          rows = rows.slice().sort((a, b) => b.createdAt - a.createdAt);
        }
        return rows[0] ? batchView(rows[0]) : null;
      },
      create: async ({ data }: any) => {
        const batch = {
          id: id("batch"),
          planId: data.planId ?? null,
          sourceFileId: data.sourceFileId ?? null,
          studyRevisionId: data.studyRevisionId ?? null,
          sourceFileVersionId: data.sourceFileVersionId ?? null,
          parsedDocumentId: data.parsedDocumentId ?? null,
          converter: data.converter ?? null,
          createdById: data.createdById,
          status: data.status ?? "PARSED",
          parser: data.parser,
          issues: data.issues ?? [],
          fingerprint: data.fingerprint,
          createdAt: new Date(),
        };
        state.batches.push(batch);
        for (const anchor of data.anchors?.create ?? []) {
          state.anchors.push({
            id: id("anchor"),
            batchId: batch.id,
            ...anchor,
            createdAt: new Date(),
          });
        }
        return batchView(batch);
      },
    },
    sourceAnchor: {
      findUnique: async ({ where }: any) => {
        const key = where.batchId_at;
        return (
          state.anchors.find(
            (anchor) => anchor.batchId === key.batchId && anchor.at === key.at,
          ) ?? null
        );
      },
      findFirst: async ({ where, orderBy }: any) => {
        let rows = state.anchors.filter((anchor) => matches(anchor, where));
        if (orderBy?.position === "desc") {
          rows = rows.slice().sort((a, b) => b.position - a.position);
        }
        return rows[0] ?? null;
      },
      create: async ({ data }: any) => {
        const anchor = { id: id("anchor"), ...data, createdAt: new Date() };
        state.anchors.push(anchor);
        return anchor;
      },
    },
  } as any;
  return db;
}

async function xlsxBytes(marker: string) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("危害分析");
  sheet.getCell("A1").value = "监控计划";
  sheet.getCell("A2").value = "监控对象";
  sheet.getCell("B2").value = "关键限值";
  sheet.getCell("A3").value = marker;
  sheet.getCell("B3").value = "121℃/15min";
  sheet.getCell("C3").value = { formula: "1+1", result: 2 };
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

const actor = { id: "author", name: "编制人", email: "author@example.com" };
const projectRoot = path.resolve(__dirname, "..");

test("M1-2 上传按摘要复用，同名异内容建立新版本，且不覆盖原件", async () => {
  const state = makeState();
  const db = makeDb(state);
  const bytes = await xlsxBytes("杀菌");
  const first = await uploadStudyFiles(
    db,
    actor,
    "study1",
    "1",
    [{ name: "hazard.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes }],
  );
  assert.equal(first.revision, 1);
  assert.equal(first.files[0].documentReused, false);
  assert.equal(first.files[0].fileVersionReused, false);
  assert.equal(first.files[0].parseReused, false);
  assert.equal(first.files[0].parser, "m1-xlsx-1");
  assert.equal(first.files[0].status, "PARTIAL");
  assert.ok(first.files[0].anchorCount > 0);
  assert.equal(state.documents.length, 1);
  assert.equal(state.fileVersions.length, 1);
  assert.equal(state.studyFiles.length, 1);
  assert.equal(state.batches.length, 1);
  assert.equal(state.anchors.length, first.files[0].anchorCount);
  assert.equal(state.fileVersions[0].previousId, null);
  assert.equal(Buffer.compare(Buffer.from(state.documents[0].content), Buffer.from(bytes)), 0);
  assert.equal(state.documents[0].sha256.length, 64);

  const second = await uploadStudyFiles(db, actor, "study1", "1", [
    { name: "hazard.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes },
  ]);
  assert.equal(second.files[0].documentReused, true);
  assert.equal(second.files[0].fileVersionReused, true);
  assert.equal(second.files[0].studyFileReused, true);
  assert.equal(second.files[0].parseReused, true);
  assert.equal(state.documents.length, 1);
  assert.equal(state.fileVersions.length, 1);
  assert.equal(state.batches.length, 1);

  const third = await uploadStudyFiles(db, actor, "study1", "1", [
    {
      name: "hazard.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes: await xlsxBytes("冷却"),
    },
  ]);
  assert.equal(third.files[0].documentReused, false);
  assert.equal(third.files[0].fileVersionReused, false);
  assert.equal(third.files[0].parseReused, false);
  assert.equal(state.documents.length, 2);
  assert.equal(state.fileVersions.length, 2);
  assert.equal(third.files[0].previousId, state.fileVersions[0].id);
  assert.equal(state.batches.length, 2);

  const sameDigestDifferentName = await uploadStudyFiles(db, actor, "study1", "1", [
    {
      name: "hazard-copy.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes,
    },
  ]);
  assert.equal(sameDigestDifferentName.files[0].documentReused, true);
  assert.equal(sameDigestDifferentName.files[0].fileVersionReused, false);
  assert.equal(sameDigestDifferentName.files[0].name, "hazard-copy.xlsx");
  assert.equal(state.documents.length, 2);
  assert.equal(state.fileVersions.length, 3);

  const otherRevision = await uploadStudyFiles(db, actor, "study1", "2", [
    {
      name: "hazard.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes,
    },
  ]);
  assert.equal(otherRevision.files[0].documentReused, true);
  assert.equal(otherRevision.files[0].fileVersionReused, true);
  assert.equal(otherRevision.files[0].studyFileReused, false);
  assert.equal(otherRevision.files[0].parseReused, false);
  assert.equal(state.studyFiles.filter((link) => link.studyRevisionId === "rev2").length, 1);
  assert.equal(state.batches.filter((batch) => batch.studyRevisionId === "rev2").length, 1);
});

test("M1-2 解析失败保留原件、记录失败区并可人工定位", async () => {
  const state = makeState();
  const db = makeDb(state);
  const upload = await uploadStudyFiles(db, actor, "study1", "1", [
    { name: "flow.png", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) },
  ]);
  assert.equal(upload.files[0].parser, "manual-image-1");
  assert.equal(upload.files[0].status, "FAILED");
  assert.equal(upload.files[0].anchorCount, 0);
  assert.equal(state.documents.length, 1);
  assert.equal(state.batches[0].status, "FAILED");
  assert.match(state.batches[0].issues[0], /人工/);

  const anchor = await addStudyManualAnchor(
    db,
    actor,
    "study1",
    "1",
    upload.files[0].batchId,
    {
      at: "P1R1",
      raw: "人工框选确认区域：杀菌工序",
      locatorKind: "IMAGE_REGION",
      locator: { page: 1, x: 10, y: 20, width: 100, height: 30 },
    },
  );
  assert.equal(anchor.batchId, upload.files[0].batchId);
  assert.equal(anchor.at, "P1R1");
  assert.equal(anchor.locatorKind, "IMAGE_REGION");
  assert.equal(JSON.parse(anchor.locator!).width, 100);
  assert.equal(anchor.transcriptionBy, "编制人");
  assert.equal(anchor.hold, null);
  assert.equal(state.batches[0].status, "FAILED");
  await assert.rejects(
    () =>
      addStudyManualAnchor(db, actor, "study1", "1", upload.files[0].batchId, {
        at: "P1R1",
        raw: "重复位置",
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 409,
  );
});

test("M1-2 直接上传 DOC 自动转换解析，保留原件与转换件双摘要", async () => {
  const state = makeState();
  const db = makeDb(state);
  const convertedBytes = new Uint8Array(
    await readFile(path.join(projectRoot, "benchmark", "samples", "CN02", "converted.docx")),
  );
  let conversionCalls = 0;
  const options = {
    convertDoc: async () => {
      conversionCalls++;
      return { ok: true as const, bytes: convertedBytes, converter: "test-libreoffice" };
    },
  };
  const input = {
    name: "花胶罐头HACCP计划书.doc",
    bytes: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  };
  const result = await uploadStudyFiles(db, actor, "study1", "1", [input], undefined, options);
  assert.equal(result.files[0].parser, "m1-word-2");
  assert.equal(result.files[0].status, "PARTIAL");
  assert.equal(result.files[0].converted, true);
  assert.equal(result.files[0].converter, "test-libreoffice");
  assert.ok(result.files[0].anchorCount > 1000);
  assert.equal(conversionCalls, 1);
  assert.equal(state.documents.length, 2);
  assert.equal(state.fileVersions.length, 1);

  const originalVersion = state.fileVersions[0];
  const originalDocument = state.documents.find((document) => document.id === originalVersion.documentId);
  const convertedDocument = state.documents.find(
    (document) => document.id === result.files[0].parsedDocumentId,
  );
  assert.ok(originalDocument && convertedDocument);
  assert.notEqual(originalDocument!.id, convertedDocument!.id);
  assert.notEqual(originalDocument!.sha256, convertedDocument!.sha256);
  assert.equal(originalDocument!.mimeType, "application/msword");
  assert.equal(
    convertedDocument!.mimeType,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  assert.equal(state.batches[0].parsedDocumentId, convertedDocument!.id);
  assert.equal(state.batches[0].converter, "test-libreoffice");

  const second = await uploadStudyFiles(db, actor, "study1", "1", [input], undefined, {
    convertDoc: async () => {
      throw new Error("同摘要重传不应再次转换");
    },
  });
  assert.equal(second.files[0].documentReused, true);
  assert.equal(second.files[0].fileVersionReused, true);
  assert.equal(second.files[0].parseReused, true);
  assert.equal(second.files[0].converted, true);
  assert.equal(state.documents.length, 2);
  assert.equal(state.batches.length, 1);
  assert.equal(conversionCalls, 1);

  const otherRevision = await uploadStudyFiles(db, actor, "study1", "2", [input], undefined, {
    convertDoc: async () => {
      conversionCalls++;
      return { ok: false, issue: "不应再次转换" };
    },
  });
  assert.equal(otherRevision.files[0].parseReused, false);
  assert.equal(otherRevision.files[0].converted, true);
  assert.equal(otherRevision.files[0].converter, "test-libreoffice");
  assert.equal(conversionCalls, 2);
  assert.equal(state.documents.length, 2);
  assert.equal(state.batches.filter((batch) => batch.studyRevisionId === "rev2").length, 1);
});

test("M1-2 预解析结果只解析一次，事务失败回滚全部写入", async () => {
  const state = makeState();
  const db = makeDb(state);
  const bytes = await xlsxBytes("事务测试");
  const file = { name: "notes.xlsx", bytes };
  // Force the DB write to fail after the document/version/link have been
  // created to exercise rollback.
  const originalCreate = db.importBatch.create;
  db.importBatch.create = async () => {
    throw new Error("simulated batch insert failure");
  };
  await assert.rejects(
    () => uploadStudyFiles(db, actor, "study1", "1", [file]),
    /simulated batch insert failure/,
  );
  assert.equal(state.documents.length, 0);
  assert.equal(state.fileVersions.length, 0);
  assert.equal(state.studyFiles.length, 0);
  assert.equal(state.batches.length, 0);
  assert.equal(state.anchors.length, 0);

  db.importBatch.create = originalCreate;
  // A normal upload is still idempotent on replay (existing batch reused).
  const first = await uploadStudyFiles(db, actor, "study1", "1", [file]);
  const replay = await uploadStudyFiles(db, actor, "study1", "1", [file]);
  assert.equal(replay.files[0].parseReused, true);
  assert.equal(state.documents.length, 1);
  assert.equal(state.fileVersions.length, 1);
  assert.equal(state.studyFiles.length, 1);
  assert.equal(state.batches.length, 1);
  assert.equal(first.files[0].batchId, replay.files[0].batchId);
});

test("M1-2 相同内容以不同文件名上传时保留独立业务文件名", async () => {
  const state = makeState();
  const db = makeDb(state);
  const bytes = new TextEncoder().encode("same document bytes");
  const first = await uploadStudyFiles(db, actor, "study1", "1", [{ name: "危害分析.xlsx", bytes }]);
  const second = await uploadStudyFiles(db, actor, "study1", "2", [{ name: "监控记录.xlsx", bytes }]);
  assert.equal(first.files[0].documentId, second.files[0].documentId);
  assert.notEqual(first.files[0].fileVersionId, second.files[0].fileVersionId);
  assert.equal(second.files[0].name, "监控记录.xlsx");
  assert.equal(second.files[0].previousId, null);
  assert.equal(state.documents.length, 1);
  assert.equal(state.fileVersions.length, 2);
});

test("M1-2 直接上传 DOC 转换失败时保留原件并回退人工定位", async () => {
  const state = makeState();
  const db = makeDb(state);
  const input = {
    name: "legacy-plan.doc",
    bytes: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  };
  const result = await uploadStudyFiles(db, actor, "study1", "1", [input], undefined, {
    convertDoc: async () => ({ ok: false, issue: "LibreOffice 不可用" }),
  });
  assert.equal(result.files[0].parser, "manual-legacy-1");
  assert.equal(result.files[0].status, "FAILED");
  assert.equal(result.files[0].converted, false);
  assert.equal(result.files[0].converter, null);
  assert.equal(result.files[0].anchorCount, 0);
  assert.equal(state.documents.length, 1);
  assert.equal(state.batches.length, 1);
  assert.equal(state.batches[0].parsedDocumentId, state.fileVersions[0].documentId);
  assert.match(state.batches[0].issues[0], /LibreOffice/);

  const convertedBytes = new Uint8Array(
    await readFile(path.join(projectRoot, "benchmark", "samples", "CN02", "converted.docx")),
  );
  const retried = await uploadStudyFiles(db, actor, "study1", "1", [input], undefined, {
    convertDoc: async () => ({ ok: true, bytes: convertedBytes, converter: "test-libreoffice" }),
  });
  assert.equal(retried.files[0].parser, "m1-word-2");
  assert.equal(retried.files[0].converted, true);
  assert.equal(retried.files[0].parseReused, false);
  assert.equal(state.batches.length, 2);
});

test("M1-2 上传要求编制权限并保持跨组织不可见", async () => {
  const state = makeState();
  const db = makeDb(state);
  const bytes = await xlsxBytes("杀菌");
  await assert.rejects(
    () => uploadStudyFiles(db, { id: "reviewer" }, "study1", "1", [{ name: "hazard.xlsx", bytes }]),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  await assert.rejects(
    () => uploadStudyFiles(db, { id: "memberB" }, "study1", "1", [{ name: "hazard.xlsx", bytes }]),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  assert.equal(state.documents.length, 0);
});
