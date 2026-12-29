import { z } from 'zod';
import { intents, type Intent } from '@/domain/plan/planIntent';

/**
 * V3.0 Stage 0 contracts: system suggestions vs enterprise user decisions.
 * Scope boundary: this system records what the system suggested and how a user
 * decided (adopt / modify / reject / defer / request facts) with a reason.
 * It NEVER manages internal enterprise review or approval workflows.
 */

export const suggestionTypes = [
  'HAZARD_CANDIDATE',
  'SIGNIFICANCE_ASSESSMENT',
  'CONTROL_RECOMMENDATION',
  'CONSISTENCY_FINDING',
  'EVIDENCE_GAP',
  'CHANGE_IMPACT',
] as const;
export type SuggestionType = (typeof suggestionTypes)[number];

export const suggestionScopeTypes = [
  'PLAN',
  'PRODUCT',
  'MATERIAL',
  'PROCESS_STEP',
  'HAZARD',
  'CONTROL_MEASURE',
] as const;
export type SuggestionScopeType = (typeof suggestionScopeTypes)[number];

/**
 * PENDING is a derived state meaning "no effective decision yet", never a submitted decision action.
 */
export const decisionKinds = [
  'ACCEPTED',
  'ACCEPTED_WITH_MODIFICATION',
  'REJECTED',
  'DEFERRED',
  'NEEDS_MORE_INFORMATION',
] as const;
export type DecisionKind = (typeof decisionKinds)[number];

export const suggestionStatuses = ['PENDING', ...decisionKinds] as const;
export type SuggestionStatus = (typeof suggestionStatuses)[number];

/**
 * Enterprise internal governance fields are explicitly out of V3.0 scope for
 * suggestion / decision payloads. Stage 1 persistence and API must reject them.
 */
export const forbiddenGovernanceFields = [
  'reviewerId',
  'reviewerName',
  'approverId',
  'approverName',
  'reviewedBy',
  'approvedBy',
  'approvedAt',
  'reviewStatus',
  'approvalStatus',
  'approvalWorkflow',
  'approvalChain',
  'approvalDeadline',
] as const;

export function findForbiddenGovernanceFields(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const present = new Set(Object.keys(value as Record<string, unknown>));
  return forbiddenGovernanceFields.filter((field) => present.has(field));
}

export const v3EntryContracts: Record<
  Intent,
  {
    mode: Intent;
    label: string;
    path: string;
    baselinePolicy: string;
    sharedSuggestionTypes: readonly SuggestionType[];
    outcomeKind: 'DRAFT_PLAN' | 'AUDIT_RECORD' | 'REVISION_DRAFT';
    noInternalApprovalWorkflow: true;
  }
> = {
  CREATE: {
    mode: 'CREATE',
    label: intents.CREATE.label,
    path: intents.CREATE.path,
    baselinePolicy: '新建计划不依赖审核或修订入口；上传旧资料时只借鉴已核对事实，不继承原 CCP/OPRP 结论。',
    sharedSuggestionTypes: ['HAZARD_CANDIDATE', 'SIGNIFICANCE_ASSESSMENT', 'CONTROL_RECOMMENDATION', 'EVIDENCE_GAP'],
    outcomeKind: 'DRAFT_PLAN',
    noInternalApprovalWorkflow: true,
  },
  REVIEW: {
    mode: 'REVIEW',
    label: intents.REVIEW.label,
    path: intents.REVIEW.path,
    baselinePolicy: '以企业提交的现有计划材料为对照对象，系统发现只形成建议，不静默改写原计划。',
    sharedSuggestionTypes: [
      'HAZARD_CANDIDATE',
      'SIGNIFICANCE_ASSESSMENT',
      'CONTROL_RECOMMENDATION',
      'CONSISTENCY_FINDING',
      'EVIDENCE_GAP',
    ],
    outcomeKind: 'AUDIT_RECORD',
    noInternalApprovalWorkflow: true,
  },
  UPDATE: {
    mode: 'UPDATE',
    label: intents.UPDATE.label,
    path: intents.UPDATE.path,
    baselinePolicy: '必须指定或上传基线版本；修订生成新草稿，基线版本保持只读可查。',
    sharedSuggestionTypes: [
      'HAZARD_CANDIDATE',
      'SIGNIFICANCE_ASSESSMENT',
      'CONTROL_RECOMMENDATION',
      'EVIDENCE_GAP',
      'CHANGE_IMPACT',
    ],
    outcomeKind: 'REVISION_DRAFT',
    noInternalApprovalWorkflow: true,
  },
};

