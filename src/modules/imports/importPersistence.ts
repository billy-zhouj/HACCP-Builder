// Server-only persistence for M1 import review.
//
// Isolation rule: every operation starts by loading the plan with
// `{ id: planId, userId: actor.id }`. If that fails we return 404, so a
// signed-in user cannot discover or touch another user's files, batches,
// anchors or review records. Every nested lookup is additionally scoped by
// that already-verified planId.
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { getAccessiblePlan } from "@/modules/auth/access";
import { fields, guard } from "@/lib/planImport";

export type ImportActor = {
  id: string;
  name?: string | null;
  email: string;
};

/** Only the delegates this module needs, which keeps the service unit-testable. */
export type ImportDb = Pick<
  PrismaClient,
  | "plan"
  | "sourceFile"
  | "importBatch"
  | "sourceAnchor"
  | "reviewRecord"
  | "processStep"
  | "stepMatch"
  | "fieldCandidate"
  | "factVersion"
  | "factSource"
  | "membership"
>;

export class ImportError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ImportError";
  }
}

export const fieldKeys = new Set(fields.map((f) => f.key));
export const fieldKey = z.string().refine((value) => fieldKeys.has(value), "未知字段");

const parseAnchorSchema = z
  .object({
    at: z.string().trim().min(1).max(500),
    raw: z.string().max(1_000_000),
    heading: z.string().max(2_000).default(""),
    field: fieldKey.nullish(),
    hold: z.string().max(500).nullish(),
  })
  .strict();

const createImportSchema = z
  .object({
    file: z
      .object({
        name: z.string().trim().min(1).max(255),
        sha256: z
          .string()
          .regex(/^[0-9a-f]{64}$/i, "文件摘要必须是 64 位十六进制")
          .transform((value) => value.toLowerCase()),
        parser: z.string().trim().min(1).max(100),
        template: z.boolean().optional().default(false),
        example: z.boolean().optional().default(false),
      })
      .strict(),
    issues: z.array(z.string().max(2_000)).max(2_000).default([]),
    anchors: z.array(parseAnchorSchema).max(20_000).default([]),
  })
  .strict();

const addAnchorSchema = z
  .object({
    at: z.string().trim().min(1).max(500),
    raw: z
      .string()
      .max(1_000_000)
      .refine((value) => value.trim().length > 0, "请填写原文"),
  })
  .strict();

const reviewInputSchema = z
  .object({
    at: z.string().trim().min(1).max(500),
    field: fieldKey,
    reason: z.string().trim().min(1).max(5_000),
    status: z.enum(["核对一致", "排除", "待补证"]),
  })
  .strict();

export type NormalizedImport = {
  file: {
    name: string;
    sha256: string;
    parser: string;
    template: boolean;
    example: boolean;
  };
  issues: string[];
  anchors: {
    at: string;
    raw: string;
    heading: string;
    field: string | null;
    hold: string | null;
  }[];
};

export function parseInput<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".");
    throw new ImportError(
      422,
      "INVALID_IMPORT_INPUT",
      (path ? `${path}: ` : "") + (issue?.message ?? "数据格式无效"),
    );
  }
  return parsed.data;
}

/**
 * Validates the parser output submitted by the client and clears candidate
 * fields the server knows must stay isolated. A held/template/example anchor
 * can never carry a candidate field, regardless of what the client sent.
 */
export function parseImportInput(input: unknown): NormalizedImport {
  const raw = parseInput(createImportSchema, input);
  const seen = new Set<string>();
  const anchors = raw.anchors.map((anchor) => {
    if (seen.has(anchor.at)) {
      throw new ImportError(
        422,
        "DUPLICATE_ANCHOR_LOCATION",
        `位置重复：${anchor.at}，请保留原记录并另列更正位置`,
      );
    }
    seen.add(anchor.at);
    const hold = raw.file.template
      ? "模板仅供参考"
      : raw.file.example
        ? "示例或提示"
        : (anchor.hold ?? null);
    return {
      at: anchor.at,
      raw: anchor.raw,
      heading: anchor.heading,
      field: hold ? null : (anchor.field ?? null),
      hold,
    };
  });
  return { file: raw.file, issues: raw.issues, anchors };
}

