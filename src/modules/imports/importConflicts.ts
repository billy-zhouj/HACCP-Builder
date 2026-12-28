// Server-only persistence for M1 cross-source field conflict resolution.
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  fieldGroupStatus,
  normalizeFieldValue,
  summarizeFieldCandidates,
} from "@/domain/imports/fieldConflicts";
import {
  actorName,
  adoptionBlock,
  fieldKey,
  ImportError,
  parseInput,
  requireOwnedPlan,
  type ImportActor,
  type ImportDb,
} from "@/modules/imports/importPersistence";

const addCandidateSchema = z
  .object({
    anchorId: z.string().trim().min(1).max(200),
    field: fieldKey,
    scope: z.string().trim().min(1).max(300),
  })
  .strict();

const resolveFieldConflictSchema = z
  .object({
    field: fieldKey,
    scope: z.string().trim().min(1).max(300),
    candidateIds: z.array(z.string().trim().min(1).max(200)).min(1).max(1_000),
    decision: z.enum(["SELECT", "REVISE"]),
    value: z
      .string()
      .max(10_000)
      .refine((value) => value.trim().length > 0, "请填写核定值"),
    reason: z.string().trim().min(1).max(5_000),
    expectedVersion: z.number().int().min(0).optional(),
  })
  .strict();

const candidateInclude = {
  anchor: {
    select: {
      id: true,
      at: true,
      raw: true,
      heading: true,
      field: true,
      hold: true,
      batchId: true,
      batch: {
        select: {
          id: true,
          sourceFileId: true,
          sourceFileVersionId: true,
          sourceFile: { select: { id: true, name: true, sha256: true } },
        },
      },
    },
  },
} as const;

const factInclude = {
  sources: {
    include: {
      candidate: { include: candidateInclude },
    },
  },
  reviewer: { select: { id: true, name: true } },
} as const;

/** Registers one source anchor as evidence for a field within a scope. */
export async function addFieldCandidate(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseInput(addCandidateSchema, input);
  const anchor = await db.sourceAnchor.findFirst({
    where: { id: parsed.anchorId, batch: { planId } },
    select: {
      id: true,
      raw: true,
      hold: true,
      batch: { select: { sourceFile: { select: { template: true, example: true } } } },
    },
  });
  if (!anchor) throw new ImportError(404, "SOURCE_ANCHOR_NOT_FOUND", "未找到该原文位置");

  const sourceFile = anchor.batch.sourceFile;
  if (!sourceFile) {
    throw new ImportError(409, "LEGACY_SOURCE_REQUIRED", "该原文位置没有旧版来源文件，请使用研究导入接口");
  }
  const block = adoptionBlock(sourceFile, anchor);
  if (block) throw new ImportError(422, "ISOLATED_ANCHOR", `隔离内容不能作为候选：${block}`);

  const existing = await db.fieldCandidate.findFirst({
    where: {
      planId,
      anchorId: anchor.id,
      field: parsed.field,
      scope: parsed.scope,
    },
    include: candidateInclude,
  });
  if (existing) return { reused: true, candidate: existing };

  try {
    const candidate = await db.fieldCandidate.create({
      data: {
        planId,
        anchorId: anchor.id,
        field: parsed.field,
        scope: parsed.scope,
        createdById: actor.id,
      },
      include: candidateInclude,
    });
    return { reused: false, candidate };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await db.fieldCandidate.findFirst({
        where: { planId, anchorId: anchor.id, field: parsed.field, scope: parsed.scope },
        include: candidateInclude,
      });
      if (raced) return { reused: true, candidate: raced };
    }
    throw error;
  }
}