export function getV3EntryContract(mode: unknown) {
  return typeof mode === 'string' && Object.prototype.hasOwnProperty.call(v3EntryContracts, mode)
    ? v3EntryContracts[mode as Intent]
    : null;
}

const nonEmptyText = (max: number) => z.string().trim().min(1).max(max);
const reasonText = z.string().trim().max(2000);
const payloadObjectSchema = z.record(z.string(), z.unknown());

export const knowledgeBasisSchema = z
  .object({
    sourceType: z.enum(['REGULATION', 'STANDARD', 'GUIDELINE', 'INTERNAL_RULE', 'KNOWLEDGE_CARD', 'PLAN_FACT', 'USER_EVIDENCE']),
    code: z.string().trim().max(120).optional(),
    title: nonEmptyText(300),
    locator: z.string().trim().max(500).optional(),
  })
  .strict();

export const suggestionScopeSchema = z
  .object({
    type: z.enum(suggestionScopeTypes),
    id: nonEmptyText(100),
    label: z.string().trim().max(200).optional(),
  })
  .strict();

export const analysisSuggestionSchema = z
  .object({
    suggestionId: nonEmptyText(100),
    planId: nonEmptyText(100),
    revisionId: nonEmptyText(100),
    entryMode: z.enum(['CREATE', 'REVIEW', 'UPDATE']),
    scope: suggestionScopeSchema,
    suggestionType: z.enum(suggestionTypes),
    inputFacts: z.record(z.string(), z.unknown()),
    result: payloadObjectSchema,
    rationale: nonEmptyText(4000),
    basis: z.array(knowledgeBasisSchema).min(1).max(30),
    assumptions: z.array(nonEmptyText(500)).max(20).default([]),
    limitations: z.array(nonEmptyText(500)).min(1).max(20),
    missingFacts: z.array(nonEmptyText(500)).max(30).default([]),
    knowledgeVersion: nonEmptyText(120),
    ruleVersion: nonEmptyText(120),
    supersedesSuggestionId: nonEmptyText(100).nullable().optional(),
    generatedAt: z.string().datetime(),
  })
  .strict();

export type AnalysisSuggestion = z.infer<typeof analysisSuggestionSchema>;
export type AnalysisSuggestionInput = z.input<typeof analysisSuggestionSchema>;

const evidenceReferenceSchema = z
  .object({
    sourceFileVersionId: z.string().trim().max(100).optional(),
    anchorId: z.string().trim().max(100).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const decisionPayloadShape = {
  decision: z.enum(decisionKinds),
  reason: reasonText.default(''),
  modifiedContent: payloadObjectSchema.optional(),
  evidenceReferences: z.array(evidenceReferenceSchema).max(20).default([]),
};

const reasonRequiredDecisions: readonly DecisionKind[] = [
  'ACCEPTED_WITH_MODIFICATION',
  'REJECTED',
  'DEFERRED',
  'NEEDS_MORE_INFORMATION',
];

type DecisionRuleInput = {
  decision: DecisionKind;
  reason: string;
  modifiedContent?: Record<string, unknown>;
};

function checkDecisionRules(value: DecisionRuleInput, ctx: z.RefinementCtx) {
  if (reasonRequiredDecisions.includes(value.decision) && value.reason.trim().length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['reason'],
      message: '不采纳、修改后采纳、暂缓或需要补充信息时必须填写具体理由',
    });
  }
  if (value.decision === 'ACCEPTED_WITH_MODIFICATION') {
    if (!value.modifiedContent || Object.keys(value.modifiedContent).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['modifiedContent'],
        message: '修改后采纳必须提供非空的修改后内容',
      });
    }
  } else if (value.modifiedContent !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['modifiedContent'],
      message: '只有修改后采纳可以携带修改后内容',
    });
  }
}

export const decisionPayloadSchema = z
  .object(decisionPayloadShape)
  .strict()
  .superRefine(checkDecisionRules);

export type DecisionPayload = z.infer<typeof decisionPayloadSchema>;

export const decideSuggestionRequestSchema = z
  .object({
    ...decisionPayloadShape,
    expectedLatestDecisionId: nonEmptyText(100).nullable().optional(),
  })
  .strict()
  .superRefine(checkDecisionRules);

export type DecideSuggestionRequest = z.infer<typeof decideSuggestionRequestSchema>;

export const enterpriseDecisionSchema = z
  .object({
    decisionId: nonEmptyText(100),
    suggestionId: nonEmptyText(100),
    ...decisionPayloadShape,
    operatorId: nonEmptyText(100),
    operatedAt: z.string().datetime(),
  })
  .strict()
  .superRefine(checkDecisionRules);

export type EnterpriseDecision = z.infer<typeof enterpriseDecisionSchema>;

