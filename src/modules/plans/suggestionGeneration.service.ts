// V3.0 Stage 2: engine-backed suggestion generation and workspace service.
//
// Boundary guarantees:
//   1. Engine outputs are immutable AnalysisSuggestion rows on a DRAFT revision.
//   2. Re-analysis never updates an existing suggestion; it inserts fresh
//      suggestionIds with supersedesSuggestionId pointing to the previous row,
//      and new suggestions always start PENDING (decisions are not inherited).
//   3. Generating suggestions NEVER writes FieldFact rows or Hazard rows.
//      Only decideSuggestion (explicit enterprise decision) writes draft facts.
//   4. PlanRevision governance columns (approvedAt/selfApproved/submittedById etc.)
//      are not exposed in the V3 workspace payload; only minimal revision
//      identity, number and isDraft/readOnlyReason are returned.

import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { PermissionError, assertCan } from '@/modules/organizations/permissions';
import { isIntent, type Intent } from '@/domain/plan/planIntent';
import {
  analysisSuggestionSchema,
  canRecordSuggestionDecision,
  forbiddenGovernanceFields,
  suggestionTypes,
  type SuggestionType,
} from '@/domain/plan/suggestionContracts';
import {
  findForbiddenFieldsDeep,
  validateKnowledgeVersionFormat,
} from '@/domain/plan/knowledgeVersion';
import { screenProductsWithPlanContext } from '@/modules/screening/screeningService';
import { ensureDraftRevision } from './draftRevision';
import {
  V3_SUGGESTION_FACT_FIELD,
  listRevisionSuggestions,
} from './suggestions.service';
import { runProfessionalAnalysis } from './engines/runProfessionalAnalysis';
import { CURRENT_KNOWLEDGE_VERSION, CURRENT_RULE_VERSION, V3_KNOWLEDGE_RELEASE } from './engines/releaseInfo';
import type { EngineProduct } from './engines/types';
import { assignSupersedesIds } from './suggestionSupersede';

const MAX_SUGGESTIONS_PER_GENERATION = 800;

export function planEntryMode(taskMode: string | null | undefined): Intent {
  return isIntent(taskMode) ? taskMode : 'CREATE';
}

