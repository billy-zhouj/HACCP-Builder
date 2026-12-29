// V3.0 Stage 1: persistence and decision service for AnalysisSuggestion / EnterpriseDecision.
//
// Design guarantees:
//   1. Suggestions are immutable (DB trigger blocks UPDATE; service has no update method).
//   2. Decisions are append-only (DB trigger blocks UPDATE; unique (suggestionId, version)
//      allocated under SELECT ... FOR UPDATE row lock).
//   3. No enterprise internal review/approval fields or SoD gates — only operatorId + reason.
//   4. Only DRAFT revisions accept new decisions; FROZEN / non-draft revisions are read-only.
//   5. Only ACCEPTED / ACCEPTED_WITH_MODIFICATION project into draft FieldFact rows under
//      a dedicated namespace (field = 'v3.suggestion', scope = suggestionId), so manual
//      FieldFacts are never overwritten and snapshots/reset-draft work automatically.

import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { PermissionError, assertCan } from "@/modules/organizations/permissions";
import { canRecordSuggestionDecision } from "@/domain/plan/suggestionContracts";
import { CURRENT_KNOWLEDGE_VERSION } from "@/modules/plans/engines/releaseInfo";
import {
  analysisSuggestionSchema,
  decideSuggestionRequestSchema,
  deriveSuggestionStatus,
  isKnowledgeStale,
  evaluateDraftApplication,
  suggestionStatuses,
  suggestionTypes,
  findForbiddenGovernanceFields,
  type EnterpriseDecision,
  type SuggestionStatus,
  type V3SuggestionErrorCode,
} from "@/domain/plan/suggestionContracts";

export const V3_SUGGESTION_FACT_FIELD = "v3.suggestion";
const MAX_FACT_VALUE_LENGTH = 8000;

const errorHttpStatus: Record<V3SuggestionErrorCode, number> = {
  INVALID_DECISION_PAYLOAD: 400,
  FORBIDDEN_GOVERNANCE_FIELD: 422,
  REASON_REQUIRED: 422,
  MODIFIED_CONTENT_REQUIRED: 422,
  REVISION_NOT_DRAFT: 409,
  CONCURRENT_DECISION_CONFLICT: 409,
};

function toDecisionDto(row: any) {
  return {
    decisionId: row.id as string,
    suggestionId: row.suggestionId as string,
    decision: row.decision,
    reason: row.reason ?? "",
    ...(row.modifiedContent != null ? { modifiedContent: row.modifiedContent as Record<string, unknown> } : {}),
    evidenceReferences: (row.evidenceReferences ?? []) as EnterpriseDecision["evidenceReferences"],
    operatorId: row.operatorId as string,
    operatedAt: row.operatedAt instanceof Date ? row.operatedAt.toISOString() : String(row.operatedAt),
  };
}

function toSuggestionDto(row: any, decisions: any[]) {
  const latest = decisions[0] ?? null;
  const latestDto = latest ? toDecisionDto(latest) : null;
  const dto = {
    suggestionId: row.id as string,
    planId: row.planId as string,
    revisionId: row.revisionId as string,
    entryMode: row.entryMode,
    scope: {
      type: row.scopeType,
      id: row.scopeId,
      ...(row.scopeLabel ? { label: row.scopeLabel } : {}),
    },
    suggestionType: row.suggestionType,
    inputFacts: row.inputFacts,
    result: row.result,
    rationale: row.rationale,
    basis: row.basis,
    assumptions: row.assumptions,
    limitations: row.limitations,
    missingFacts: row.missingFacts,
    knowledgeVersion: row.knowledgeVersion,
    ruleVersion: row.ruleVersion,
    supersedesSuggestionId: row.supersedesSuggestionId ?? null,
    generatedAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    derivedStatus: deriveSuggestionStatus(latestDto) as SuggestionStatus,
    latestDecision: latestDto,
    decisionCount: decisions.length,
  };
  return { ...dto, isKnowledgeStale: isKnowledgeStale(dto, CURRENT_KNOWLEDGE_VERSION) };
}

/**
 * Internal persistence helper for engines and Stage 1 tests.
 * Stage 2 engine adapters call this after producing AnalysisSuggestion payloads.
 */
