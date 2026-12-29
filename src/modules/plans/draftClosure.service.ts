// V3.0 Stage 3: draft-closure overview & explicit materialization service.
//
// Boundaries:
//   - GET overview never creates revisions and never writes Hazard / FieldFact rows.
//   - Materialization is an explicit user action (POST materialize); it never runs
//     inside decideSuggestion or generateRevisionSuggestions (Stage 1/2 contract kept).
//   - Materialization requires plan:write and a DRAFT revision (row lock + re-check,
//     serialized against concurrent decisions and freeze). Non-DRAFT -> 409.
//   - Suggestion rows are immutable and never modified by materialization.
//   - No enterprise internal reviewer/approver fields are produced or accepted here.

import { Prisma, type PrismaClient } from '@prisma/client';
import { PermissionError, assertCan } from '@/modules/organizations/permissions';
import { isKnowledgeStale, type AnalysisSuggestion } from '@/domain/plan/suggestionContracts';
import { summarizeDraftSuggestionValue } from '@/domain/plan/suggestionView';
import {
  planDraftMaterialization,
  type DraftMaterializationPlan,
  type MaterializationFact,
  type MaterializationHazard,
  type MaterializationStep,
  type MaterializationSuggestion,
} from '@/domain/plan/draftMaterialization';
import { evaluateDraftConsistency } from '@/domain/plan/draftClosure';
import { isFrozenStatus } from './revisionStatus';
import { ensureDraftRevision } from './draftRevision';
import { planEntryMode } from './suggestionGeneration.service';
import {
  V3_SUGGESTION_FACT_FIELD,
  listRevisionSuggestions,
} from './suggestions.service';
import { CURRENT_KNOWLEDGE_VERSION, CURRENT_RULE_VERSION } from './engines/releaseInfo';

type DbClient = PrismaClient | Prisma.TransactionClient;

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    return asObj(JSON.parse(raw));
  } catch {
    return null;
  }
}

function toIso(v: unknown): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function toMaterializationFact(row: any): MaterializationFact {
  const ctx = asObj(row.context) ?? {};
  const activeDecisionId =
    row.status === 'CONFIRMED'
      ? (typeof ctx.decisionId === 'string' ? ctx.decisionId : null)
      : (typeof ctx.supersededByDecisionId === 'string' ? ctx.supersededByDecisionId : null);
  return {
    suggestionId: String(row.scope),
    status: String(row.status),
    value: parseJsonObject(String(row.value)),
    context: ctx,
    activeDecisionId,
  };
}

function toMaterializationHazard(row: any): MaterializationHazard {
  return {
    id: row.id,
    processStepId: row.processStepId,
    type: row.type,
    description: row.description,
    isLikelyToOccur: Boolean(row.isLikelyToOccur),
    severity: row.severity,
    likelihood: row.likelihood,
    significance: row.significance,
    justification: row.justification ?? null,
    requiresPreventiveControl: Boolean(row.requiresPreventiveControl),
    controlMethod: row.controlMethod ?? null,
    managementMode: row.managementMode,
    actionCriterion: row.actionCriterion ?? null,
    otherCriterion: row.otherCriterion ?? null,
    criticalLimit: row.criticalLimit ?? null,
    ccpQ1CanBeControlledByPrp: row.ccpQ1CanBeControlledByPrp ?? null,
    ccpQ2HasSpecificControlMeasures: row.ccpQ2HasSpecificControlMeasures ?? null,
    ccpQ3WillLaterStepPreventOrEliminate: row.ccpQ3WillLaterStepPreventOrEliminate ?? null,
    ccpQ4CanStepPreventOrEliminate: row.ccpQ4CanStepPreventOrEliminate ?? null,
    monitoringTasks: row.monitoringTasks ?? null,
    originFacts: row.originFacts ?? null,
  };
}

