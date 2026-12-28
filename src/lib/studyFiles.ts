// M1-2 study file ingestion: immutable original storage, SHA-256 dedupe,
// business file versions, parse batches and structured anchors.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { convertDocToDocx, type LegacyDocConversion } from "@/modules/imports/legacyDocConverter";
import { guard } from "@/lib/planImport";
import { getStudyRevision, getWritableStudyRevision, lockDraft, StudySetupError } from "@/lib/studySetup";
import {
  fileExtension,
  isSupportedStudyUpload,
  mimeTypeForFile,
  parseStudyFile,
  parserForFile,
  type StudyParseResult,
} from "@/lib/studyParsers";

export type StudyUploadFile = {
  name: string;
  mimeType?: string | null;
  bytes: Uint8Array;
};

export type StudyUploadActor = {
  id: string;
  name?: string | null;
  email?: string | null;
};

export type StudyUploadOptions = {
  convertDoc?: (bytes: Uint8Array) => Promise<LegacyDocConversion>;
  /** Internal prepared result, computed before opening the database transaction. */
  preparedParse?: StudyParseResult;
};

const configuredMaxBytes = Number(process.env.M1_UPLOAD_MAX_BYTES);
export const MAX_STUDY_UPLOAD_BYTES =
  Number.isFinite(configuredMaxBytes) && configuredMaxBytes > 0
    ? configuredMaxBytes
    : 25 * 1024 * 1024;
export const MAX_STUDY_UPLOAD_FILES = 20;
export const MAX_STUDY_UPLOAD_TOTAL_BYTES = 100 * 1024 * 1024;

const manualAnchorSchema = z
  .object({
    at: z.string().trim().min(1).max(500),
    raw: z.string().max(200_000),
    heading: z.string().trim().max(2_000).optional(),
    locatorKind: z.string().trim().max(100).optional(),
    locator: z.unknown().optional(),
  })
  .strict();

function normalizeRole(role?: string | null) {
  const value = role?.trim() ?? "";
  if (value.length > 100) {
    throw new StudySetupError(422, "INVALID_FILE_ROLE", "文件用途角色过长");
  }
  return value || null;
}

export function validateStudyUploadFiles(files: readonly StudyUploadFile[]) {
  if (!files.length) {
    throw new StudySetupError(422, "NO_FILES", "请至少选择一个待导入文件");
  }
  if (files.length > MAX_STUDY_UPLOAD_FILES) {
    throw new StudySetupError(422, "TOO_MANY_FILES", `单次最多上传 ${MAX_STUDY_UPLOAD_FILES} 个文件`);
  }
  const totalBytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (totalBytes > MAX_STUDY_UPLOAD_TOTAL_BYTES) {
    throw new StudySetupError(413, "BATCH_TOO_LARGE", "本批文件总大小超过限制");
  }
  for (const file of files) {
    const name = file.name.trim();
    if (!name) throw new StudySetupError(422, "INVALID_FILE_NAME", "文件名不能为空");
    if (!isSupportedStudyUpload(name)) {
      throw new StudySetupError(415, "UNSUPPORTED_FILE_TYPE", `不支持的文件格式：${name}`);
    }
    if (!file.bytes.byteLength) {
      throw new StudySetupError(422, "EMPTY_FILE", `文件为空：${name}`);
    }
    if (file.bytes.byteLength > MAX_STUDY_UPLOAD_BYTES) {
      throw new StudySetupError(
        413,
        "FILE_TOO_LARGE",
        `文件超过大小限制：${name}（上限 ${MAX_STUDY_UPLOAD_BYTES} 字节）`,
      );
    }
  }
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseFingerprint(parsed: StudyParseResult) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        parser: parsed.parser,
        status: parsed.status,
        issues: parsed.issues,
        anchors: parsed.anchors,
      }),
    )
    .digest("hex");
}

type StoredImportBatch = {
  id: string;
  parser: string;
  status: string;
  issues: string[];
  sourceFileVersionId: string | null;
  studyRevisionId: string | null;
  parsedDocumentId: string | null;
  converter: string | null;
  _count: { anchors: number };
};

type DerivedDocument = {
  id: string;
  sha256: string;
  content: Uint8Array | null;
  mimeType: string | null;
  byteSize: number | null;
};