function toRevisionSummary(row: { id: string; revision: number; status: string; parentId: string | null } | null) {
  if (!row) return null;
  const isDraft = canRecordSuggestionDecision(row.status);
  return {
    id: row.id,
    revisionNumber: row.revision,
    parentId: row.parentId,
    isDraft,
    readOnlyReason: isDraft ? null : '该修订不是可编辑草稿（DRAFT），其建议与历史决策仅供查看，不能生成或记录新决策',
  };
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function listDraftSuggestionFacts(db: PrismaClient, revisionId: string) {
  const rows = await db.fieldFact.findMany({
    where: { revisionId, field: V3_SUGGESTION_FACT_FIELD },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map((r) => {
    const ctx = r.context && typeof r.context === 'object' && !Array.isArray(r.context)
      ? (r.context as Record<string, unknown>)
      : {};
    return {
      suggestionId: r.scope,
      status: r.status,
      value: parseJsonObject(r.value),
      source: typeof ctx.source === 'string' ? ctx.source : null,
      decisionId: typeof ctx.decisionId === 'string' ? ctx.decisionId : null,
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt),
    };
  });
}

export async function getSuggestionWorkspace(
  db: PrismaClient,
  userId: string,
  input: { planId: string; revisionId?: string | null },
) {
  await assertCan(db, userId, { planId: input.planId }, 'plan:read');
  const plan = await db.plan.findUnique({ where: { id: input.planId }, select: { id: true, taskMode: true } });
  if (!plan) throw new PermissionError(404, 'PLAN_NOT_FOUND', '未找到计划');

  const revisionRow = input.revisionId
    ? await db.planRevision.findFirst({
        where: { id: input.revisionId, planId: input.planId },
        select: { id: true, revision: true, status: true, parentId: true },
      })
    : await db.planRevision.findFirst({
        where: { planId: input.planId, status: 'DRAFT' },
        orderBy: [{ revision: 'desc' }, { createdAt: 'desc' }],
        select: { id: true, revision: true, status: true, parentId: true },
      });

  if (input.revisionId && !revisionRow) {
    throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
  }

  const suggestions = revisionRow
    ? await listRevisionSuggestions(db, userId, { planId: input.planId, revisionId: revisionRow.id })
    : [];
  const draftFacts = revisionRow ? await listDraftSuggestionFacts(db, revisionRow.id) : [];

  return {
    planId: input.planId,
    entryMode: planEntryMode(plan.taskMode),
    revision: toRevisionSummary(revisionRow),
    currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
    currentRuleVersion: CURRENT_RULE_VERSION,
    knowledgeRelease: V3_KNOWLEDGE_RELEASE,
    suggestions,
    draftFacts,
  };
}

export async function generateRevisionSuggestions(
  db: PrismaClient,
  actor: { id: string; name?: string | null; email?: string | null },
  input: { planId: string; revisionId?: string | null; productId?: string | null },
) {
  if (!actor?.id) throw new PermissionError(401, 'UNAUTHORIZED', '未授权');
  await assertCan(db, actor.id, { planId: input.planId }, 'plan:write');

  const plan = await db.plan.findUnique({
    where: { id: input.planId },
    select: { id: true, taskMode: true, facilityProfile: true },
  });
  if (!plan) throw new PermissionError(404, 'PLAN_NOT_FOUND', '未找到计划');

  const allProducts = await db.product.findMany({
    where: { planId: plan.id },
    include: {
      ingredients: { orderBy: { order: 'asc' } },
      processSteps: { orderBy: { order: 'asc' }, include: { hazards: true } },
    },
    orderBy: { order: 'asc' },
  });

  if (input.productId && !allProducts.some((p) => p.id === input.productId)) {
    throw new PermissionError(404, 'PRODUCT_NOT_FOUND', '未找到属于该计划的产品');
  }

  // Resolve target draft BEFORE the write transaction (does not touch non-DRAFT rows).
  let targetRevisionId: string;
  if (input.revisionId) {
    const rev = await db.planRevision.findFirst({ where: { id: input.revisionId, planId: plan.id }, select: { id: true, status: true } });
    if (!rev) throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
    if (!canRecordSuggestionDecision(rev.status)) {
      throw new PermissionError(409, 'REVISION_NOT_DRAFT', '只能在可编辑草稿（DRAFT）修订上生成建议');
    }
    targetRevisionId = rev.id;
  } else {
    const draft = await ensureDraftRevision(db, plan.id, actor.id);
    targetRevisionId = draft.id;
  }

  // Reuse the exact server-side screening chain (incl. packaging/tea/mechanism/CFR
  // and FDA seafood guide post-passes) so V3 suggestions match page preview.
  const reports = await screenProductsWithPlanContext(
    allProducts as unknown as Parameters<typeof screenProductsWithPlanContext>[0],
    plan.id,
    plan.facilityProfile,
  );
  const entryMode = planEntryMode(plan.taskMode);
  const targetReports = input.productId ? reports.filter((r) => r.productId === input.productId) : reports;

  const drafts = targetReports.flatMap((report) => {
    const product = allProducts.find((p) => p.id === report.productId);
    if (!product) return [];
    return runProfessionalAnalysis({
      report,
      product: product as unknown as EngineProduct,
      entryMode,
      knowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
      ruleVersion: CURRENT_RULE_VERSION,
    });
  });

  if (drafts.length > MAX_SUGGESTIONS_PER_GENERATION) {
    throw new PermissionError(
      422,
      'INVALID_DECISION_PAYLOAD',
      `本次分析生成建议 ${drafts.length} 条，超过单次上限 ${MAX_SUGGESTIONS_PER_GENERATION}，请按单个产品分别生成`,
    );
  }

  // Pre-validate every payload and version format before opening the transaction.
  const versionCheck = validateKnowledgeVersionFormat({
    knowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
    ruleVersion: CURRENT_RULE_VERSION,
  });
  if (!versionCheck.ok) {
    throw new Error(`知识版本发布清单格式不合法：${JSON.stringify(versionCheck.issues)}`);
  }

  const nowIso = new Date().toISOString();
  for (const d of drafts) {
    const parsed = analysisSuggestionSchema.safeParse({
      ...d,
      suggestionId: 'pre-validation-check',
      planId: plan.id,
      revisionId: targetRevisionId,
      generatedAt: nowIso,
    });
    if (!parsed.success) {
      throw new PermissionError(422, 'INVALID_DECISION_PAYLOAD', `引擎建议格式校验失败：${parsed.error.issues[0]?.message ?? ''}`);
    }
    const deepGov = findForbiddenFieldsDeep(d, forbiddenGovernanceFields);
    if (deepGov.length) {
      throw new PermissionError(422, 'FORBIDDEN_GOVERNANCE_FIELD', '引擎建议禁止包含企业内部复核或批准字段');
    }
  }

  const txResult = await db.$transaction(
    async (tx) => {
      // Lock revision row so a concurrent freeze cannot interleave with generation.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "PlanRevision" WHERE id = ${targetRevisionId} FOR UPDATE`);
      const locked = await tx.planRevision.findUnique({
        where: { id: targetRevisionId },
        select: { id: true, planId: true, status: true },
      });
      if (!locked || locked.planId !== plan.id) {
        throw new PermissionError(404, 'REVISION_NOT_FOUND', '未找到该修订');
      }
      if (!canRecordSuggestionDecision(locked.status)) {
        throw new PermissionError(409, 'REVISION_NOT_DRAFT', '该修订在生成过程中已被冻结或变更状态，未写入任何建议');
      }

      const priorRows = await tx.analysisSuggestion.findMany({
        where: { planId: plan.id },
        select: { id: true, revisionId: true, inputFacts: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20000,
      });

      const withLinks = assignSupersedesIds(
        drafts.map((d) => ({ ...d, suggestionId: randomUUID() })),
        targetRevisionId,
        priorRows,
      );

      for (const s of withLinks) {
        await tx.analysisSuggestion.create({
          data: {
            id: s.suggestionId,
            planId: plan.id,
            revisionId: targetRevisionId,
            entryMode: s.entryMode,
            scopeType: s.scope.type,
            scopeId: s.scope.id,
            scopeLabel: s.scope.label ?? null,
            suggestionType: s.suggestionType,
            inputFacts: s.inputFacts as Prisma.InputJsonValue,
            result: s.result as Prisma.InputJsonValue,
            rationale: s.rationale,
            basis: s.basis as unknown as Prisma.InputJsonValue,
            assumptions: s.assumptions as unknown as Prisma.InputJsonValue,
            limitations: s.limitations as unknown as Prisma.InputJsonValue,
            missingFacts: s.missingFacts as unknown as Prisma.InputJsonValue,
            knowledgeVersion: s.knowledgeVersion,
            ruleVersion: s.ruleVersion,
            supersedesSuggestionId: s.supersedesSuggestionId ?? null,
            generatedById: actor.id,
          },
        });
      }

      return {
        createdIds: withLinks.map((s) => s.suggestionId),
        supersededPreviousIds: [
          ...new Set(withLinks.map((s) => s.supersedesSuggestionId).filter((v): v is string => Boolean(v))),
        ],
      };
    },
    { timeout: 120000 },
  );

  const freshRevision = await db.planRevision.findUniqueOrThrow({
    where: { id: targetRevisionId },
    select: { id: true, revision: true, status: true, parentId: true },
  });
  const suggestions = await listRevisionSuggestions(db, actor.id, { planId: plan.id, revisionId: targetRevisionId });
  const draftFacts = await listDraftSuggestionFacts(db, targetRevisionId);

  const byType: Record<string, number> = {};
  for (const t of suggestionTypes) byType[t] = 0;
  for (const s of suggestions) byType[s.suggestionType] = (byType[s.suggestionType] ?? 0) + 1;

  return {
    planId: plan.id,
    entryMode,
    revision: toRevisionSummary(freshRevision),
    currentKnowledgeVersion: CURRENT_KNOWLEDGE_VERSION,
    currentRuleVersion: CURRENT_RULE_VERSION,
    knowledgeRelease: V3_KNOWLEDGE_RELEASE,
    createdCount: txResult.createdIds.length,
    supersededPreviousCount: txResult.supersededPreviousIds.length,
    byType: byType as Record<SuggestionType, number>,
    suggestions,
    draftFacts,
  };
}
