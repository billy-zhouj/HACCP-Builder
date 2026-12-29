// V3.0 Stage 3: pure draft-closure consistency and summary functions for CREATE flow.
// No DB or side effects. Computes guidance-only checks (never internal approval gates).

import { computeSupersededIds, type MinimalSuggestionRow } from './suggestionView';
import type { DraftMaterializationPlan, MaterializationFact, MaterializationHazard } from './draftMaterialization';

export type DraftConsistencyIssue = {
  code:
    | 'NO_DRAFT_REVISION'
    | 'NO_ACTIVE_SUGGESTIONS'
    | 'PENDING_SUGGESTIONS'
    | 'UNSYNCED_ADOPTED_FACTS'
    | 'MATERIALIZATION_SKIPPED'
    | 'SUPERSEDED_ADOPTED_FACTS'
    | 'STALE_KNOWLEDGE_ADOPTED_FACTS'
    | 'MULTIPLE_ADOPTED_SIGNIFICANCE'
    | 'PENDING_SL_ON_HAZARDS'
    | 'SIGNIFICANT_WITHOUT_CONTROL'
    | 'WITHDRAWN_HAZARD_KEPT'
    | 'EVIDENCE_GAP_TRACKED';
  level: 'ACTION' | 'WARNING' | 'INFO';
  title: string;
  detail: string;
  count: number;
  suggestionIds?: string[];
  targetSlug?: 'hazard-analysis' | 'ccp-determination' | 'preventive-controls' | 'review-export';
};

export type DraftClosureConsistencyInput = {
  isDraft: boolean;
  suggestions: MinimalSuggestionRow[];
  facts: MaterializationFact[];
  staleFactIds: string[];
  materializationPlan: DraftMaterializationPlan;
  hazards: MaterializationHazard[];
  currentKnowledgeVersion: string;
};

export type DraftClosureConsistencyResult = {
  suggestionStats: {
    totalSuggestions: number;
    activeSuggestionCount: number;
    supersededCount: number;
    pendingActiveCount: number;
    pendingByType: Record<string, number>;
    activeStatusCounts: Record<string, number>;
  };
  factStats: {
    totalDraftFacts: number;
    confirmedFactCount: number;
    nonConfirmedFactCount: number;
    confirmedByKind: Record<string, number>;
  };
  syncState: 'IN_SYNC' | 'NEEDS_SYNC' | 'READONLY' | 'NO_DRAFT';
  issues: DraftConsistencyIssue[];
  issueCounts: { action: number; warning: number; info: number };
};

function factKind(f: MaterializationFact, suggestionTypes: Map<string, string>): string {
  const fromSugg = suggestionTypes.get(f.suggestionId);
  if (fromSugg) return fromSugg;
  const k = f.value?.kind;
  return typeof k === 'string' ? k : 'UNKNOWN';
}

