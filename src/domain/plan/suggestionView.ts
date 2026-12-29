import type { DecisionKind, SuggestionStatus, SuggestionType } from './suggestionContracts';

export const suggestionTypeLabels: Record<SuggestionType, string> = {
  HAZARD_CANDIDATE: '危害候选建议',
  SIGNIFICANCE_ASSESSMENT: '显著性评估建议',
  CONTROL_RECOMMENDATION: '控制措施建议',
  CONSISTENCY_FINDING: '一致性核对发现',
  EVIDENCE_GAP: '证据缺口提示',
  CHANGE_IMPACT: '变化影响建议',
};

export const suggestionStatusLabels: Record<SuggestionStatus, string> = {
  PENDING: '待处理（未决策）',
  ACCEPTED: '已采纳',
  ACCEPTED_WITH_MODIFICATION: '已修改后采纳',
  REJECTED: '不采纳',
  DEFERRED: '暂缓',
  NEEDS_MORE_INFORMATION: '需补充信息',
};

export const decisionActionLabels: Record<DecisionKind, string> = {
  ACCEPTED: '采纳',
  ACCEPTED_WITH_MODIFICATION: '修改后采纳',
  REJECTED: '不采纳',
  DEFERRED: '暂缓',
  NEEDS_MORE_INFORMATION: '需补充信息',
};

export type MinimalSuggestionRow = {
  suggestionId: string;
  supersedesSuggestionId?: string | null;
  derivedStatus: string;
  suggestionType: string;
  scope: { type: string; id: string };
  result?: Record<string, unknown>;
};

export function computeSupersededIds(rows: MinimalSuggestionRow[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.supersedesSuggestionId) out.add(r.supersedesSuggestionId);
  }
  return out;
}

/**
 * Filters suggestion rows for display without mutating immutable rows.
 * By default superseded suggestions are hidden (their decisions remain queryable
 * when showSuperseded=true). Filtering never alters any persisted status.
 */
export function filterVisibleSuggestions<T extends MinimalSuggestionRow>(
  rows: T[],
  opts: {
    showSuperseded?: boolean;
    statusFilter?: string;
    typeFilter?: string;
    stepIds?: ReadonlySet<string> | null;
    candidateKey?: string | null;
  } = {},
): {
  visible: T[];
  activeCount: number;
  supersededCount: number;
  supersededIds: Set<string>;
} {
  const supersededIds = computeSupersededIds(rows);
  const active = rows.filter((r) => !supersededIds.has(r.suggestionId));
  const visible = rows.filter((r) => {
    const isSup = supersededIds.has(r.suggestionId);
    if (isSup && !opts.showSuperseded) return false;
    if (opts.statusFilter && opts.statusFilter !== 'ALL' && r.derivedStatus !== opts.statusFilter) return false;
    if (opts.typeFilter && opts.typeFilter !== 'ALL' && r.suggestionType !== opts.typeFilter) return false;
    if (opts.stepIds && !opts.stepIds.has(r.scope.id)) return false;
    if (opts.candidateKey) {
      const ck = r.result?.candidateKey;
      if (ck !== opts.candidateKey) return false;
    }
    return true;
  });
  return { visible, activeCount: active.length, supersededCount: supersededIds.size, supersededIds };
}

/** Short human-readable summary of a draft Fact value produced by a decision. */
export function summarizeDraftSuggestionValue(value: Record<string, unknown> | null): string {
  if (!value) return '（内容不可解析）';
  const s = (k: string) => (typeof value[k] === 'string' && (value[k] as string).trim() ? String(value[k]).trim() : '');
  const kind = s('kind');
  if (kind === 'HAZARD_CANDIDATE' || s('hazardType')) {
    return `${s('description') || '危害候选'}（目标步骤：${s('targetStepName') || '未注明'}）`;
  }
  if (kind === 'CONTROL_RECOMMENDATION' || s('controlCode')) {
    return `${s('controlName') || '控制措施'}（${s('controlCode')}）→ 针对：${s('targetHazardDescription') || s('targetStepName')}`;
  }
  if (kind === 'SIGNIFICANCE_ASSESSMENT') {
    return `显著性参考：${s('description')} · 严重性 ${s('severity')} / 可能性 ${s('likelihood')} → ${s('significance')}`;
  }
  if (kind === 'EVIDENCE_GAP') {
    return `缺证待补：${s('description') || s('reason') || '控制分析待补充'}`;
  }
  return JSON.stringify(value).slice(0, 180);
}
