// Plan freeze / submit-for-review / draft-reset service (V2 ADR-002, §5.1).
//
//   - Draft working copy stays on Plan (Product/ProcessStep/Hazard/... + facilityProfile).
//   - Freezing atomically snapshots the full draft subtree + facilityProfile + FieldFact +
//     R3 PlanEvidence/PlanAssessment + graph edges + screening summary into PlanRevision.snapshot
//     with a canonical-JSON sha256 digest, marks the revision FROZEN, and immediately creates
//     the next DRAFT revision in the same transaction.
//   - resetDraftFromRevision() restores EVERY child table and facilityProfile (incl. haccpPlanDoc)
//     and the FieldFact baseline from that snapshot — never a partial restore.
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { PermissionError, assertCan, assertSoD } from "@/modules/organizations/permissions";
import { ensureDraftRevision } from "@/modules/plans/draftRevision";
import { isFrozenStatus, normalizeRevisionDto } from "@/modules/plans/revisionStatus";
import { modeFor } from "@/domain/screening/planControls";

type DbClient = PrismaClient | Prisma.TransactionClient;

/** Recursively sorts object keys so JSON.stringify is canonical. */
export function canonicalJson(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(norm);
    if (v instanceof Date) return v.toISOString();
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const val = norm((v as Record<string, unknown>)[k]);
      if (val !== undefined) out[k] = val;
    }
    return out;
  };
  return JSON.stringify(norm(value));
}

export function sha256OfCanonical(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

function toPlain(value: unknown): any {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  );
}

function byIdAsc<T>(rows: T[]): T[] {
  return [...rows].sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
}

/**
 * Assembles the unified PlanSnapshot DTO from live draft tables (no persistence).
 * Export and screening services can also consume this DTO directly.
 */