export function importFingerprint(input: NormalizedImport) {
  const payload = {
    parser: input.file.parser,
    issues: input.issues,
    anchors: input.anchors.map((anchor, index) => ({ index, ...anchor })),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function importStatus(input: Pick<NormalizedImport, "anchors" | "issues">) {
  if (!input.anchors.length && input.issues.length) return "FAILED";
  return input.issues.length ? "PARTIAL" : "PARSED";
}

/** Why an anchor may not be adopted, or null when it may be reviewed as fact. */
export function adoptionBlock(
  sourceFile: { template: boolean; example: boolean },
  anchor: { raw: string; hold?: string | null },
): string | null {
  if (sourceFile.example) return "示例或提示";
  if (anchor.hold) return anchor.hold;
  return guard(anchor.raw, sourceFile.template) ?? null;
}

export function manualAnchorHold(
  sourceFile: { template: boolean; example: boolean },
  raw: string,
): string | null {
  if (sourceFile.example) return "示例或提示";
  return guard(raw, sourceFile.template) ?? null;
}

export const actorName = (actor: ImportActor) => actor.name?.trim() || actor.email;

export async function requireOwnedPlan(db: ImportDb, actor: ImportActor, planId: string) {
  if (!actor.id.trim()) throw new ImportError(401, "UNAUTHORIZED", "未授权");
  if (!planId.trim()) throw new ImportError(404, "PLAN_NOT_FOUND", "未找到该计划");
  const plan = await getAccessiblePlan(db, planId, actor.id);
  if (!plan) throw new ImportError(404, "PLAN_NOT_FOUND", "未找到该计划");
}

const fileSelect = {
  id: true,
  name: true,
  sha256: true,
  parser: true,
  template: true,
  example: true,
  previousId: true,
  uploadedById: true,
  createdAt: true,
} as const;

const batchSummarySelect = {
  id: true,
  planId: true,
  status: true,
  parser: true,
  issues: true,
  createdAt: true,
  sourceFile: { select: fileSelect },
  _count: { select: { anchors: true, reviews: true } },
} as const;

const batchDetailInclude = {
  sourceFile: { select: fileSelect },
  anchors: { orderBy: { position: "asc" as const } },
  reviews: {
    orderBy: { time: "desc" as const },
    include: { reviewer: { select: { id: true, name: true } } },
  },
} as const;

/** Register a source-file version and its parse batch, or reuse existing rows. */
export async function submitImport(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseImportInput(input);

  let sourceFile = await db.sourceFile.findFirst({
    where: { planId, sha256: parsed.file.sha256 },
    select: fileSelect,
  });
  if (!sourceFile) {
    const previous = await db.sourceFile.findFirst({
      where: { planId, name: parsed.file.name },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    sourceFile = await db.sourceFile.upsert({
      where: { planId_sha256: { planId, sha256: parsed.file.sha256 } },
      update: {},
      create: {
        planId,
        uploadedById: actor.id,
        name: parsed.file.name,
        sha256: parsed.file.sha256,
        parser: parsed.file.parser,
        template: parsed.file.template,
        example: parsed.file.example,
        previousId: previous?.id ?? null,
      },
      select: fileSelect,
    });
  }

  const fingerprint = importFingerprint(parsed);
  const existing = await db.importBatch.findUnique({
    where: { sourceFileId_fingerprint: { sourceFileId: sourceFile.id, fingerprint } },
    include: batchDetailInclude,
  });
  if (existing) return { reused: true, batch: existing };

  // Attach draft-time batch to the plan's current working DRAFT revision when available (V2 ADR-002).
  let draftRevisionId: string | null = null;
  if ((db as any).planRevision?.findFirst) {
    const draft = await (db as any).planRevision.findFirst({
      where: { planId, status: "DRAFT" },
      orderBy: { revision: "desc" },
    });
    draftRevisionId = draft?.id ?? null;
  }

  const batch = await db.importBatch.create({
    data: {
      planId,
      ...(draftRevisionId ? { revisionId: draftRevisionId } : {}),
      sourceFileId: sourceFile.id,
      createdById: actor.id,
      status: importStatus(parsed),
      parser: parsed.file.parser,
      issues: parsed.issues,
      fingerprint,
      anchors: {
        create: parsed.anchors.map((anchor, position) => ({
          at: anchor.at,
          raw: anchor.raw,
          heading: anchor.heading,
          field: anchor.field,
          hold: anchor.hold,
          position,
        })),
      },
    },
    include: batchDetailInclude,
  });
  return { reused: false, batch };
}

export async function listImportBatches(db: ImportDb, actor: ImportActor, planId: string) {
  await requireOwnedPlan(db, actor, planId);
  return db.importBatch.findMany({
    where: { planId },
    orderBy: { createdAt: "desc" },
    select: batchSummarySelect,
  });
}

export async function getImportBatch(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  batchId: string,
) {
  await requireOwnedPlan(db, actor, planId);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, planId },
    include: batchDetailInclude,
  });
  if (!batch) throw new ImportError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");
  return batch;
}

export async function listSourceFiles(db: ImportDb, actor: ImportActor, planId: string) {
  await requireOwnedPlan(db, actor, planId);
  return db.sourceFile.findMany({
    where: { planId },
    orderBy: { createdAt: "desc" },
    select: {
      ...fileSelect,
      _count: { select: { batches: true } },
    },
  });
}

export async function getSourceFile(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  fileId: string,
) {
  await requireOwnedPlan(db, actor, planId);
  const file = await db.sourceFile.findFirst({
    where: { id: fileId, planId },
    select: {
      ...fileSelect,
      batches: {
        orderBy: { createdAt: "desc" as const },
        select: batchSummarySelect,
      },
    },
  });
  if (!file) throw new ImportError(404, "SOURCE_FILE_NOT_FOUND", "未找到该来源文件");
  return file;
}

/** Add a manually transcribed location. The transcription author is the session user. */
export async function addAnchor(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  batchId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseInput(addAnchorSchema, input);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, planId },
    select: {
      id: true,
      sourceFile: { select: { template: true, example: true } },
    },
  });
  if (!batch) throw new ImportError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");

  const existing = await db.sourceAnchor.findUnique({
    where: { batchId_at: { batchId, at: parsed.at } },
    select: { id: true },
  });
  if (existing) {
    throw new ImportError(409, "ANCHOR_EXISTS", "位置重复，请保留原记录并另列更正位置");
  }
  const last = await db.sourceAnchor.findFirst({
    where: { batchId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const sourceFile = batch.sourceFile;
  if (!sourceFile) {
    throw new ImportError(409, "LEGACY_SOURCE_REQUIRED", "该批次没有旧版来源文件，请使用研究导入接口");
  }
  return db.sourceAnchor.create({
    data: {
      batchId,
      at: parsed.at,
      raw: parsed.raw,
      heading: "人工转录",
      field: null,
      hold: manualAnchorHold(sourceFile, parsed.raw),
      position: (last?.position ?? -1) + 1,
      transcriptionBy: actorName(actor),
      transcriptionAt: new Date(),
    },
  });
}

/** Append a review decision. The reviewer is always the signed-in user. */
export async function addReview(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  batchId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseInput(reviewInputSchema, input);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, planId },
    select: {
      id: true,
      sourceFile: { select: { sha256: true, parser: true, template: true, example: true } },
    },
  });
  if (!batch) throw new ImportError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");

  const anchor = await db.sourceAnchor.findFirst({
    where: { batchId, at: parsed.at },
  });
  if (!anchor) throw new ImportError(404, "ANCHOR_NOT_FOUND", "未找到该原文位置");

  const sourceFile = batch.sourceFile;
  if (!sourceFile) {
    throw new ImportError(409, "LEGACY_SOURCE_REQUIRED", "该批次没有旧版来源文件，请使用研究导入接口");
  }
  const block = adoptionBlock(sourceFile, anchor);
  if (parsed.status === "核对一致" && block) {
    throw new ImportError(422, "ISOLATED_ANCHOR", `隔离内容不能采纳：${block}`);
  }

  return db.reviewRecord.create({
    data: {
      batchId,
      anchorId: anchor.id,
      at: anchor.at,
      field: parsed.field,
      reason: parsed.reason,
      status: parsed.status,
      reviewerId: actor.id,
      reviewerName: actorName(actor),
      raw: anchor.raw,
      heading: anchor.heading,
      hold: anchor.hold,
      sha256: sourceFile.sha256,
      parser: sourceFile.parser,
      transcriptionBy: anchor.transcriptionBy,
      transcriptionAt: anchor.transcriptionAt,
      time: new Date(),
    },
    include: { reviewer: { select: { id: true, name: true } } },
  });
}