export const v3SuggestionErrorCodes = [
  'INVALID_DECISION_PAYLOAD',
  'FORBIDDEN_GOVERNANCE_FIELD',
  'REASON_REQUIRED',
  'MODIFIED_CONTENT_REQUIRED',
  'REVISION_NOT_DRAFT',
  'CONCURRENT_DECISION_CONFLICT',
] as const;
export type V3SuggestionErrorCode = (typeof v3SuggestionErrorCodes)[number];

export type DecisionValidationResult =
  | { ok: true; data: DecisionPayload }
  | { ok: false; code: V3SuggestionErrorCode; message: string; fields?: string[] };

export function validateDecisionPayload(input: unknown): DecisionValidationResult {
  const forbidden = findForbiddenGovernanceFields(input);
  if (forbidden.length > 0) {
    return {
      ok: false,
      code: 'FORBIDDEN_GOVERNANCE_FIELD',
      message: '本系统不管理企业内部复核或批准，请仅提交处理决定、理由和修改内容',
      fields: forbidden,
    };
  }
  const parsed = decisionPayloadSchema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const first = parsed.error.issues[0];
  if (first?.path[0] === 'reason') {
    return { ok: false, code: 'REASON_REQUIRED', message: first.message };
  }
  if (first?.path[0] === 'modifiedContent') {
    return { ok: false, code: 'MODIFIED_CONTENT_REQUIRED', message: first.message };
  }
  return {
    ok: false,
    code: 'INVALID_DECISION_PAYLOAD',
    message: first?.message ?? '处理决定格式不正确',
  };
}

/**
 * Suggestion decisions may only be recorded against an editable DRAFT revision.
 * FROZEN snapshots and legacy non-DRAFT statuses are read-only history.
 */
export function canRecordSuggestionDecision(revisionStatus: unknown): revisionStatus is 'DRAFT' {
  return revisionStatus === 'DRAFT';
}

/**
 * PENDING is derived from absence of a latest decision. Decisions are append-only
 * history records; the latest record is effective within its revision.
 */
export function deriveSuggestionStatus(
  latestDecision: Pick<EnterpriseDecision, 'decision'> | null | undefined,
): SuggestionStatus {
  return latestDecision ? latestDecision.decision : 'PENDING';
}

export type DraftApplicationDecision =
  | {
      appliesToDraft: false;
      status: 'PENDING' | 'REJECTED' | 'DEFERRED' | 'NEEDS_MORE_INFORMATION';
      reason: string;
      decisionId: string | null;
    }
  | {
      appliesToDraft: true;
      status: 'ACCEPTED' | 'ACCEPTED_WITH_MODIFICATION';
      content: Record<string, unknown>;
      source: 'ORIGINAL_SUGGESTION' | 'USER_MODIFIED';
      decisionId: string;
      originalResult: Record<string, unknown>;
    };

/**
 * Pure projection of the latest decision onto draft content.
 * Never deletes or overwrites originalResult; caller must separately verify
 * canRecordSuggestionDecision(revision.status) before persisting to an active draft.
 */
export function evaluateDraftApplication(
  originalResult: Record<string, unknown>,
  latestDecision: EnterpriseDecision | null | undefined,
): DraftApplicationDecision {
  if (!latestDecision) {
    return { appliesToDraft: false, status: 'PENDING', reason: '尚未作出采纳决定', decisionId: null };
  }
  if (latestDecision.decision === 'ACCEPTED') {
    return {
      appliesToDraft: true,
      status: 'ACCEPTED',
      content: originalResult,
      source: 'ORIGINAL_SUGGESTION',
      decisionId: latestDecision.decisionId,
      originalResult,
    };
  }
  if (latestDecision.decision === 'ACCEPTED_WITH_MODIFICATION') {
    return {
      appliesToDraft: true,
      status: 'ACCEPTED_WITH_MODIFICATION',
      content: latestDecision.modifiedContent ?? {},
      source: 'USER_MODIFIED',
      decisionId: latestDecision.decisionId,
      originalResult,
    };
  }
  return {
    appliesToDraft: false,
    status: latestDecision.decision,
    reason: latestDecision.reason,
    decisionId: latestDecision.decisionId,
  };
}

/**
 * Knowledge version rules: re-analysis never rewrites a historical suggestion in place.
 * A new suggestion supersedes the old one by reference and starts with no decision.
 */
export function isKnowledgeStale(
  suggestion: Pick<AnalysisSuggestion, 'knowledgeVersion'>,
  currentKnowledgeVersion: string,
): boolean {
  return suggestion.knowledgeVersion !== currentKnowledgeVersion;
}
