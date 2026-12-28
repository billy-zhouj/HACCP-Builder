// Server-only persistence for M1 step pairing candidates.
import { z } from "zod";
import { matchStepCandidates } from "@/domain/imports/stepPairing";
import {
  actorName,
  ImportError,
  parseInput,
  requireOwnedPlan,
  type ImportActor,
  type ImportDb,
} from "@/modules/imports/importPersistence";

const reviewStepMatchSchema = z
  .object({
    status: z.enum(["CONFIRMED", "REJECTED"]),
    reason: z.string().trim().min(1).max(5_000),
  })
  .strict();

const stepMatchInclude = {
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
          sourceFile: { select: { id: true, name: true, sha256: true } },
        },
      },
    },
  },
  processStep: {
    select: {
      id: true,
      name: true,
      order: true,
      description: true,
      product: { select: { id: true, name: true } },
    },
  },
  reviewer: { select: { id: true, name: true } },
} as const;

/**
 * Creates PENDING same-name pairing candidates for the batch's adoptable
 * `flow.step` anchors. Calling it again is idempotent; it never changes an
 * existing candidate's review status or creates a CONFIRMED link.
 */
export async function proposeStepMatches(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  batchId: string,
) {
  await requireOwnedPlan(db, actor, planId);
  const batch = await db.importBatch.findFirst({
    where: { id: batchId, planId },
    select: {
      id: true,
      sourceFile: { select: { template: true, example: true } },
      anchors: {
        where: { field: "flow.step", hold: null },
        select: { id: true, raw: true },
        orderBy: { position: "asc" },
      },
    },
  });
  if (!batch) throw new ImportError(404, "IMPORT_NOT_FOUND", "未找到该解析批次");
  if (!batch.sourceFile || batch.sourceFile.template || batch.sourceFile.example) return [];

  const steps = await db.processStep.findMany({
    where: { product: { planId } },
    select: {
      id: true,
      name: true,
      order: true,
      product: { select: { id: true, name: true } },
    },
  });
  const options = steps.map((step) => ({
    id: step.id,
    name: step.name,
    productId: step.product.id,
    productName: step.product.name,
    order: step.order,
  }));

  for (const anchor of batch.anchors) {
    const match = matchStepCandidates(anchor.raw, options);
    for (const step of match.candidates) {
      await db.stepMatch.upsert({
        where: {
          anchorId_processStepId: { anchorId: anchor.id, processStepId: step.id },
        },
        update: {},
        create: {
          planId,
          anchorId: anchor.id,
          processStepId: step.id,
          status: "PENDING",
          rule: match.rule,
        },
      });
    }
  }

  const anchorIds = batch.anchors.map((anchor) => anchor.id);
  if (!anchorIds.length) return [];
  return db.stepMatch.findMany({
    where: { planId, anchorId: { in: anchorIds } },
    include: stepMatchInclude,
    orderBy: { createdAt: "asc" },
  });
}

export async function listStepMatches(db: ImportDb, actor: ImportActor, planId: string) {
  await requireOwnedPlan(db, actor, planId);
  return db.stepMatch.findMany({
    where: { planId },
    include: stepMatchInclude,
    orderBy: { createdAt: "asc" },
  });
}

/** Explicit human confirmation or rejection. The reviewer comes from the session. */
export async function reviewStepMatch(
  db: ImportDb,
  actor: ImportActor,
  planId: string,
  matchId: string,
  input: unknown,
) {
  await requireOwnedPlan(db, actor, planId);
  const parsed = parseInput(reviewStepMatchSchema, input);
  const match = await db.stepMatch.findFirst({
    where: { id: matchId, planId },
    select: { id: true, anchorId: true, status: true },
  });
  if (!match) throw new ImportError(404, "STEP_MATCH_NOT_FOUND", "未找到该配对候选");
  if (match.status !== "PENDING") {
    throw new ImportError(409, "STEP_MATCH_ALREADY_REVIEWED", "该配对候选已处理，请刷新后查看");
  }
  if (parsed.status === "CONFIRMED") {
    const confirmed = await db.stepMatch.findFirst({
      where: {
        planId,
        anchorId: match.anchorId,
        status: "CONFIRMED",
        id: { not: match.id },
      },
      select: { id: true },
    });
    if (confirmed) {
      throw new ImportError(
        409,
        "ANCHOR_ALREADY_MATCHED",
        "该原文位置已确认其他步骤配对，不能按名称再次连线",
      );
    }
  }

  return db.stepMatch.update({
    where: { id: match.id },
    data: {
      status: parsed.status,
      reason: parsed.reason,
      reviewerId: actor.id,
      reviewerName: actorName(actor),
      reviewedAt: new Date(),
    },
    include: stepMatchInclude,
  });
}