export async function buildSnapshotFromDraft(
  db: DbClient,
  planId: string,
  draftRevisionId?: string | null,
) {
  const plan = await db.plan.findUnique({
    where: { id: planId },
    select: { id: true, name: true, userId: true, organizationId: true, siteId: true, facilityProfile: true },
  });
  if (!plan) throw new PermissionError(404, "PLAN_NOT_FOUND", "未找到计划");

  const [
    products,
    ingredients,
    processSteps,
    hazards,
    haccpTeamMembers,
    vendors,
    sops,
    recallContacts,
    mockRecallRecords,
    stepMatches,
    planEvidences,
    planAssessments,
  ] = await Promise.all([
    db.product.findMany({ where: { planId } }),
    db.ingredient.findMany({ where: { product: { planId } } }),
    db.processStep.findMany({ where: { product: { planId } } }),
    db.hazard.findMany({ where: { processStep: { product: { planId } } } }),
    db.haccpTeamMember.findMany({ where: { planId } }),
    db.vendor.findMany({ where: { planId } }),
    db.sop.findMany({ where: { planId } }),
    db.recallContact.findMany({ where: { planId } }),
    db.mockRecallRecord.findMany({ where: { planId } }),
    db.stepMatch.findMany({ where: { planId } }),
    db.planEvidence.findMany({ where: { planId } }),
    db.planAssessment.findMany({ where: { planId } }),
  ]);

  const evidenceIds = planEvidences.map((e: any) => e.id);
  const evidenceReviews = evidenceIds.length
    ? await db.evidenceReview.findMany({ where: { sourceId: { in: evidenceIds } } })
    : [];

  let fieldFacts: any[] = [];
  let fieldFactDecisions: any[] = [];
  let stepRevisions: any[] = [];
  let flowEdges: any[] = [];

  if (draftRevisionId) {
    const facts = await db.fieldFact.findMany({ where: { revisionId: draftRevisionId } });
    fieldFacts = facts;
    const factIds = facts.map((f: any) => f.id);
    fieldFactDecisions = factIds.length
      ? await db.fieldFactDecision.findMany({ where: { factId: { in: factIds } } })
      : [];
    stepRevisions = await db.stepRevision.findMany({ where: { planRevisionId: draftRevisionId } });
    flowEdges = await db.flowEdge.findMany({ where: { planRevisionId: draftRevisionId } });
  }

  let facilityProfile: unknown = null;
  if (plan.facilityProfile) {
    try {
      facilityProfile = JSON.parse(plan.facilityProfile);
    } catch {
      facilityProfile = null;
    }
  }

  const modes: Record<string, number> = {};
  const sigs: Record<string, number> = {};
  for (const h of hazards as any[]) {
    const m = String(modeFor(h as never) || h.managementMode || "PENDING");
    modes[m] = (modes[m] || 0) + 1;
    const s = String(h.significance || "PENDING");
    sigs[s] = (sigs[s] || 0) + 1;
  }

  const plainFacts = toPlain(byIdAsc(fieldFacts));
  const plainDecisions = toPlain(byIdAsc(fieldFactDecisions));
  const confirmedFieldFacts = (plainFacts as any[])
    .filter((f) => f.status === "CONFIRMED")
    .map((f) => {
      const confirms = (plainDecisions as any[])
        .filter((d) => d.factId === f.id && (d.decision === "CONFIRM" || d.decision === "MODIFY" || d.decision === "RESOLVE_CONFLICT"))
        .sort((a, b) => a.version - b.version);
      const last = confirms[confirms.length - 1];
      return {
        field: f.field,
        scope: f.scope,
        value: f.value,
        updatedById: f.updatedById ?? null,
        lastConfirmedById: last?.reviewerId ?? null,
        lastConfirmedAt: last?.createdAt ?? null,
      };
    });

  return toPlain({
    version: 1 as const,
    planId,
    draftRevisionId: draftRevisionId ?? null,
    facilityProfile,
    facilityProfileRaw: plan.facilityProfile,
    products: byIdAsc(products as any[]),
    ingredients: byIdAsc(ingredients as any[]),
    processSteps: byIdAsc(processSteps as any[]),
    hazards: byIdAsc(hazards as any[]),
    haccpTeamMembers: byIdAsc(haccpTeamMembers as any[]),
    vendors: byIdAsc(vendors as any[]),
    sops: byIdAsc(sops as any[]),
    recallContacts: byIdAsc(recallContacts as any[]),
    mockRecallRecords: byIdAsc(mockRecallRecords as any[]),
    stepMatches: byIdAsc(stepMatches as any[]),
    evidence: {
      planEvidences: byIdAsc(planEvidences as any[]),
      evidenceReviews: byIdAsc(evidenceReviews as any[]),
      planAssessments: byIdAsc(planAssessments as any[]),
    },
    fieldFacts: plainFacts,
    fieldFactDecisions: plainDecisions,
    confirmedFieldFacts,
    graph: {
      stepRevisions: byIdAsc(stepRevisions as any[]),
      flowEdges: byIdAsc(flowEdges as any[]),
    },
    screeningSummary: {
      totalHazards: hazards.length,
      byMode: modes,
      bySignificance: sigs,
    },
  });
}

export type FreezeActor = { id: string; name?: string | null; email?: string };

export async function submitRevisionForReview(
  db: PrismaClient,
  actor: FreezeActor,
  input: { planId: string; revisionId: string },
) {
  const revision = await db.planRevision.findUnique({ where: { id: input.revisionId } });
  if (!revision || revision.planId !== input.planId) {
    throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");
  }
  await assertCan(db, actor.id, { planId: input.planId }, "plan:submit");
  if (revision.status !== "DRAFT") {
    throw new PermissionError(409, "REVISION_NOT_DRAFT", "仅 DRAFT 修订可提交复核");
  }
  const updated = await db.planRevision.update({
    where: { id: revision.id },
    data: { status: "IN_REVIEW", submittedById: actor.id, submittedAt: new Date() },
  });
  return normalizeRevisionDto(updated);
}