function convertedDocxName(name: string) {
  return /\.doc$/i.test(name) ? name.replace(/\.doc$/i, ".docx") : `${name}.docx`;
}

async function parseSafely(
  name: string,
  bytes: Uint8Array,
  fallbackParser: string,
): Promise<StudyParseResult> {
  try {
    return await parseStudyFile(name, bytes);
  } catch {
    return {
      parser: fallbackParser,
      status: "FAILED",
      issues: ["解析器运行异常，已保留原件，请人工定位"],
      anchors: [],
    };
  }
}

async function findBatchByParser(
  db: PrismaClient,
  studyRevisionId: string,
  sourceFileVersionId: string,
  parser: string,
): Promise<StoredImportBatch | null> {
  return db.importBatch.findFirst({
    where: { studyRevisionId, sourceFileVersionId, parser },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { anchors: true } } },
  });
}

async function findPriorConvertedDocument(db: PrismaClient, sourceFileVersionId: string) {
  const prior = await db.importBatch.findFirst({
    where: {
      sourceFileVersionId,
      parser: "m1-word-2",
      parsedDocumentId: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: {
      converter: true,
      parsedDocument: {
        select: { id: true, sha256: true, content: true, mimeType: true, byteSize: true },
      },
    },
  });
  if (!prior?.parsedDocument?.content) return null;
  return {
    document: prior.parsedDocument as DerivedDocument,
    converter: prior.converter ?? "libreoffice",
  };
}

async function ensureDerivedDocument(
  db: PrismaClient,
  organizationId: string,
  bytes: Uint8Array,
  mimeType: string,
  createdById: string,
): Promise<DerivedDocument> {
  const digest = sha256(bytes);
  const existing = await db.sourceDocument.findUnique({
    where: { organizationId_sha256: { organizationId, sha256: digest } },
    select: { id: true, sha256: true, content: true, mimeType: true, byteSize: true },
  });
  if (existing) return existing as DerivedDocument;
  return db.sourceDocument.create({
    data: {
      organizationId,
      sha256: digest,
      mimeType,
      byteSize: bytes.byteLength,
      storageKey: `${organizationId}/${digest}`,
      content: Buffer.from(bytes),
      createdById,
    },
    select: { id: true, sha256: true, content: true, mimeType: true, byteSize: true },
  }) as Promise<DerivedDocument>;
}

async function createStudyBatch(
  db: PrismaClient,
  input: {
    studyRevisionId: string;
    sourceFileVersionId: string;
    createdById: string;
    parsedDocumentId: string;
    converter: string | null;
    parsed: StudyParseResult;
  },
): Promise<StoredImportBatch> {
  const fingerprint = parseFingerprint(input.parsed);
  return db.importBatch.create({
    data: {
      studyRevisionId: input.studyRevisionId,
      sourceFileVersionId: input.sourceFileVersionId,
      parsedDocumentId: input.parsedDocumentId,
      converter: input.converter,
      createdById: input.createdById,
      status: input.parsed.status,
      parser: input.parsed.parser,
      issues: input.parsed.issues,
      fingerprint,
      anchors: {
        create: input.parsed.anchors.map((anchor) => ({
          at: anchor.at,
          raw: anchor.raw,
          heading: anchor.heading,
          field: anchor.field,
          hold: anchor.hold,
          position: anchor.position,
          locatorKind: anchor.locatorKind,
          locator: JSON.stringify(anchor.locator),
          contentRole: anchor.contentRole,
          valueState: anchor.valueState,
        })),
      },
    },
    include: { _count: { select: { anchors: true } } },
  });
}

async function ensureManualLegacyBatch(
  db: PrismaClient,
  input: {
    studyRevisionId: string;
    sourceFileVersionId: string;
    createdById: string;
    documentId: string;
    issue: string;
  },
) {
  const existing = await findBatchByParser(
    db,
    input.studyRevisionId,
    input.sourceFileVersionId,
    "manual-legacy-1",
  );
  if (existing) return { batch: existing, parseReused: true };
  const parsed: StudyParseResult = {
    parser: "manual-legacy-1",
    status: "FAILED",
    issues: [input.issue],
    anchors: [],
  };
  return {
    batch: await createStudyBatch(db, {
      studyRevisionId: input.studyRevisionId,
      sourceFileVersionId: input.sourceFileVersionId,
      createdById: input.createdById,
      parsedDocumentId: input.documentId,
      converter: null,
      parsed,
    }),
    parseReused: false,
  };
}

async function createFileVersionWithPrevious(
  db: PrismaClient,
  organizationId: string,
  documentId: string,
  name: string,
  createdById: string,
) {
  const previous = await db.sourceFileVersion.findFirst({
    where: { name, document: { organizationId }, next: { none: {} } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return db.sourceFileVersion.create({
    data: {
      documentId,
      name,
      previousId: previous?.id ?? null,
      createdById,
    },
  });
}

async function uploadStudyFilesImpl(
  db: PrismaClient,
  actor: StudyUploadActor,
  studyId: string,
  revisionRef: string,
  inputFiles: readonly StudyUploadFile[],
  roleInput?: string | null,
  options?: StudyUploadOptions,
) {
  const { study, revision } = await getWritableStudyRevision(db, actor.id, studyId, revisionRef);
  // File identities and content are shared across revisions of this organization.
  await db.$queryRaw`SELECT id FROM "Organization" WHERE id = ${study.organizationId} FOR NO KEY UPDATE`;
  await lockDraft(db, revision.id, "STUDY_REVISION_WRITABLE_REQUIRED");
  validateStudyUploadFiles(inputFiles);
  const role = normalizeRole(roleInput);
  const convertDoc = options?.convertDoc ?? convertDocToDocx;
  const results: Array<{
    documentId: string;
    fileVersionId: string;
    name: string;
    sha256: string;
    byteSize: number;
    mimeType: string;
    previousId: string | null;
    documentReused: boolean;
    fileVersionReused: boolean;
    studyFileReused: boolean;
    batchId: string;
    parser: string;
    status: string;
    issues: string[];
    anchorCount: number;
    parseReused: boolean;
    parsedDocumentId: string;
    converted: boolean;
    converter: string | null;
  }> = [];

  for (const input of inputFiles) {
    const name = input.name.trim();
    const bytes = Buffer.from(input.bytes);
    const digest = sha256(bytes);
    // Never trust a browser-supplied MIME type for stored/returned originals.
    const mimeType = mimeTypeForFile(name);

    const existingDocument = await db.sourceDocument.findUnique({
      where: {
        organizationId_sha256: {
          organizationId: study.organizationId,
          sha256: digest,
        },
      },
      include: {
        versions: {
          where: { name },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    let documentId: string;
    let version: {
      id: string;
      name: string;
      previousId: string | null;
      documentId: string;
    };
    let documentReused: boolean;
    let fileVersionReused: boolean;

    if (existingDocument) {
      documentId = existingDocument.id;
      documentReused = true;
      const existingVersion = existingDocument.versions.find((item: { name: string }) => item.name === name);
      if (existingVersion) {
        version = existingVersion;
        fileVersionReused = true;
      } else {
        version = await createFileVersionWithPrevious(
          db,
          study.organizationId,
          documentId,
          name,
          actor.id,
        );
        fileVersionReused = false;
      }
    } else {
      const previous = await db.sourceFileVersion.findFirst({
        where: { name, document: { organizationId: study.organizationId }, next: { none: {} } },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      const created = await db.sourceDocument.create({
        data: {
          organizationId: study.organizationId,
          sha256: digest,
          mimeType,
          byteSize: bytes.byteLength,
          storageKey: `${study.organizationId}/${digest}`,
          content: bytes,
          createdById: actor.id,
          versions: {
            create: {
              name,
              previousId: previous?.id ?? null,
              createdById: actor.id,
            },
          },
        },
        include: { versions: true },
      });
      documentId = created.id;
      documentReused = false;
      const createdVersion = created.versions[0];
      if (!createdVersion) {
        throw new StudySetupError(500, "FILE_VERSION_CREATE_FAILED", "文件版本创建失败");
      }
      version = createdVersion;
      fileVersionReused = false;
    }

    const existingLink = await db.studyFile.findUnique({
      where: {
        studyRevisionId_fileVersionId: {
          studyRevisionId: revision.id,
          fileVersionId: version.id,
        },
      },
    });
    if (existingLink) {
      if (role !== null && existingLink.role !== role) {
        await db.studyFile.update({ where: { id: existingLink.id }, data: { role } });
      }
    } else {
      await db.studyFile.create({
        data: {
          studyRevisionId: revision.id,
          fileVersionId: version.id,
          role,
        },
      });
    }

    let batch!: StoredImportBatch;
    let parseReused = false;
    let parsedDocumentId = documentId;
    let converter: string | null = null;
    let converted = false;

    if (fileExtension(version.name) === "doc") {
      const convertedBatch = await findBatchByParser(
        db,
        revision.id,
        version.id,
        "m1-word-2",
      );
      if (convertedBatch) {
        batch = convertedBatch;
        parseReused = true;
        parsedDocumentId = convertedBatch.parsedDocumentId ?? documentId;
        converter = convertedBatch.converter;
        converted = parsedDocumentId !== documentId;
      } else {
        let derived = await findPriorConvertedDocument(db, version.id).then((prior) =>
          prior
            ? { document: prior.document, converter: prior.converter }
            : null,
        );
        if (!derived) {
          let conversion: LegacyDocConversion;
          try {
            conversion = await convertDoc(bytes);
          } catch {
            conversion = { ok: false, issue: "旧版 DOC 转换器运行异常，请上传转换件或人工定位" };
          }
          if (conversion.ok) {
            const derivedName = convertedDocxName(version.name);
            const document = await ensureDerivedDocument(
              db,
              study.organizationId,
              conversion.bytes,
              mimeTypeForFile(derivedName),
              actor.id,
            );
            derived = { document, converter: conversion.converter };
          } else {
            const manual = await ensureManualLegacyBatch(db, {
              studyRevisionId: revision.id,
              sourceFileVersionId: version.id,
              createdById: actor.id,
              documentId,
              issue: conversion.issue,
            });
            batch = manual.batch;
            parseReused = manual.parseReused;
          }
        }
        if (derived) {
          if (!derived.document.content) {
            const manual = await ensureManualLegacyBatch(db, {
              studyRevisionId: revision.id,
              sourceFileVersionId: version.id,
              createdById: actor.id,
              documentId,
              issue: "自动转换得到的 DOCX 内容缺失，请上传转换件或人工定位",
            });
            batch = manual.batch;
            parseReused = manual.parseReused;
          } else {
            const derivedName = convertedDocxName(version.name);
            const parsed = await parseSafely(
              derivedName,
              new Uint8Array(derived.document.content),
              "m1-word-2",
            );
            batch = await createStudyBatch(db, {
              studyRevisionId: revision.id,
              sourceFileVersionId: version.id,
              createdById: actor.id,
              parsedDocumentId: derived.document.id,
              converter: derived.converter,
              parsed,
            });
            parseReused = false;
            parsedDocumentId = derived.document.id;
            converter = derived.converter;
            converted = parsedDocumentId !== documentId;
          }
        }
      }
    } else {
      const parserName = parserForFile(version.name);
      const existingBatch = await findBatchByParser(
        db,
        revision.id,
        version.id,
        parserName,
      );
      if (existingBatch) {
        batch = existingBatch;
        parseReused = true;
        parsedDocumentId = existingBatch.parsedDocumentId ?? documentId;
        converter = existingBatch.converter;
        converted = parsedDocumentId !== documentId;
      } else {
        const parsed = options?.preparedParse ?? await parseSafely(version.name, bytes, parserName);
        batch = await createStudyBatch(db, {
          studyRevisionId: revision.id,
          sourceFileVersionId: version.id,
          createdById: actor.id,
          parsedDocumentId: documentId,
          converter: null,
          parsed,
        });
        parseReused = false;
      }
    }

    results.push({
      documentId,
      fileVersionId: version.id,
      name: version.name,
      sha256: digest,
      byteSize: bytes.byteLength,
      mimeType,
      previousId: version.previousId,
      documentReused,
      fileVersionReused,
      studyFileReused: Boolean(existingLink),
      batchId: batch.id,
      parser: batch.parser,
      status: batch.status,
      issues: batch.issues,
      anchorCount: batch._count.anchors,
      parseReused,
      parsedDocumentId,
      converted,
      converter,
    });
  }

  return {
    studyId: study.id,
    revisionId: revision.id,
    revision: revision.revision,
    files: results,
  };
}

/**
 * Each uploaded file commits independently. Parsing/conversion runs before the
 * database transaction; source bytes, business version, study link, batch and
 * anchors are then committed atomically. Batch uploads return only after every
 * file succeeds; a failure leaves prior file commits intact and safe to retry.
 */
export async function uploadStudyFiles(
  db: PrismaClient,
  actor: StudyUploadActor,
  studyId: string,
  revisionRef: string,
  inputFiles: readonly StudyUploadFile[],
  roleInput?: string | null,
  options?: StudyUploadOptions,
) {
  const txDb = db as PrismaClient & {
    $transaction?: <T>(work: (tx: PrismaClient) => Promise<T>) => Promise<T>;
  };
  if (!txDb.$transaction) {
    throw new StudySetupError(500, "TRANSACTION_REQUIRED", "文件导入需要数据库事务支持");
  }
  const prepared = await Promise.all(inputFiles.map(async (file) => {
    const name = file.name.trim();
    const bytes = Buffer.from(file.bytes);
    if (fileExtension(name) !== "doc") {
      return { ...file, name, bytes, parsed: await parseSafely(name, bytes, parserForFile(name)), conversion: null as LegacyDocConversion | null };
    }
    let conversion: LegacyDocConversion;
    try {
      conversion = await (options?.convertDoc ?? convertDocToDocx)(bytes);
    } catch {
      conversion = { ok: false, issue: "旧版 DOC 转换器运行异常，请上传转换件或人工定位" };
    }
    const parsed = conversion.ok
      ? await parseSafely(convertedDocxName(name), conversion.bytes, "m1-word-2")
      : { parser: "manual-legacy-1", status: "FAILED" as const, issues: [conversion.issue], anchors: [] };
    return { ...file, name, bytes, parsed, conversion };
  }));
  const results = [];
  for (const file of prepared) {
    results.push(await txDb.$transaction!((tx) => uploadStudyFilesImpl(
      tx as PrismaClient, actor, studyId, revisionRef, [{ name: file.name, mimeType: file.mimeType, bytes: file.bytes }], roleInput,
      {
        convertDoc: async () => file.conversion ?? { ok: false, issue: "conversion was precomputed" },
        preparedParse: file.parsed,
      },
    )));
  }
  return {
    studyId: results[0]?.studyId ?? studyId,
    revisionId: results[0]?.revisionId ?? null,
    revision: results[0]?.revision ?? null,
    files: results.flatMap((result) => result.files),
  };
}

export async function listStudyImports(
  db: PrismaClient,
  userId: string,
  studyId: string,
  revisionRef: string,
) {
  const revision = await getStudyRevision(db, userId, studyId, revisionRef);
  return db.importBatch.findMany({
    where: { studyRevisionId: revision.id },
    orderBy: { createdAt: "desc" },
    include: {
      sourceFileVersion: {
        include: {
          document: { select: { id: true, sha256: true, mimeType: true, byteSize: true } },
        },
      },
      parsedDocument: { select: { id: true, sha256: true, mimeType: true, byteSize: true } },
      _count: { select: { anchors: true } },
    },
  });
}

export async function getStudyImport(
  db: PrismaClient,
  userId: string,
  studyId: string,
  revisionRef: string,
  batchId: string,
) {
  const revision = await getStudyRevision(db, userId, studyId, revisionRef);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, studyRevisionId: revision.id },
    include: {
      sourceFileVersion: {
        include: {
          document: { select: { id: true, sha256: true, mimeType: true, byteSize: true } },
        },
      },
      parsedDocument: { select: { id: true, sha256: true, mimeType: true, byteSize: true } },
      anchors: { orderBy: { position: "asc" } },
    },
  });
  if (!batch) throw new StudySetupError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");
  return batch;
}

export async function getStudyImportContent(
  db: PrismaClient,
  userId: string,
  studyId: string,
  revisionRef: string,
  batchId: string,
) {
  const revision = await getStudyRevision(db, userId, studyId, revisionRef);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, studyRevisionId: revision.id },
    include: {
      sourceFileVersion: {
        include: {
          document: {
            select: { id: true, sha256: true, mimeType: true, byteSize: true, content: true },
          },
        },
      },
      parsedDocument: {
        select: { id: true, sha256: true, mimeType: true, byteSize: true, content: true },
      },
    },
  });
  if (!batch) throw new StudySetupError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");
  const document = batch.parsedDocument ?? batch.sourceFileVersion?.document;
  if (!document) {
    throw new StudySetupError(404, "SOURCE_CONTENT_MISSING", "未找到可回看的解析原件");
  }
  if (!document.content) {
    throw new StudySetupError(404, "SOURCE_CONTENT_MISSING", "原件内容缺失");
  }
  const originalName = batch.sourceFileVersion?.name ?? "source";
  const converted = Boolean(
    batch.parsedDocument &&
      batch.sourceFileVersion &&
      batch.parsedDocument.sha256 !== batch.sourceFileVersion.document.sha256,
  );
  return {
    name: converted ? convertedDocxName(originalName) : originalName,
    mimeType: document.mimeType ?? mimeTypeForFile(originalName),
    sha256: document.sha256,
    byteSize: document.byteSize,
    content: document.content,
    converted,
  };
}

export async function addStudyManualAnchor(
  db: PrismaClient,
  actor: StudyUploadActor,
  studyId: string,
  revisionRef: string,
  batchId: string,
  input: unknown,
) {
  const parsedInput = manualAnchorSchema.safeParse(input);
  if (!parsedInput.success) {
    const issue = parsedInput.error.issues[0];
    throw new StudySetupError(
      422,
      "INVALID_ANCHOR_INPUT",
      (issue?.path.join(".") ? `${issue.path.join(".")}: ` : "") + (issue?.message ?? "数据格式无效"),
    );
  }
  const parsed = parsedInput.data;
  return db.$transaction(async (db) => {
  const { revision } = await getWritableStudyRevision(db, actor.id, studyId, revisionRef);
  await lockDraft(db, revision.id, "STUDY_REVISION_WRITABLE_REQUIRED");
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, studyRevisionId: revision.id },
    select: { id: true },
  });
  if (!batch) throw new StudySetupError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");
  const duplicate = await db.sourceAnchor.findUnique({
    where: { batchId_at: { batchId: batch.id, at: parsed.at } },
    select: { id: true },
  });
  if (duplicate) {
    throw new StudySetupError(409, "ANCHOR_AT_EXISTS", "该原文位置已存在锚点");
  }
  const last = await db.sourceAnchor.findFirst({
    where: { batchId: batch.id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const locator =
    parsed.locator === undefined ? null : JSON.stringify(parsed.locator);
  return db.sourceAnchor.create({
    data: {
      batchId: batch.id,
      at: parsed.at,
      raw: parsed.raw,
      heading: parsed.heading ?? "人工定位",
      field: null,
      hold: guard(parsed.raw, false) ?? null,
      position: (last?.position ?? -1) + 1,
      locatorKind: parsed.locatorKind ?? "MANUAL",
      locator,
      contentRole: null,
      valueState: null,
      transcriptionBy: actor.name || actor.email || actor.id,
      transcriptionAt: new Date(),
    },
  });
  });
}

export async function getStudyFileContent(
  db: PrismaClient,
  userId: string,
  studyId: string,
  revisionRef: string,
  fileVersionId: string,
) {
  const revision = await getStudyRevision(db, userId, studyId, revisionRef);
  const link = await db.studyFile.findUnique({
    where: {
      studyRevisionId_fileVersionId: {
        studyRevisionId: revision.id,
        fileVersionId,
      },
    },
    include: {
      fileVersion: {
        include: {
          document: {
            select: { content: true, mimeType: true, sha256: true, byteSize: true },
          },
        },
      },
    },
  });
  if (!link) throw new StudySetupError(404, "STUDY_FILE_NOT_FOUND", "该研究修订未引用此文件");
  if (!link.fileVersion.document.content) {
    throw new StudySetupError(404, "SOURCE_CONTENT_MISSING", "原件内容缺失");
  }
  return {
    name: link.fileVersion.name,
    mimeType: link.fileVersion.document.mimeType ?? mimeTypeForFile(link.fileVersion.name),
    sha256: link.fileVersion.document.sha256,
    byteSize: link.fileVersion.document.byteSize,
    content: link.fileVersion.document.content,
  };
}
