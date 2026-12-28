// Unified FieldFact propose / confirm service (V2 ADR-003, ADR-004, §5.1).
//   - FieldFact holds the current value/status for (revisionId, field, scope).
//   - FieldFactDecision is append-only with monotonic per-fact `version` computed
//     under a PostgreSQL row lock (SELECT ... FOR UPDATE).
//   - Never overwrites an already-CONFIRMED fact value on a collision proposal:
//     differing proposals flip status to CONFLICTED and append a PROPOSE decision.
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { PermissionError, assertCan, assertSoD } from "@/modules/organizations/permissions";
import { isEditableDraftStatus } from "@/modules/plans/revisionStatus";

const displayName = (actor: { name?: string | null; email?: string; id: string }) =>
  actor.name?.trim() || actor.email || actor.id;

const VALID_DECISIONS = new Set(["CONFIRM", "MODIFY", "REJECT", "RESOLVE_CONFLICT"] as const);
type FactDecisionKind = "CONFIRM" | "MODIFY" | "REJECT" | "RESOLVE_CONFLICT";

export async function listFieldFacts(
  db: PrismaClient,
  userId: string,
  input: { planId: string; revisionId: string; status?: string; field?: string },
) {
  await assertCan(db, userId, { planId: input.planId }, "plan:read");
  const revision = await db.planRevision.findFirst({
    where: { id: input.revisionId, planId: input.planId },
    select: { id: true },
  });
  if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");
  return db.fieldFact.findMany({
    where: {
      revisionId: input.revisionId,
      ...(input.status ? { status: input.status as any } : {}),
      ...(input.field ? { field: input.field } : {}),
    },
    orderBy: [{ field: "asc" }, { scope: "asc" }],
    include: { decisions: { orderBy: { version: "asc" } } },
  });
}

export async function proposeFieldFact(
  db: PrismaClient,
  actor: { id: string; name?: string | null; email?: string },
  input: {
    planId: string;
    revisionId: string;
    field: string;
    scope?: string;
    value: string;
    sourceAnchorIds?: string[];
    anchorId?: string | null;
    raw?: string | null;
    reason?: string;
  },
) {
  await assertCan(db, actor.id, { planId: input.planId }, "fact:propose");
  const field = input.field?.trim();
  const scope = (input.scope?.trim() || "global").trim();
  if (!field || field.length > 120) throw new PermissionError(422, "INVALID_FIELD", "字段名无效");
  if (typeof input.value !== "string" || input.value.length > 8000) {
    throw new PermissionError(422, "INVALID_VALUE", "字段值无效");
  }

  const revision = await db.planRevision.findFirst({
    where: { id: input.revisionId, planId: input.planId },
  });
  if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");
  if (!isEditableDraftStatus(revision.status)) {
    throw new PermissionError(409, "REVISION_NOT_DRAFT", "仅 DRAFT 修订可提议字段事实");
  }

  const anchorId = input.anchorId ?? input.sourceAnchorIds?.[0] ?? null;
  let rawSnapshot = input.raw ?? null;
  if (rawSnapshot === null && anchorId) {
    const anchor = await db.sourceAnchor.findUnique({ where: { id: anchorId }, select: { raw: true } });
    rawSnapshot = anchor?.raw ?? null;
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.fieldFact.findUnique({
      where: { revisionId_field_scope: { revisionId: revision.id, field, scope } },
    });
    if (existing) {
      await tx.$queryRawUnsafe(`SELECT id FROM "FieldFact" WHERE id = $1 FOR UPDATE`, existing.id);
      const locked = await tx.fieldFact.findUniqueOrThrow({ where: { id: existing.id } });
      const maxAgg = await tx.fieldFactDecision.aggregate({ where: { factId: locked.id }, _max: { version: true } });
      const nextVersion = (maxAgg._max.version ?? 0) + 1;
      const mergedAnchors = [...new Set([...locked.sourceAnchorIds, ...(input.sourceAnchorIds || [])])];
      const collision = locked.status === "CONFIRMED" && locked.value !== input.value;
      const nextStatus = collision
        ? "CONFLICTED"
        : locked.status === "CONFIRMED"
          ? "CONFIRMED"
          : "PENDING";
      const updated = await tx.fieldFact.update({
        where: { id: locked.id },
        data: {
          value: collision ? locked.value : input.value,
          status: nextStatus,
          sourceAnchorIds: mergedAnchors,
          updatedById: actor.id,
        },
      });
      const decision = await tx.fieldFactDecision.create({
        data: {
          factId: locked.id,
          version: nextVersion,
          decision: "PROPOSE",
          value: input.value,
          reason: input.reason?.trim() || (collision ? "撞键候选提议（保留已确认值，待人工裁决）" : "导入字段候选提议"),
          raw: rawSnapshot,
          anchorId,
          reviewerId: actor.id,
          reviewerName: displayName(actor),
        },
      });
      return { fact: updated, decision, reused: false, collision };
    }

    try {
      const created = await tx.fieldFact.create({
        data: {
          id: randomUUID(),
          revisionId: revision.id,
          field,
          scope,
          value: input.value,
          status: "PENDING",
          sourceAnchorIds: [...new Set(input.sourceAnchorIds || (anchorId ? [anchorId] : []))],
          updatedById: actor.id,
        },
      });
      const decision = await tx.fieldFactDecision.create({
        data: {
          factId: created.id,
          version: 1,
          decision: "PROPOSE",
          value: input.value,
          reason: input.reason?.trim() || "导入字段候选提议",
          raw: rawSnapshot,
          anchorId,
          reviewerId: actor.id,
          reviewerName: displayName(actor),
        },
      });
      return { fact: created, decision, reused: false, collision: false };
    } catch (err: any) {
      if (err?.code === "P2002") {
        throw new PermissionError(409, "FIELD_FACT_CONCURRENT_RETRY", "并发提议同一字段，请重试");
      }
      throw err;
    }
  });
}