export async function freezePlanRevision(
  db: PrismaClient,
  actor: FreezeActor,
  input: {
    planId: string;
    revisionId: string;
    sodOverrideReason?: string | null;
    allowUnconfirmedFacts?: boolean;
  },
) {
  const initial = await db.planRevision.findUnique({ where: { id: input.revisionId } });
  if (!initial || initial.planId !== input.planId) {
    throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");
  }
  const plan = await db.plan.findUnique({
    where: { id: input.planId },
    include: { organization: { select: { id: true, isPersonal: true, sodEnabled: true } } },
  });
  if (!plan) throw new PermissionError(404, "PLAN_NOT_FOUND", "未找到计划");

  const perm = await assertCan(db, actor.id, { planId: input.planId }, "plan:freeze");
  const isOrgAdmin = perm.memberships.some(
    (m: any) => m.role === "ORG_ADMIN" && (m.siteId === null || m.siteId === plan.siteId),
  );

  if (isFrozenStatus(initial.status)) {
    throw new PermissionError(409, "REVISION_ALREADY_FROZEN", "该修订已冻结，不可重复冻结");
  }
  if (initial.status !== "DRAFT" && initial.status !== "IN_REVIEW") {
    throw new PermissionError(409, "REVISION_NOT_FREEZABLE", `状态 ${initial.status} 不可冻结`);
  }

  const unresolvedFacts = await db.fieldFact.count({
    where: { revisionId: initial.id, status: { in: ["PENDING", "CONFLICTED"] } },
  });
  if (unresolvedFacts > 0 && !input.allowUnconfirmedFacts) {
    throw new PermissionError(
      409,
      "FACTS_UNRESOLVED",
      `仍有 ${unresolvedFacts} 条未决或冲突的字段事实未确认，请先核对或显式允许带未决项冻结`,
    );
  }

  const sod = assertSoD({
    action: "freeze",
    actorId: actor.id,
    submittedById: initial.submittedById,
    isPersonal: !!plan.organization?.isPersonal,
    sodEnabled: plan.organization?.sodEnabled ?? true,
    isOrgAdmin,
    overrideReason: input.sodOverrideReason,
  });

  return db.$transaction(
    async (tx) => {
      // Serialize concurrent freeze attempts on the same revision row.
      await tx.$queryRawUnsafe(`SELECT id FROM "PlanRevision" WHERE id = $1 FOR UPDATE`, initial.id);
      const locked = await tx.planRevision.findUniqueOrThrow({ where: { id: initial.id } });
      if (isFrozenStatus(locked.status)) {
        throw new PermissionError(409, "REVISION_ALREADY_FROZEN", "该修订已冻结，不可重复冻结");
      }

      const built = await buildSnapshotFromDraft(tx, input.planId, locked.id);
      const snapshot = {
        ...built,
        draftRevisionId: locked.id,
        sodAudit: {
          selfApproved: sod.selfApproved,
          overrideApplied: sod.overrideApplied,
          overrideReason: sod.overrideApplied ? (input.sodOverrideReason?.trim() ?? null) : null,
          submittedById: locked.submittedById,
          frozenById: actor.id,
        },
      };
      const snapshotSha256 = sha256OfCanonical(snapshot);
      const now = new Date();

      const frozen = await tx.planRevision.update({
        where: { id: locked.id },
        data: {
          status: "FROZEN",
          snapshot,
          snapshotSha256,
          frozenById: actor.id,
          frozenAt: now,
          approvedAt: now,
          selfApproved: sod.selfApproved,
        },
      });

      const maxAgg = await tx.planRevision.aggregate({ where: { planId: input.planId }, _max: { revision: true } });
      const nextNum = (maxAgg._max.revision ?? locked.revision) + 1;
      const nextDraft = await tx.planRevision.create({
        data: {
          planId: input.planId,
          revision: nextNum,
          parentId: locked.id,
          status: "DRAFT",
          purpose: "CHANGE",
          createdById: actor.id,
          note: "冻结后自动生成的下一版草稿",
        },
      });

      // Carry non-rejected FieldFact rows into the new working draft so it starts from
      // the confirmed baseline instead of an empty fact set. Each cloned fact gets an
      // explicit baseline decision row (version=1) for traceability.
      const carryFacts = (built.fieldFacts as any[]).filter((f) => f.status !== "REJECTED");
      const carryDecisions = built.fieldFactDecisions as any[];
      if (carryFacts.length > 0) {
        const factRows: any[] = [];
        const decisionRows: any[] = [];
        for (const f of carryFacts) {
          const newId = randomUUID();
          const prev = carryDecisions
            .filter((d) => d.factId === f.id)
            .sort((a, b) => a.version - b.version);
          const last = prev[prev.length - 1];
          factRows.push({
            id: newId,
            revisionId: nextDraft.id,
            field: f.field,
            scope: f.scope,
            value: f.value,
            status: f.status,
            context: f.context,
            sourceAnchorIds: f.sourceAnchorIds,
            updatedById: actor.id,
          });
          decisionRows.push({
            id: randomUUID(),
            factId: newId,
            version: 1,
            decision: f.status === "CONFIRMED" ? "CONFIRM" : "PROPOSE",
            value: f.value,
            reason: "冻结后继承至新草稿修订基线",
            raw: last?.raw ?? null,
            anchorId: last?.anchorId ?? null,
            reviewerId: last?.reviewerId ?? actor.id,
            reviewerName: last?.reviewerName ?? actor.name ?? actor.email ?? "系统继承",
          });
        }
        await tx.fieldFact.createMany({ data: factRows });
        await tx.fieldFactDecision.createMany({ data: decisionRows });
      }

      return {
        frozenRevision: normalizeRevisionDto(frozen),
        nextDraftRevision: nextDraft,
        snapshotSha256,
        selfApproved: sod.selfApproved,
      };
    },
    { timeout: 60000 },
  );
}