async function loadPlanStructure(db: DbClient, planId: string) {
  const [products, processSteps, hazardRows] = await Promise.all([
    db.product.findMany({ where: { planId }, select: { id: true, name: true } }),
    db.processStep.findMany({ where: { product: { planId } }, orderBy: [{ order: 'asc' }, { id: 'asc' }] }),
    db.hazard.findMany({ where: { processStep: { product: { planId } } }, orderBy: { id: 'asc' } }),
  ]);
  const productNames = new Map(products.map((p) => [p.id, p.name]));
  const steps: MaterializationStep[] = processSteps.map((s) => ({
    id: s.id,
    productId: s.productId,
    productName: productNames.get(s.productId) ?? s.productId,
    name: s.name,
    order: s.order,
  }));
  const stepProduct = new Map(steps.map((s) => [s.id, s.productId]));
  const hazards = hazardRows
    .filter((h) => stepProduct.has(h.processStepId))
    .map(toMaterializationHazard);
  return { products, steps, hazards };
}

function collectReferencedSuggestionIds(facts: MaterializationFact[], hazards: MaterializationHazard[]): string[] {
  const ids = new Set<string>();
  for (const f of facts) ids.add(f.suggestionId);
  for (const h of hazards) {
    const origin = asObj(h.originFacts);
    const v3 = origin ? asObj(origin.v3) : null;
    if (!v3) continue;
    const hs = asObj(v3.hazardSources);
    const cs = asObj(v3.controlSources);
    if (hs) Object.keys(hs).forEach((k) => ids.add(k));
    if (cs) Object.keys(cs).forEach((k) => ids.add(k));
  }
  return [...ids];
}