export async function decideFieldFact(
  db: PrismaClient,
  actor: { id: string; name?: string | null; email?: string },
  input: {
    planId: string;
    revisionId: string;
    factId: string;
    decision: FactDecisionKind;
    value?: string;
    reason: string;
    raw?: string | null;
    anchorId?: string | null;
  },
) {
  const perm = await assertCan(db, actor.id, { planId: input.planId }, "fact:confirm");
  if (!VALID_DECISIONS.has(input.decision)) {
    throw new PermissionError(422, "INVALID_DECISION", "不支持的核对决定");
  }
  if (!input.reason?.trim()) throw new PermissionError(422, "REASON_REQUIRED", "请填写核对理由");

  const fact = await db.fieldFact.findFirst({
    where: { id: input.factId, revisionId: input.revisionId },
  });
  if (!fact) throw new PermissionError(404, "FIELD_FACT_NOT_FOUND", "未找到该字段事实");
  const revision = await db.planRevision.findFirst({
    where: { id: input.revisionId, planId: input.planId },
  });
  if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");
  if (!isEditableDraftStatus(revision.status)) {
    throw new PermissionError(409, "REVISION_NOT_DRAFT", "仅 DRAFT 修订可修改字段事实结论");
  }

  const plan = await db.plan.findUnique({
    where: { id: input.planId },
    include: { organization: { select: { isPersonal: true, sodEnabled: true } } },
  });
  const lastProposal = await db.fieldFactDecision.findFirst({
    where: { factId: fact.id, decision: "PROPOSE" },
    orderBy: { version: "desc" },
    select: { reviewerId: true },
  });
  const isOrgAdmin = perm.memberships.some((m: any) => m.role === "ORG_ADMIN");
  assertSoD({
    action: "fact:confirm",
    actorId: actor.id,
    submittedById: lastProposal?.reviewerId ?? null,
    isPersonal: !!plan?.organization?.isPersonal,
    sodEnabled: plan?.organization?.sodEnabled ?? true,
    isOrgAdmin,
    overrideReason: input.reason,
  });

  const nextStatus =
    input.decision === "REJECT"
      ? "REJECTED"
      : input.decision === "CONFIRM" || input.decision === "MODIFY" || input.decision === "RESOLVE_CONFLICT"
        ? "CONFIRMED"
        : "PENDING";

  return db.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM "FieldFact" WHERE id = $1 FOR UPDATE`, fact.id);
    const locked = await tx.fieldFact.findUniqueOrThrow({ where: { id: fact.id } });
    const maxAgg = await tx.fieldFactDecision.aggregate({ where: { factId: locked.id }, _max: { version: true } });
    const nextVersion = (maxAgg._max.version ?? 0) + 1;
    const nextValue = input.value !== undefined ? input.value : locked.value;

    const updated = await tx.fieldFact.update({
      where: { id: locked.id },
      data: { status: nextStatus, value: nextValue, updatedById: actor.id },
    });
    const decision = await tx.fieldFactDecision.create({
      data: {
        factId: locked.id,
        version: nextVersion,
        decision: input.decision,
        value: input.decision === "REJECT" ? (input.value ?? locked.value) : nextValue,
        reason: input.reason.trim(),
        raw: input.raw ?? null,
        anchorId: input.anchorId ?? null,
        reviewerId: actor.id,
        reviewerName: displayName(actor),
      },
    });
    return { fact: updated, decision };
  });
}