export async function listFieldCandidates(db: ImportDb, actor: ImportActor, planId: string) {
  await requireOwnedPlan(db, actor, planId);
  return db.fieldCandidate.findMany({
    where: { planId },
    include: candidateInclude,
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Lists field groups grouped by field + scope. A group stays CONFLICT until its
 * latest fact version cites every current candidate; new sources therefore
 * re-open the conflict instead of being silently ignored.
 */
export async function listFieldConflicts(db: ImportDb, actor: ImportActor, planId: string) {
  await requireOwnedPlan(db, actor, planId);
  const [candidates, facts] = await Promise.all([
    db.fieldCandidate.findMany({
      where: { planId },
      include: candidateInclude,
      orderBy: { createdAt: "asc" },
    }),
    db.factVersion.findMany({
      where: { planId },
      include: factInclude,
      orderBy: [{ field: "asc" }, { scope: "asc" }, { version: "desc" }],
    }),
  ]);

  const groups = new Map<string, { field: string; scope: string; candidates: typeof candidates }>();
  for (const candidate of candidates) {
    const key = `${candidate.field}\u0000${candidate.scope}`;
    const group = groups.get(key);
    if (group) group.candidates.push(candidate);
    else groups.set(key, { field: candidate.field, scope: candidate.scope, candidates: [candidate] });
  }
  const latestFacts = new Map<string, (typeof facts)[number]>();
  for (const fact of facts) {
    const key = `${fact.field}\u0000${fact.scope}`;
    if (!latestFacts.has(key)) latestFacts.set(key, fact);
  }

  return [...groups.values()]
    .map((group) => {
      const latest = latestFacts.get(`${group.field}\u0000${group.scope}`) ?? null;
      const values = group.candidates.map((candidate) => ({
        candidateId: candidate.id,
        value: candidate.anchor.raw,
        sourceFileId:
          candidate.anchor.batch.sourceFileId ??
          candidate.anchor.batch.sourceFileVersionId ??
          candidate.anchor.batch.id,
      }));
      const summary = summarizeFieldCandidates(values);
      return {
        field: group.field,
        scope: group.scope,
        status: fieldGroupStatus(
          values,
          latest?.sources.map((source) => source.candidateId) ?? null,
        ),
        ...summary,
        candidates: group.candidates,
        latest,
      };
    })
    .sort((a, b) => a.field.localeCompare(b.field) || a.scope.localeCompare(b.scope));
}

/** Appends a reviewed fact that cites all current candidates of one group. */
export async function resolveFieldConflict(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseInput(resolveFieldConflictSchema, input);
  if (new Set(parsed.candidateIds).size !== parsed.candidateIds.length) {
    throw new ImportError(422, "DUPLICATE_FIELD_CANDIDATE", "候选来源位置重复");
  }

  const candidates = await db.fieldCandidate.findMany({
    where: { planId, field: parsed.field, scope: parsed.scope },
    include: candidateInclude,
  });
  const currentIds = new Set(candidates.map((candidate) => candidate.id));
  const givenIds = new Set(parsed.candidateIds);
  if (
    candidates.length !== givenIds.size ||
    [...givenIds].some((id) => !currentIds.has(id))
  ) {
    throw new ImportError(
      409,
      "STALE_FIELD_CONFLICT",
      "字段候选已变化，请刷新冲突后再处理",
    );
  }

  const values = candidates.map((candidate) => ({
    candidateId: candidate.id,
    value: candidate.anchor.raw,
    sourceFileId:
      candidate.anchor.batch.sourceFileId ??
      candidate.anchor.batch.sourceFileVersionId ??
      candidate.anchor.batch.id,
  }));
  const summary = summarizeFieldCandidates(values);
  if (candidates.length < 2 || summary.sourceFileCount < 2) {
    throw new ImportError(422, "NOT_CROSS_SOURCE_CONFLICT", "至少需要来自两份来源文件的候选");
  }
  if (summary.distinctValues.length < 2) {
    throw new ImportError(422, "NO_FIELD_CONFLICT", "各来源值一致，无需消解冲突");
  }

  const latest = await db.factVersion.findFirst({
    where: { planId, field: parsed.field, scope: parsed.scope },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const currentVersion = latest?.version ?? 0;
  if (
    parsed.expectedVersion !== undefined &&
    parsed.expectedVersion !== currentVersion
  ) {
    throw new ImportError(409, "STALE_REVISION", "字段结论已被更新，请刷新后重试");
  }

  let value = parsed.value.trim();
  if (parsed.decision === "SELECT") {
    const selected = candidates.find(
      (candidate) =>
        normalizeFieldValue(candidate.anchor.raw) === normalizeFieldValue(parsed.value),
    );
    if (!selected) {
      throw new ImportError(422, "VALUE_NOT_FROM_SOURCE", "选择值必须与某个来源原文一致");
    }
    value = selected.anchor.raw;
  }

  try {
    return await db.factVersion.create({
      data: {
        planId,
        field: parsed.field,
        scope: parsed.scope,
        decision: parsed.decision,
        value,
        reason: parsed.reason,
        version: currentVersion + 1,
        reviewerId: actor.id,
        reviewerName: actorName(actor),
        sources: { create: candidates.map((candidate) => ({ candidateId: candidate.id })) },
      },
      include: factInclude,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ImportError(409, "STALE_REVISION", "字段结论已被更新，请刷新后重试");
    }
    throw error;
  }
}

export async function getFactVersion(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  factId: string,
) {
  await requireOwnedPlan(db, actor, planId);
  const fact = await db.factVersion.findFirst({
    where: { id: factId, planId },
    include: factInclude,
  });
  if (!fact) throw new ImportError(404, "FIELD_FACT_NOT_FOUND", "未找到该字段结论");
  return fact;
}