export function evaluateDraftConsistency(input: DraftClosureConsistencyInput): DraftClosureConsistencyResult {
  const supersededIds = computeSupersededIds(input.suggestions);
  const activeSuggestions = input.suggestions.filter((s) => !supersededIds.has(s.suggestionId));
  const pendingActive = activeSuggestions.filter((s) => s.derivedStatus === 'PENDING');
  const pendingByType: Record<string, number> = {};
  const activeStatusCounts: Record<string, number> = {};
  for (const s of activeSuggestions) {
    activeStatusCounts[s.derivedStatus] = (activeStatusCounts[s.derivedStatus] ?? 0) + 1;
  }
  for (const s of pendingActive) {
    pendingByType[s.suggestionType] = (pendingByType[s.suggestionType] ?? 0) + 1;
  }

  const suggestionTypes = new Map(input.suggestions.map((s) => [s.suggestionId, s.suggestionType]));
  const confirmedFacts = input.facts.filter((f) => f.status === 'CONFIRMED');
  const confirmedByKind: Record<string, number> = {};
  for (const f of confirmedFacts) {
    const k = factKind(f, suggestionTypes);
    confirmedByKind[k] = (confirmedByKind[k] ?? 0) + 1;
  }

  const issues: DraftConsistencyIssue[] = [];
  if (!input.isDraft) {
    issues.push({
      code: 'NO_DRAFT_REVISION',
      level: 'INFO',
      title: '当前查看的是非草稿修订（只读）',
      detail: '非 DRAFT 修订的建议、决策与快照内容仅供追溯查看，不能生成建议、记录新决策或物化到草稿。',
      count: 1,
    });
  }

  if (input.isDraft && input.suggestions.length > 0 && activeSuggestions.length > 0 && pendingActive.length > 0) {
    issues.push({
      code: 'PENDING_SUGGESTIONS',
      level: 'INFO',
      title: '仍有活动建议未作出企业决策',
      detail: `当前草稿共 ${activeSuggestions.length} 条活动建议，其中 ${pendingActive.length} 条仍为“待处理（未决策）”。PENDING 只是未决策的派生状态，可继续分析或导出，但建议优先核对显著危害候选与控制建议。`,
      count: pendingActive.length,
      suggestionIds: pendingActive.slice(0, 20).map((s) => s.suggestionId),
      targetSlug: 'hazard-analysis',
    });
  }
  if (input.isDraft && input.suggestions.length === 0) {
    issues.push({
      code: 'NO_ACTIVE_SUGGESTIONS',
      level: 'INFO',
      title: '当前草稿尚未生成 V3 专业建议',
      detail: '可前往「7. 危害分析」的“系统建议—企业决策”面板点击生成当前产品或全部产品建议。',
      count: 1,
      targetSlug: 'hazard-analysis',
    });
  }

  const reportsBySuggestion = new Map<string, DraftMaterializationPlan['itemReports']>();
  for (const r of input.materializationPlan.itemReports) {
    reportsBySuggestion.set(r.suggestionId, [...(reportsBySuggestion.get(r.suggestionId) ?? []), r]);
  }

  if (input.isDraft) {
    const unsynced = confirmedFacts.filter((f) => {
      const reports = reportsBySuggestion.get(f.suggestionId) ?? [];
      return reports.some((r) => r.outcome === 'CREATED' || r.outcome === 'UPDATED');
    });
    // Also count facts whose materialization requires row-level writes (e.g. first-time link or withdrawn cleanup)
    // not already captured above, while excluding pure TRACKED_AS_FACT evidence-gap facts.
    const needsWriteReports = input.materializationPlan.itemReports.filter(
      (r) => r.outcome === 'CREATED' || r.outcome === 'UPDATED' || r.outcome === 'LINKED_EXISTING' || r.outcome === 'WITHDRAWN' || r.outcome === 'WITHDRAWN_KEPT_FOR_REVIEW',
    );
    if (unsynced.length > 0 || input.materializationPlan.summary.pendingWriteCount > 0) {
      const count = Math.max(unsynced.length, needsWriteReports.length, input.materializationPlan.creates.length + input.materializationPlan.updates.length + input.materializationPlan.deletes.length > 0 ? 1 : 0);
      issues.push({
        code: 'UNSYNCED_ADOPTED_FACTS',
        level: 'ACTION',
        title: '已采纳建议尚未全部同步到危害/控制草稿',
        detail: `有 ${count} 条已采纳草稿项对应的危害或控制字段变更尚未同步到计划危害表。同步后，CCP 判定页、预防控制页与 Word 计划书导出才会看到对应物化结果；未同步前仅保存在修订 FieldFact 中。`,
        count,
        suggestionIds: [...new Set([...unsynced.map((f) => f.suggestionId), ...needsWriteReports.map((r) => r.suggestionId)])].slice(0, 50),
        targetSlug: 'hazard-analysis',
      });
    }

    const skipped = input.materializationPlan.itemReports.filter((r) => r.outcome === 'SKIPPED');
    if (skipped.length > 0) {
      issues.push({
        code: 'MATERIALIZATION_SKIPPED',
        level: 'WARNING',
        title: '部分已采纳内容暂不能物化到危害表',
        detail: skipped[0]?.reason
          ? `共 ${skipped.length} 条未写入（示例原因：${skipped[0].reason}）。可调整采纳内容或先采纳/录入对应危害后重新同步。`
          : `共 ${skipped.length} 条已采纳项未写入危害表。`,
        count: skipped.length,
        suggestionIds: skipped.slice(0, 30).map((r) => r.suggestionId),
        targetSlug: 'hazard-analysis',
      });
    }
  }

  const supersededAdopted = input.facts.filter(
    (f) => f.status === 'CONFIRMED' && supersededIds.has(f.suggestionId),
  );
  if (input.isDraft && supersededAdopted.length > 0) {
    issues.push({
      code: 'SUPERSEDED_ADOPTED_FACTS',
      level: 'WARNING',
      title: '部分已采纳建议已被重分析的新建议替代',
      detail: `有 ${supersededAdopted.length} 条已采纳草稿项来自被替代的旧建议（旧决策与旧草稿项按规则保留，新建议不继承旧决策）。请在新建议上作出决策，并在不需要旧采纳项时将其改为不采纳后重新同步。`,
      count: supersededAdopted.length,
      suggestionIds: supersededAdopted.slice(0, 30).map((f) => f.suggestionId),
      targetSlug: 'hazard-analysis',
    });
  }

  const staleFacts = input.facts.filter(
    (f) => f.status === 'CONFIRMED' && input.staleFactIds.includes(f.suggestionId),
  );
  if (input.isDraft && staleFacts.length > 0) {
    issues.push({
      code: 'STALE_KNOWLEDGE_ADOPTED_FACTS',
      level: 'WARNING',
      title: '已采纳草稿项的知识库版本早于当前版本',
      detail: `有 ${staleFacts.length} 条已采纳项生成于旧知识版本（当前版本 ${input.currentKnowledgeVersion}）。建议核对法规/指南更新后重分析，已采纳内容不会被自动改写。`,
      count: staleFacts.length,
      suggestionIds: staleFacts.slice(0, 30).map((f) => f.suggestionId),
      targetSlug: 'hazard-analysis',
    });
  }

  // Multiple adopted significance suggestions targeting the same hazard.
  const sigGroups = new Map<string, string[]>();
  for (const r of input.materializationPlan.itemReports) {
    if (r.suggestionType !== 'SIGNIFICANCE_ASSESSMENT') continue;
    if (r.outcome !== 'UPDATED' && r.outcome !== 'UNCHANGED') continue;
    const key = r.clientKey ?? r.hazardId ?? '';
    if (!key) continue;
    sigGroups.set(key, [...(sigGroups.get(key) ?? []), r.suggestionId]);
  }
  const multiSig = [...sigGroups.entries()].filter(([, ids]) => ids.length > 1);
  if (multiSig.length > 0) {
    issues.push({
      code: 'MULTIPLE_ADOPTED_SIGNIFICANCE',
      level: 'WARNING',
      title: '同一危害存在多条同时采纳的显著性建议',
      detail: `有 ${multiSig.length} 个危害同时存在多条已采纳显著性建议（旧建议重分析后未撤回）。当前按生成时间取最新一条写入，请明确只保留一条有效采纳。`,
      count: multiSig.length,
      suggestionIds: multiSig.flatMap(([, ids]) => ids).slice(0, 30),
      targetSlug: 'hazard-analysis',
    });
  }

  const v3Hazards = input.hazards.filter((h) => {
    const o = h.originFacts as Record<string, unknown> | null | undefined;
    return o && typeof o === 'object' && !!o.v3;
  });
  const pendingSl = v3Hazards.filter((h) => h.severity === 'PENDING' || h.likelihood === 'PENDING');
  if (input.isDraft && pendingSl.length > 0) {
    issues.push({
      code: 'PENDING_SL_ON_HAZARDS',
      level: 'WARNING',
      title: '部分 V3 物化危害的严重度/可能性仍为待评价',
      detail: `当前草稿有 ${pendingSl.length} 条 V3 物化危害的 S/L 尚未完成评价（指南参考候选按规则不预填 S/L）。请在危害分析页人工评价或采纳独立显著性建议后再同步；S/L 待评价也会在导出的计划书风险分级栏标明。`,
      count: pendingSl.length,
      targetSlug: 'hazard-analysis',
    });
  }

  const sigNoControl = input.hazards.filter((h) => h.significance === 'YES' && !(h.controlMethod && h.controlMethod.trim()));
  if (input.isDraft && sigNoControl.length > 0) {
    issues.push({
      code: 'SIGNIFICANT_WITHOUT_CONTROL',
      level: 'WARNING',
      title: '显著危害尚未填写控制措施',
      detail: `有 ${sigNoControl.length} 条草稿危害显著性为“是（显著）”但 controlMethod 为空。请前往预防控制措施页补充控制活动，或采纳对应控制建议后同步。`,
      count: sigNoControl.length,
      targetSlug: 'preventive-controls',
    });
  }

  const withdrawnKept = input.hazards.filter((h) => {
    const o = h.originFacts as Record<string, unknown> | null | undefined;
    const v3 = o && typeof o === 'object' ? (o.v3 as Record<string, unknown> | undefined) : undefined;
    return v3 && Array.isArray(v3.reviewNotes) && v3.reviewNotes.length > 0;
  });
  if (input.isDraft && withdrawnKept.length > 0) {
    issues.push({
      code: 'WITHDRAWN_HAZARD_KEPT',
      level: 'WARNING',
      title: '已撤回来源的危害因人工后续录入被保留',
      detail: `有 ${withdrawnKept.length} 条危害的来源建议已改为不采纳/暂缓，但因已被人工修改或含其他采纳来源而保留，请人工核对是否删除。`,
      count: withdrawnKept.length,
      targetSlug: 'hazard-analysis',
    });
  }

  const evidenceGaps = input.facts.filter(
    (f) => f.status === 'CONFIRMED' && factKind(f, suggestionTypes) === 'EVIDENCE_GAP',
  );
  if (input.isDraft && evidenceGaps.length > 0) {
    issues.push({
      code: 'EVIDENCE_GAP_TRACKED',
      level: 'INFO',
      title: '已采纳的证据缺口提示在草稿中持续跟踪',
      detail: `共有 ${evidenceGaps.length} 条证据缺口提示被企业采纳为待办草稿项，保留在修订 FieldFact 与本面板中，不会自动写入危害控制字段或判定结论。`,
      count: evidenceGaps.length,
      suggestionIds: evidenceGaps.slice(0, 30).map((f) => f.suggestionId),
    });
  }

  const syncState = !input.isDraft
    ? 'READONLY'
    : input.materializationPlan.summary.pendingWriteCount === 0
      ? 'IN_SYNC'
      : 'NEEDS_SYNC';

  return {
    suggestionStats: {
      totalSuggestions: input.suggestions.length,
      activeSuggestionCount: activeSuggestions.length,
      supersededCount: supersededIds.size,
      pendingActiveCount: pendingActive.length,
      pendingByType,
      activeStatusCounts,
    },
    factStats: {
      totalDraftFacts: input.facts.length,
      confirmedFactCount: confirmedFacts.length,
      nonConfirmedFactCount: input.facts.length - confirmedFacts.length,
      confirmedByKind,
    },
    syncState,
    issues,
    issueCounts: {
      action: issues.filter((i) => i.level === 'ACTION').length,
      warning: issues.filter((i) => i.level === 'WARNING').length,
      info: issues.filter((i) => i.level === 'INFO').length,
    },
  };
}