export async function createAnalysisSuggestions(
  db: PrismaClient,
  input: {
    planId: string;
    revisionId: string;
    generatedById?: string | null;
    suggestions: unknown[];
  },
) {
  if (!Array.isArray(input.suggestions) || input.suggestions.length === 0) return [];
  const revision = await db.planRevision.findFirst({
    where: { id: input.revisionId, planId: input.planId },
    select: { id: true },
  });
  if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");

  const parsed = input.suggestions.map((item) => {
    const result = analysisSuggestionSchema.safeParse({
      ...(item && typeof item === "object" ? (item as Record<string, unknown>) : {}),
      planId: input.planId,
      revisionId: input.revisionId,
    });
    if (!result.success) {
      throw new PermissionError(422, "INVALID_DECISION_PAYLOAD", `系统建议格式无效：${result.error.issues[0]?.message ?? ""}`);
    }
    return result.data;
  });

  return db.$transaction(async (tx) => {
    const created = [];
    for (const s of parsed) {
      const row = await tx.analysisSuggestion.create({
        data: {
          id: s.suggestionId,
          planId: input.planId,
          revisionId: input.revisionId,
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
          generatedById: input.generatedById ?? null,
        },
      });
      created.push(row);
    }
    return created;
  });
}

export async function listRevisionSuggestions(
  db: PrismaClient,
  userId: string,
  input: { planId: string; revisionId: string; status?: string; type?: string },
) {
  await assertCan(db, userId, { planId: input.planId }, "plan:read");
  const revision = await db.planRevision.findFirst({
    where: { id: input.revisionId, planId: input.planId },
    select: { id: true },
  });
  if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");

  if (input.type && !(suggestionTypes as readonly string[]).includes(input.type)) {
    throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "未知的建议类型筛选");
  }
  if (input.status && !(suggestionStatuses as readonly string[]).includes(input.status)) {
    throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "未知的建议状态筛选");
  }

  const rows = await db.analysisSuggestion.findMany({
    where: {
      revisionId: input.revisionId,
      ...(input.type ? { suggestionType: input.type } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const ids = rows.map((r) => r.id);
  const decisions = ids.length
    ? await db.enterpriseDecision.findMany({
        where: { suggestionId: { in: ids } },
        orderBy: [{ version: "desc" }],
      })
    : [];

  const bySuggestion = new Map<string, any[]>();
  for (const d of decisions) {
    const list = bySuggestion.get(d.suggestionId) ?? [];
    list.push(d);
    bySuggestion.set(d.suggestionId, list);
  }

  const dtos = rows.map((row) => toSuggestionDto(row, bySuggestion.get(row.id) ?? []));
  return input.status ? dtos.filter((d) => d.derivedStatus === input.status) : dtos;
}

export async function decideSuggestion(
  db: PrismaClient,
  actor: { id: string; name?: string | null; email?: string | null },
  input: { planId: string; revisionId: string; suggestionId: string; body: unknown },
) {
  if (!actor?.id) throw new PermissionError(401, "UNAUTHORIZED", "未授权");
  await assertCan(db, actor.id, { planId: input.planId }, "plan:write");

  const forbidden = findForbiddenGovernanceFields(input.body);
  if (forbidden.length > 0) {
    throw new PermissionError(422, "FORBIDDEN_GOVERNANCE_FIELD", "本系统不管理企业内部复核或批准，请仅提交处理决定、理由和修改内容");
  }

  // Strict request schema validates payload rules and rejects client-supplied operatorId / operatedAt / decisionId.
  const requestParsed = decideSuggestionRequestSchema.safeParse(input.body);
  if (!requestParsed.success) {
    const first = requestParsed.error.issues[0];
    const code: V3SuggestionErrorCode =
      first?.path[0] === "reason"
        ? "REASON_REQUIRED"
        : first?.path[0] === "modifiedContent"
          ? "MODIFIED_CONTENT_REQUIRED"
          : "INVALID_DECISION_PAYLOAD";
    throw new PermissionError(errorHttpStatus[code], code, first?.message ?? "请求格式无效");
  }

  const semantic = requestParsed.data;
  const expectedLatestDecisionId = semantic.expectedLatestDecisionId;

  return db.$transaction(async (tx) => {
    // Lock suggestion row and revision row to serialize concurrent decisions and concurrent freeze.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "AnalysisSuggestion" WHERE id = ${input.suggestionId} FOR UPDATE`);
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "PlanRevision" WHERE id = ${input.revisionId} FOR UPDATE`);

    const revision = await tx.planRevision.findFirst({
      where: { id: input.revisionId, planId: input.planId },
      select: { id: true, status: true },
    });
    if (!revision) throw new PermissionError(404, "REVISION_NOT_FOUND", "未找到该修订");

    const suggestion = await tx.analysisSuggestion.findFirst({
      where: { id: input.suggestionId, planId: input.planId, revisionId: input.revisionId },
    });
    if (!suggestion) throw new PermissionError(404, "SUGGESTION_NOT_FOUND", "未找到该计划该修订下的系统建议");

    if (!canRecordSuggestionDecision(revision.status)) {
      throw new PermissionError(409, "REVISION_NOT_DRAFT", "该修订不是可编辑草稿（DRAFT），不能记录新的建议决策");
    }

    const maxAgg = await tx.enterpriseDecision.aggregate({
      where: { suggestionId: suggestion.id },
      _max: { version: true },
    });
    const latest = await tx.enterpriseDecision.findFirst({
      where: { suggestionId: suggestion.id },
      orderBy: { version: "desc" },
    });
    const nextVersion = (maxAgg._max.version ?? 0) + 1;

    if (expectedLatestDecisionId !== undefined) {
      const expected = expectedLatestDecisionId ?? null;
      const actual = latest?.id ?? null;
      if (expected !== actual) {
        throw new PermissionError(409, "CONCURRENT_DECISION_CONFLICT", "该建议已有新的处理决定，请刷新最新结果后再操作");
      }
    }

    const now = new Date();
    const decisionId = randomUUID();
    const prospectiveDecision = {
      decisionId,
      suggestionId: suggestion.id,
      decision: semantic.decision,
      reason: semantic.reason,
      modifiedContent: semantic.modifiedContent,
      evidenceReferences: semantic.evidenceReferences,
      operatorId: actor.id,
      operatedAt: now.toISOString(),
    };

    const application = evaluateDraftApplication(
      suggestion.result as Record<string, unknown>,
      prospectiveDecision,
    );
    const factValue = application.appliesToDraft ? JSON.stringify(application.content) : null;
    if (factValue && factValue.length > MAX_FACT_VALUE_LENGTH) {
      throw new PermissionError(422, "INVALID_DECISION_PAYLOAD", "采纳内容超过草稿字段容量（8000 字符）");
    }

    const created = await tx.enterpriseDecision.create({
      data: {
        id: decisionId,
        suggestionId: suggestion.id,
        version: nextVersion,
        decision: semantic.decision,
        reason: semantic.reason,
        modifiedContent:
          semantic.modifiedContent !== undefined
            ? (semantic.modifiedContent as Prisma.InputJsonValue)
            : Prisma.DbNull,
        evidenceReferences: semantic.evidenceReferences as unknown as Prisma.InputJsonValue,
        operatorId: actor.id,
        operatorName: actor.name ?? actor.email ?? null,
        operatedAt: now,
      },
    });

    const factKey = {
      revisionId_field_scope: {
        revisionId: revision.id,
        field: V3_SUGGESTION_FACT_FIELD,
        scope: suggestion.id,
      },
    };

    let appliedFactId: string | null = null;
    if (application.appliesToDraft && factValue) {
      const factContext = {
        kind: "V3_SUGGESTION_DECISION",
        suggestionId: suggestion.id,
        decisionId: created.id,
        operatorId: actor.id,
        reason: created.reason,
        source: application.source,
        knowledgeVersion: suggestion.knowledgeVersion,
        ruleVersion: suggestion.ruleVersion,
        originalResult: suggestion.result,
      } as unknown as Prisma.InputJsonValue;
      const upserted = await tx.fieldFact.upsert({
        where: factKey,
        create: {
          revisionId: revision.id,
          field: V3_SUGGESTION_FACT_FIELD,
          scope: suggestion.id,
          value: factValue,
          status: "CONFIRMED",
          context: factContext,
          updatedById: actor.id,
        },
        update: {
          value: factValue,
          status: "CONFIRMED",
          context: factContext,
          updatedById: actor.id,
        },
      });
      appliedFactId = upserted.id;
    } else {
      const existingFact = await tx.fieldFact.findUnique({ where: factKey });
      if (existingFact) {
        const previousContext =
          existingFact.context && typeof existingFact.context === "object" && !Array.isArray(existingFact.context)
            ? (existingFact.context as Record<string, unknown>)
            : {};
        const updatedFact = await tx.fieldFact.update({
          where: { id: existingFact.id },
          data: {
            status: "REJECTED",
            updatedById: actor.id,
            context: {
              ...previousContext,
              supersededByDecisionId: created.id,
              supersededDecision: created.decision,
              supersededReason: created.reason,
            } as unknown as Prisma.InputJsonValue,
          },
        });
        appliedFactId = updatedFact.id;
      }
    }

    const decisionDto = toDecisionDto(created);
    return {
      decision: decisionDto,
      derivedStatus: deriveSuggestionStatus(decisionDto),
      draftApplication: application.appliesToDraft
        ? { appliesToDraft: true, source: application.source, content: application.content }
        : { appliesToDraft: false, reason: application.reason },
      appliedFactId,
    };
  });
}