/**
 * Restores the current DRAFT working copy from a frozen revision's snapshot:
 * all wizard child tables (incl. team, vendor, SOP, recall contacts, mock recalls),
 * facilityProfile (byte-exact), R3 evidence/assessment snapshot and FieldFact baseline.
 */
export async function resetDraftFromRevision(
  db: PrismaClient,
  actor: FreezeActor,
  input: { planId: string; sourceRevisionId: string },
) {
  const source = await db.planRevision.findUnique({ where: { id: input.sourceRevisionId } });
  if (!source || source.planId !== input.planId) {
    throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到目标修订");
  }
  if (!source.snapshot || !isFrozenStatus(source.status)) {
    throw new PermissionError(409, "SNAPSHOT_MISSING", "目标修订尚未冻结或没有快照，无法恢复");
  }

  await assertCan(db, actor.id, { planId: input.planId }, "plan:write");

  return db.$transaction(
    async (tx) => {
      const targetDraft = await ensureDraftRevision(tx, input.planId, actor.id);
      await tx.$queryRawUnsafe(`SELECT id FROM "PlanRevision" WHERE id = $1 FOR UPDATE`, targetDraft.id);
      const snap = source.snapshot as any;
      const createMany = async (model: { createMany: (args: { data: any[] }) => Promise<unknown> }, rows: any[]) => {
        if (rows.length) await model.createMany({ data: rows });
      };

      // 1. Remove current draft child rows (never touch other PlanRevisions' history rows).
      await tx.stepMatch.deleteMany({ where: { planId: input.planId } });
      await tx.ingredient.deleteMany({ where: { product: { planId: input.planId } } });
      await tx.hazard.deleteMany({ where: { processStep: { product: { planId: input.planId } } } });
      await tx.processStep.deleteMany({ where: { product: { planId: input.planId } } });
      await tx.product.deleteMany({ where: { planId: input.planId } });
      await tx.vendor.deleteMany({ where: { planId: input.planId } });
      await tx.sop.deleteMany({ where: { planId: input.planId } });
      await tx.recallContact.deleteMany({ where: { planId: input.planId } });
      await tx.mockRecallRecord.deleteMany({ where: { planId: input.planId } });
      await tx.haccpTeamMember.deleteMany({ where: { planId: input.planId } });
      await tx.planEvidence.deleteMany({ where: { planId: input.planId } });
      await tx.planAssessment.deleteMany({ where: { planId: input.planId } });

      await tx.flowEdge.deleteMany({ where: { planRevisionId: targetDraft.id } });
      await tx.stepRevision.deleteMany({ where: { planRevisionId: targetDraft.id } });
      await tx.fieldFact.deleteMany({ where: { revisionId: targetDraft.id } });

      // 2. Recreate flat child rows preserving original ids (deleted in step 1 so PKs are free).
      const products = snap.products || [];
      const productIds = new Set(products.map((p: any) => p.id));
      const steps = (snap.processSteps || []).filter((s: any) => productIds.has(s.productId));
      const stepIds = new Set(steps.map((s: any) => s.id));

      // Vendor must be recreated before Ingredient (Ingredient.supplierVendorId -> Vendor FK).
      await createMany(tx.vendor, snap.vendors || []);
      await createMany(tx.product, products);
      await createMany(tx.ingredient, (snap.ingredients || []).filter((r: any) => productIds.has(r.productId)));
      await createMany(tx.processStep, steps);
      await createMany(tx.hazard, (snap.hazards || []).filter((r: any) => stepIds.has(r.processStepId)));
      await createMany(tx.sop, snap.sops || []);
      await createMany(tx.recallContact, snap.recallContacts || []);
      await createMany(tx.mockRecallRecord, snap.mockRecallRecords || []);
      await createMany(tx.haccpTeamMember, snap.haccpTeamMembers || []);

      // StepMatch anchors may have been cleaned independently; only restore matches whose anchor still exists.
      const matches = snap.stepMatches || [];
      if (matches.length) {
        const anchorIds: string[] = Array.from(new Set<string>(matches.map((m: any) => String(m.anchorId))));
        const liveAnchors = await tx.sourceAnchor.findMany({ where: { id: { in: anchorIds } }, select: { id: true } });
        const liveSet = new Set(liveAnchors.map((a) => a.id));
        await createMany(
          tx.stepMatch,
          matches.filter((m: any) => liveSet.has(m.anchorId) && stepIds.has(m.processStepId)),
        );
      }

      const evs = snap.evidence?.planEvidences || [];
      const evIds = new Set(evs.map((e: any) => e.id));
      await createMany(tx.planEvidence, evs);
      await createMany(tx.evidenceReview, (snap.evidence?.evidenceReviews || []).filter((r: any) => evIds.has(r.sourceId)));
      await createMany(tx.planAssessment, snap.evidence?.planAssessments || []);

      // 3. Graph rows for current draft revision with remapped StepRevision ids.
      const oldStepRevs = snap.graph?.stepRevisions || [];
      const stepRevMap = new Map<string, string>();
      const newStepRevs = oldStepRevs.map((sr: any) => {
        const nid = randomUUID();
        stepRevMap.set(sr.id, nid);
        const { id: _drop, ...rest } = sr;
        return { ...rest, id: nid, planRevisionId: targetDraft.id };
      });
      await createMany(tx.stepRevision, newStepRevs);
      const newFlowEdges = (snap.graph?.flowEdges || [])
        .filter((fe: any) => stepRevMap.has(fe.fromStepId) && stepRevMap.has(fe.toStepId))
        .map((fe: any) => ({
          ...fe,
          id: randomUUID(),
          planRevisionId: targetDraft.id,
          fromStepId: stepRevMap.get(fe.fromStepId)!,
          toStepId: stepRevMap.get(fe.toStepId)!,
        }));
      await createMany(tx.flowEdge, newFlowEdges);

      // 4. FieldFact baseline into current draft revision (fresh fact ids so frozen revision rows stay untouched).
      const snapFacts = snap.fieldFacts || [];
      const factMap = new Map<string, string>();
      const newFacts = snapFacts.map((f: any) => {
        const nid = randomUUID();
        factMap.set(f.id, nid);
        return {
          id: nid,
          revisionId: targetDraft.id,
          field: f.field,
          scope: f.scope,
          value: f.value,
          status: f.status,
          context: f.context,
          sourceAnchorIds: f.sourceAnchorIds,
          updatedById: f.updatedById,
        };
      });
      await createMany(tx.fieldFact, newFacts);
      const newDecisions = (snap.fieldFactDecisions || [])
        .filter((d: any) => factMap.has(d.factId))
        .map((d: any) => ({
          id: randomUUID(),
          factId: factMap.get(d.factId)!,
          version: d.version,
          decision: d.decision,
          value: d.value,
          reason: d.reason,
          raw: d.raw,
          anchorId: d.anchorId,
          reviewerId: d.reviewerId,
          reviewerName: d.reviewerName,
        }));
      await createMany(tx.fieldFactDecision, newDecisions);

      // 5. facilityProfile exact string restoration (contains haccpPlanDoc).
      await tx.plan.update({
        where: { id: input.planId },
        data: {
          facilityProfile:
            typeof snap.facilityProfileRaw === "string"
              ? snap.facilityProfileRaw
              : snap.facilityProfile
                ? JSON.stringify(snap.facilityProfile)
                : null,
        },
      });

      const rebuilt = await buildSnapshotFromDraft(tx, input.planId, targetDraft.id);
      return {
        targetDraftRevisionId: targetDraft.id,
        sourceRevisionId: source.id,
        restored: rebuilt,
      };
    },
    { timeout: 60000 },
  );
}