async function loadMaterializationSuggestions(
  db: DbClient,
  planId: string,
  ids: string[],
): Promise<MaterializationSuggestion[]> {
  if (!ids.length) return [];
  const rows = await db.analysisSuggestion.findMany({
    where: { planId, id: { in: ids } },
  });
  return rows.map((r) => ({
    suggestionId: r.id,
    revisionId: r.revisionId,
    suggestionType: r.suggestionType,
    result: asObj(r.result) ?? {},
    inputFacts: asObj(r.inputFacts) ?? {},
    basisTitles: Array.isArray(r.basis)
      ? r.basis.map((b) => str(asObj(b)?.title)).filter(Boolean).slice(0, 12)
      : [],
    knowledgeVersion: r.knowledgeVersion,
    generatedAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));
}

function computeStaleFactIds(facts: MaterializationFact[], currentKnowledgeVersion: string): string[] {
  return facts
    .filter((f) => f.status === 'CONFIRMED')
    .filter((f) => {
      const kv = str(f.context.knowledgeVersion);
      return kv ? isKnowledgeStale({ knowledgeVersion: kv } as Pick<AnalysisSuggestion, 'knowledgeVersion'>, currentKnowledgeVersion) : false;
    })
    .map((f) => f.suggestionId);
}

function emptyPlan(): DraftMaterializationPlan {
  return {
    creates: [],
    updates: [],
    deletes: [],
    itemReports: [],
    summary: {
      createdCount: 0, updatedCount: 0, deletedCount: 0, linkedExistingCount: 0,
      unchangedCount: 0, skippedCount: 0, withdrawnCount: 0, pendingWriteCount: 0,
    },
  };
}

function toRevisionSummary(r: { id: string; revision: number; status: string; parentId: string | null } | null) {
  if (!r) return null;
  const isDraft = r.status === 'DRAFT';
  return {
    id: r.id,
    revisionNumber: r.revision,
    parentId: r.parentId,
    status: r.status,
    isDraft,
    readOnlyReason: isDraft ? null : '该修订不是可编辑草稿（DRAFT），其建议、决策与快照仅供查看；不能生成、记录新决策或物化到当前草稿。',
  };
}

export async function getDraftClosureOverview(
  db: PrismaClient,
  userId: string,
  input: { planId: string; revisionId?: string | null },
) {
  await assertCan(db, userId, { planId: input.planId }, 'plan:read');
  const plan = await db.plan.findUnique({
    where: { id: input.planId },
    select: { id: true, name: true, taskMode: true },
  });
  if (!plan) throw new PermissionError(404, 'PLAN_NOT_FOUND', '未找到计划');

  const revisionListRows = await db.planRevision.findMany({
    where: { planId: plan.id },
    orderBy: [{ revision: 'desc' }],
    take: 50,
    select: { id: true, revision: true, status: true, parentId: true, frozenAt: true, snapshotSha256: true },
  });
  const revisions = revisionListRows.map((r) => ({
    id: r.id,
    revisionNumber: r.revision,
    status: r.status,
    isDraft: r.status === 'DRAFT',
    isFrozen: isFrozenStatus(r.status),
    parentId: r.parentId,
    frozenAt: toIso(r.frozenAt),
    snapshotSha256: r.snapshotSha256 ?? null,
  }));

  const revisionRow = input.revisionId
    ? await db.planRevision.findFirst({
        where: { id: input.revisionId, planId: plan.id },
        select: { id: true, revision: true, status: true, parentId: true, snapshot: true, snapshotSha256: true, frozenAt: true },
      })
    : await db.planRevision.findFirst({
        where: { planId: plan.id, status: 'DRAFT' },
        orderBy: [{ revision: 'desc' }, { createdAt: 'desc' }],
        select: { id: true, revision: true, status: true, parentId: true, snapshot: true, snapshotSha256: true, frozenAt: true },
      });

  if (input.revisionId && !revisionRow) {
    throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
  }

  if (!revisionRow) {
    const consistency = evaluateDraftConsistency({
      isDraft: false, suggestions: [], facts: [], staleFactIds: [],
      materializationPlan: emptyPlan(), hazards: [], currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
    });
    return {
      planId: plan.id,
      planName: plan.name,
      entryMode: planEntryMode(plan.taskMode),
      viewMode: 'NO_DRAFT' as const,
      currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
      currentRuleVersion: CURRENT_RULE_VERSION,
      revision: null,
      revisions,
      suggestions: [],
      draftFacts: [],
      consistency: { ...consistency, syncState: 'NO_DRAFT' as const },
      materializationPreview: null,
      snapshotSummary: null,
      hazardSummary: null,
      boundaries: boundaryNotes(),
    };
  }

  const isDraft = revisionRow.status === 'DRAFT';
  const suggestions = await listRevisionSuggestions(db, userId, { planId: plan.id, revisionId: revisionRow.id });
  const factRows = await db.fieldFact.findMany({
    where: { revisionId: revisionRow.id, field: V3_SUGGESTION_FACT_FIELD },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
  });
  const facts = factRows.map(toMaterializationFact);
  const draftFacts = factRows.map((r) => {
    const value = parseJsonObject(String(r.value));
    const ctx = asObj(r.context) ?? {};
    return {
      suggestionId: r.scope,
      status: r.status,
      value,
      summary: summarizeDraftSuggestionValue(value),
      source: str(ctx.source) || null,
      decisionId: str(ctx.decisionId) || null,
      isKnowledgeStale: isDraft && Boolean(str(ctx.knowledgeVersion)) && isKnowledgeStale({ knowledgeVersion: str(ctx.knowledgeVersion) } as Pick<AnalysisSuggestion, 'knowledgeVersion'>, CURRENT_KNOWLEDGE_VERSION),
      updatedAt: toIso(r.updatedAt) ?? '',
    };
  });

  const { products, steps, hazards } = await loadPlanStructure(db, plan.id);
  const referencedIds = collectReferencedSuggestionIds(facts, hazards);
  const materializationSuggestions = await loadMaterializationSuggestions(db, plan.id, referencedIds);

  const preview = isDraft
    ? planDraftMaterialization({
        facts,
        suggestions: materializationSuggestions,
        steps,
        existingHazards: hazards,
        currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
      })
    : emptyPlan();
  const staleFactIds = isDraft ? computeStaleFactIds(facts, CURRENT_KNOWLEDGE_VERSION) : [];

  const consistency = evaluateDraftConsistency({
    isDraft,
    suggestions,
    facts: isDraft ? facts : [],
    staleFactIds,
    materializationPlan: preview,
    hazards: isDraft ? hazards : [],
    currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
  });

  const v3Hazards = hazards.filter((h) => asObj(asObj(h.originFacts)?.v3));

  let snapshotSummary: Record<string, unknown> | null = null;
  const snap = asObj(revisionRow.snapshot);
  if (!isDraft && snap) {
    const snapHazards = Array.isArray(snap.hazards) ? snap.hazards : [];
    const snapFacts = Array.isArray(snap.fieldFacts) ? snap.fieldFacts.filter((f) => asObj(f)?.field === V3_SUGGESTION_FACT_FIELD) : [];
    const confirmedSnapFacts = snapFacts.filter((f) => asObj(f)?.status === 'CONFIRMED');
    snapshotSummary = {
      snapshotSha256: revisionRow.snapshotSha256 ?? null,
      frozenAt: toIso(revisionRow.frozenAt),
      productCount: Array.isArray(snap.products) ? snap.products.length : 0,
      processStepCount: Array.isArray(snap.processSteps) ? snap.processSteps.length : 0,
      hazardCount: snapHazards.length,
      confirmedSuggestionFactCount: confirmedSnapFacts.length,
      adoptedItemsPreview: confirmedSnapFacts.slice(0, 30).map((f) => {
        const row = asObj(f) ?? {};
        const value = parseJsonObject(str(row.value));
        return {
          suggestionId: str(row.scope),
          summary: summarizeDraftSuggestionValue(value),
          source: str(asObj(row.context)?.source) || null,
        };
      }),
      note: '以上为冻结时写入快照的技术检查点内容（只读），不会随当前草稿后续修改而变化；恢复操作需从冻结修订显式发起。',
    };
  }

  return {
    planId: plan.id,
    planName: plan.name,
    entryMode: planEntryMode(plan.taskMode),
    viewMode: isDraft ? ('DRAFT' as const) : ('READONLY_REVISION' as const),
    currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
    currentRuleVersion: CURRENT_RULE_VERSION,
    revision: toRevisionSummary(revisionRow),
    revisions,
    suggestions,
    draftFacts,
    consistency,
    materializationPreview: isDraft
      ? {
          summary: preview.summary,
          items: preview.itemReports
            .filter((r) => r.outcome !== 'UNCHANGED' && r.outcome !== 'TRACKED_AS_FACT')
            .slice(0, 200),
          factOutcomes: preview.itemReports
            .map((r) => ({ suggestionId: r.suggestionId, outcome: r.outcome, targetStepId: r.targetStepId ?? null }))
            .slice(0, 1000),
        }
      : null,
    snapshotSummary,
    hazardSummary: {
      productCount: products.length,
      processStepCount: steps.length,
      totalHazards: hazards.length,
      v3MaterializedHazardCount: v3Hazards.length,
      pendingSlHazardCount: hazards.filter((h) => h.severity === 'PENDING' || h.likelihood === 'PENDING').length,
      significantCount: hazards.filter((h) => h.significance === 'YES').length,
    },
    boundaries: boundaryNotes(),
  };
}

function boundaryNotes() {
  return [
    '建议本身不可变；企业决策只追加。采纳写入修订级建议采纳项（FieldFact），不会自动改动计划危害表。',
    '只有点击“同步已采纳建议到危害/控制草稿”后，已采纳项才物化到产品级危害草稿，供 CCP 判定页、预防控制页与 Word 导出读取。',
    '物化不代填 CCP/OPRP 分类、四问作答或关键限值/行动准则；指南参考候选 S/L 保持待评价。',
    '同步物化只改动 V3 管理的物化行并保护人工修改；不删除已有用户手填危害。冻结快照是技术版本检查点，不代表企业内部审批或措施已验证。',
  ];
}

export async function materializeDraftSuggestions(
  db: PrismaClient,
  actor: { id: string; name?: string | null; email?: string | null },
  input: { planId: string; revisionId?: string | null },
) {
  if (!actor?.id) throw new PermissionError(401, 'UNAUTHORIZED', '未授权');
  await assertCan(db, actor.id, { planId: input.planId }, 'plan:write');

  const plan = await db.plan.findUnique({ where: { id: input.planId }, select: { id: true } });
  if (!plan) throw new PermissionError(404, 'PLAN_NOT_FOUND', '未找到计划');

  let targetId = input.revisionId ?? null;
  if (targetId) {
    const r = await db.planRevision.findFirst({
      where: { id: targetId, planId: plan.id },
      select: { id: true },
    });
    if (!r) throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
  } else {
    const currentDraft = await db.planRevision.findFirst({
      where: { planId: plan.id, status: 'DRAFT' },
      orderBy: [{ revision: 'desc' }, { createdAt: 'desc' }],
      select: { id: true },
    });
    if (currentDraft) {
      targetId = currentDraft.id;
    } else {
      targetId = (await ensureDraftRevision(db, plan.id, actor.id)).id;
    }
  }

  const result = await db.$transaction(
    async (tx) => {
      // Lock revision row first — consistent with decideSuggestion and freeze lock order.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "PlanRevision" WHERE id = ${targetId} FOR UPDATE`);
      const locked = await tx.planRevision.findFirst({
        where: { id: targetId, planId: plan.id },
        select: { id: true, status: true, revision: true },
      });
      if (!locked) throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
      if (locked.status !== 'DRAFT') {
        throw new PermissionError(409, 'REVISION_NOT_DRAFT', '目标修订不是可编辑草稿（DRAFT），不能同步物化建议到草稿');
      }

      const factRows = await tx.fieldFact.findMany({
        where: { revisionId: locked.id, field: V3_SUGGESTION_FACT_FIELD },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      });
      const facts = factRows.map(toMaterializationFact);
      const { steps, hazards } = await loadPlanStructure(tx, plan.id);
      const referencedIds = collectReferencedSuggestionIds(facts, hazards);
      const materializationSuggestions = await loadMaterializationSuggestions(tx, plan.id, referencedIds);

      const planResult = planDraftMaterialization({
        facts,
        suggestions: materializationSuggestions,
        steps,
        existingHazards: hazards,
        currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
      });

      if (planResult.deletes.length > 0) {
        await tx.hazard.deleteMany({ where: { id: { in: planResult.deletes } } });
      }

      const createdIdByClientKey = new Map<string, string>();
      for (const c of planResult.creates) {
        const created = await tx.hazard.create({
          data: {
            ...c.data,
            originFacts: c.data.originFacts as Prisma.InputJsonValue,
          } as Prisma.HazardUncheckedCreateInput,
        });
        createdIdByClientKey.set(c.clientKey, created.id);
      }

      for (const u of planResult.updates) {
        await tx.hazard.update({
          where: { id: u.hazardId },
          data: {
            ...u.data,
            originFacts: u.data.originFacts as Prisma.InputJsonValue,
          } as Prisma.HazardUncheckedUpdateInput,
        });
      }

      const itemReports = planResult.itemReports.map((r) => ({
        ...r,
        hazardId: r.clientKey
          ? (createdIdByClientKey.get(r.clientKey) ?? r.hazardId ?? null)
          : (r.hazardId ?? null),
      }));

      return {
        revisionId: locked.id,
        operatorId: actor.id,
        materializedAt: new Date().toISOString(),
        summary: planResult.summary,
        itemReports: itemReports.slice(0, 1000),
        appliedCounts: {
          dbCreatedHazardRows: createdIdByClientKey.size,
          dbUpdatedHazardRows: planResult.updates.length,
          dbDeletedHazardRows: planResult.deletes.length,
        },
      };
    },
    { timeout: 120000 },
  );

  const overview = await getDraftClosureOverview(db, actor.id, { planId: plan.id, revisionId: targetId });
  return { ...overview, materialization: result };
}
