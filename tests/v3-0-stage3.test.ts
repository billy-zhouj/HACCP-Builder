import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planDraftMaterialization,
  type DraftMaterializationPlan,
  type MaterializationFact,
  type MaterializationHazard,
  type MaterializationStep,
  type MaterializationSuggestion,
} from '../src/domain/plan/draftMaterialization';
import { evaluateDraftConsistency } from '../src/domain/plan/draftClosure';
import { findForbiddenFieldsDeep } from '../src/domain/plan/knowledgeVersion';
import { forbiddenGovernanceFields } from '../src/domain/plan/suggestionContracts';

const STEP_1 = 'step-receive';
const STEP_2 = 'step-metal';
const steps: MaterializationStep[] = [
  { id: STEP_1, productId: 'prod-1', productName: '三文鱼排', name: '原料验收', order: 1 },
  { id: STEP_2, productId: 'prod-1', productName: '三文鱼排', name: '金属检测', order: 2 },
];

function makeFact(
  suggestionId: string,
  kind: string,
  value: Record<string, unknown>,
  opts: { status?: string; decisionId?: string; contextExtra?: Record<string, unknown> } = {},
): MaterializationFact {
  const status = opts.status ?? 'CONFIRMED';
  const decisionId = opts.decisionId ?? `dec-${suggestionId}-1`;
  return {
    suggestionId,
    status,
    value: status === 'CONFIRMED' ? { kind, ...value } : value,
    activeDecisionId: status === 'CONFIRMED' ? decisionId : (opts.decisionId ?? null),
    context: {
      kind: 'V3_SUGGESTION_DECISION',
      suggestionId,
      decisionId: status === 'CONFIRMED' ? decisionId : undefined,
      supersededByDecisionId: status === 'CONFIRMED' ? undefined : `dec-${suggestionId}-2`,
      source: 'ORIGINAL_SUGGESTION',
      knowledgeVersion: 'KB-2026.12.2',
      ...(opts.contextExtra ?? {}),
    },
  };
}

function makeSugg(
  suggestionId: string,
  suggestionType: string,
  inputFacts: Record<string, unknown> = {},
  extra: Partial<MaterializationSuggestion> = {},
): MaterializationSuggestion {
  return {
    suggestionId,
    revisionId: 'rev-1',
    suggestionType,
    result: {},
    inputFacts,
    basisTitles: ['测试依据：供应商规格与指南参考'],
    knowledgeVersion: 'KB-2026.12.2',
    generatedAt: '2026-12-29T08:00:00.000Z',
    ...extra,
  };
}

function makeHazard(overrides: Partial<MaterializationHazard> = {}): MaterializationHazard {
  return {
    id: overrides.id ?? 'hz-1',
    processStepId: STEP_1,
    type: 'BIOLOGICAL',
    description: '沙门氏菌污染',
    isLikelyToOccur: false,
    severity: 'PENDING',
    likelihood: 'PENDING',
    significance: 'PENDING',
    justification: null,
    requiresPreventiveControl: false,
    controlMethod: null,
    managementMode: 'AUTO',
    actionCriterion: null,
    otherCriterion: null,
    criticalLimit: null,
    ccpQ1CanBeControlledByPrp: null,
    ccpQ2HasSpecificControlMeasures: null,
    ccpQ3WillLaterStepPreventOrEliminate: null,
    ccpQ4CanStepPreventOrEliminate: null,
    monitoringTasks: null,
    originFacts: null,
    ...overrides,
  };
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const val of Object.values(v as Record<string, unknown>)) deepFreeze(val);
  }
  return v;
}

/** Simulate applying a materialization plan to Hazard rows (as the DB transaction does). */
function applyPlan(existing: MaterializationHazard[], plan: DraftMaterializationPlan): MaterializationHazard[] {
  let seq = 0;
  const createdByClient = new Map<string, string>();
  const rows = existing
    .filter((h) => !plan.deletes.includes(h.id))
    .map((h) => JSON.parse(JSON.stringify(h)) as MaterializationHazard);

  for (const u of plan.updates) {
    const idx = rows.findIndex((r) => r.id === u.hazardId);
    assert.ok(idx >= 0, `update target ${u.hazardId} must exist`);
    rows[idx] = { ...rows[idx], ...JSON.parse(JSON.stringify(u.data)) };
  }
  for (const c of plan.creates) {
    seq += 1;
    const id = `created-${seq}`;
    createdByClient.set(c.clientKey, id);
    const { processStepId, ...rest } = c.data;
    rows.push(makeHazard({ ...rest, id, processStepId }));
  }
  return rows;
}

function runPlan(facts: MaterializationFact[], hazards: MaterializationHazard[], suggestions: MaterializationSuggestion[]) {
  return planDraftMaterialization({
    facts, suggestions, steps, existingHazards: hazards, currentKnowledgeVersion: 'KB-2026.12.2',
  });
}

test('V3-S3-01：未采纳不物化；采纳 HAZARD_CANDIDATE 才生成 S/L=PENDING 的草稿危害行且不写 CCP 字段', () => {
  const hazDraft = makeSugg('s-haz-1', 'HAZARD_CANDIDATE', { stepId: STEP_1, candidateKey: 'BIOLOGICAL|bio.salmonella' });
  const value = {
    targetStepId: STEP_1,
    hazardType: 'BIOLOGICAL',
    description: '沙门氏菌污染',
    candidateKey: 'BIOLOGICAL|bio.salmonella',
    conceptKey: 'bio.salmonella',
    sourceKind: 'SCREENING_ENGINE',
  };
  const none = runPlan([], [], [hazDraft]);
  assert.equal(none.creates.length, 0);
  assert.equal(none.summary.pendingWriteCount, 0);

  const rejectedFact = makeFact('s-haz-1', 'HAZARD_CANDIDATE', value, { status: 'REJECTED' });
  assert.equal(runPlan([rejectedFact], [], [hazDraft]).creates.length, 0, 'REJECTED FieldFact 绝不物化');

  const plan = runPlan([makeFact('s-haz-1', 'HAZARD_CANDIDATE', value)], [], [hazDraft]);
  assert.equal(plan.creates.length, 1);
  const data = plan.creates[0].data;
  assert.equal(data.processStepId, STEP_1);
  assert.equal(data.severity, 'PENDING');
  assert.equal(data.likelihood, 'PENDING');
  assert.equal(data.significance, 'PENDING');
  assert.equal(data.requiresPreventiveControl, false);
  assert.equal(data.managementMode, 'AUTO');
  assert.equal(data.ccpStatus, 'NOT_EVALUATED');
  assert.equal(data.criticalLimit, null);
  assert.equal(data.ccpQ1CanBeControlledByPrp, null);
  const origin = data.originFacts as Record<string, unknown>;
  assert.equal(origin.conceptKey, 'BIOLOGICAL|bio.salmonella', 'originFacts.conceptKey 存完整 TYPE|code 键以兼容现有去重');
});

test('V3-S3-02：指南非约束参考候选物化后 S/L 恒为 PENDING，即使候选 JSON 混入 severity 字段也不预填', () => {
  const value = {
    targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '寄生虫危害（指南参考）',
    candidateKey: 'BIOLOGICAL|bio.parasite', sourceKind: 'FDA_SEAFOOD_GUIDE_2022',
    isNonBindingGuidelineReference: true, severity: 'SEVERE', likelihood: 'LIKELY',
  };
  const plan = runPlan([makeFact('s-guide', 'HAZARD_CANDIDATE', value)], [], [makeSugg('s-guide', 'HAZARD_CANDIDATE')]);
  assert.equal(plan.creates.length, 1);
  const c = plan.creates[0].data;
  assert.equal(c.severity, 'PENDING');
  assert.equal(c.likelihood, 'PENDING');
  assert.equal(c.significance, 'PENDING');
  assert.match(String(c.justification), /非约束性/);
});

test('V3-S3-03：多类型建议合并物化在应用后再次规划完全幂等（pendingWriteCount=0，零增删改）', () => {
  const facts = [
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_2, hazardType: 'PHYSICAL', description: '金属碎片混入', candidateKey: 'PHYSICAL|phys.metal',
    }),
    makeFact('s-sig', 'SIGNIFICANCE_ASSESSMENT', {
      targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', severity: 'MODERATE', likelihood: 'LIKELY',
      significance: 'NO', justification: '模态测试显著性依据',
    }),
    makeFact('s-ctrl1', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', targetHazardDescription: '金属碎片混入',
      controlCode: 'METAL', controlName: '金属检测', pathwayId: 'process.metal',
    }),
    makeFact('s-ctrl2', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', targetHazardDescription: '金属碎片混入',
      controlCode: 'REJECT', controlName: '异常品剔除', pathwayId: 'process.metal',
    }),
  ];
  const suggestions = [
    makeSugg('s-haz', 'HAZARD_CANDIDATE'),
    makeSugg('s-sig', 'SIGNIFICANCE_ASSESSMENT'),
    makeSugg('s-ctrl1', 'CONTROL_RECOMMENDATION'),
    makeSugg('s-ctrl2', 'CONTROL_RECOMMENDATION'),
  ];
  const p1 = runPlan(facts, [], suggestions);
  const after1 = applyPlan([], p1);
  assert.equal(after1.length, 1);
  assert.equal(after1[0].controlMethod, '金属检测；异常品剔除');
  assert.equal(after1[0].significance, 'NO', '按 SEVERE/LIKELIHOOD 枚举内容显著性写入');
  assert.equal(after1[0].requiresPreventiveControl, false);
  assert.equal(after1[0].managementMode, 'AUTO');

  const p2 = runPlan(facts, after1, suggestions);
  assert.equal(p2.summary.pendingWriteCount, 0, JSON.stringify(p2.itemReports, null, 2));
  assert.deepEqual(p2.creates, []);
  assert.deepEqual(p2.updates, []);
  assert.deepEqual(p2.deletes, []);
});

test('V3-S3-04：同概念人工已有危害只建立关联不重复建行；人工已填非 PENDING 的 S/L 不被显著性建议覆盖', () => {
  const existing = makeHazard({
    id: 'manual-hz', type: 'BIOLOGICAL', description: '沙门氏菌污染',
    originFacts: { conceptKey: 'BIOLOGICAL|bio.salmonella' },
    severity: 'SEVERE', likelihood: 'POSSIBLE', significance: 'YES', requiresPreventiveControl: true,
    justification: '人工依据：近三年批次阳性检出记录',
  });
  const facts = [
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '沙门氏菌（指南别名）', candidateKey: 'BIOLOGICAL|bio.salmonella',
    }),
    makeFact('s-sig', 'SIGNIFICANCE_ASSESSMENT', {
      targetStepId: STEP_1, candidateKey: 'BIOLOGICAL|bio.salmonella', severity: 'MODERATE', likelihood: 'RARE', significance: 'NO',
    }),
  ];
  const suggestions = [makeSugg('s-haz', 'HAZARD_CANDIDATE'), makeSugg('s-sig', 'SIGNIFICANCE_ASSESSMENT')];
  const plan = runPlan(facts, [existing], suggestions);
  assert.equal(plan.creates.length, 0, '已有同概念危害不得重复建行');
  assert.equal(plan.creates.length + plan.summary.linkedExistingCount >= 1, true);
  const updated = applyPlan([existing], plan)[0];
  assert.equal(updated.description, existing.description, '人工危害描述不被修改后采纳改写');
  assert.equal(updated.severity, 'SEVERE');
  assert.equal(updated.likelihood, 'POSSIBLE');
  assert.equal(updated.significance, 'YES');
  assert.equal(updated.justification, existing.justification);
  assert.ok(updated.originFacts && (updated.originFacts as Record<string, unknown>).v3, '建立 V3 来源关联');
  assert.ok((updated.originFacts as Record<string, unknown>).v3SuggestedSl, '记录建议 S/L 参考值供界面核对但不应用');
});

test('V3-S3-05：物化后人工修改 description 与追加 controlMethod，后续同步保留人工修改', () => {
  const facts = [
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'CHEMICAL', description: '组胺超标', candidateKey: 'CHEMICAL|chem.histamine',
    }),
    makeFact('s-c1', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_1, candidateKey: 'CHEMICAL|chem.histamine', controlCode: 'CHILL', controlName: '冷链控温', pathwayId: 'growth.general',
    }),
  ];
  const suggestions = [makeSugg('s-haz', 'HAZARD_CANDIDATE'), makeSugg('s-c1', 'CONTROL_RECOMMENDATION')];
  const p1 = runPlan(facts, [], suggestions);
  const synced = applyPlan([], p1);

  // User manually edits description and controlMethod on the row (simulating manual Hazard update).
  synced[0] = {
    ...synced[0],
    description: '人工修订描述：特定鲭科鱼类组胺形成风险',
    controlMethod: '人工控制：原料冰鲜验收把关',
  };
  const p2 = runPlan(facts, synced, suggestions);
  const after = applyPlan(synced, p2);
  assert.equal(after[0].description, '人工修订描述：特定鲭科鱼类组胺形成风险', '人工改过 description 不被系统旧文本覆盖');
  assert.ok(after[0].controlMethod!.includes('人工控制：原料冰鲜验收把关'), '人工 controlMethod 原文保留');
  assert.ok(after[0].controlMethod!.includes('冷链控温'), '尚未写入的新控制措施名称追加');
});

test('V3-S3-06：采纳 SIGNIFICANCE_ASSESSMENT 只写 S/L 与显著性，不改 CCP 管理方式/限值；S/L 后续不采纳也不静默清空人工数据', () => {
  const baseRow = makeHazard({
    id: 'hz-sig', processStepId: STEP_2, type: 'PHYSICAL', description: '金属碎片',
    severity: 'PENDING', likelihood: 'PENDING', managementMode: 'CCP', criticalLimit: 'Fe 1.5mm',
  });
  const sigFact = makeFact('s-sig', 'SIGNIFICANCE_ASSESSMENT', {
    targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', description: '金属碎片', severity: 'HIGH', likelihood: 'POSSIBLE', significance: 'YES',
    justification: '固有严重性 HIGH × 可能性 POSSIBLE → 显著',
  });
  const plan = runPlan([sigFact], [baseRow], [makeSugg('s-sig', 'SIGNIFICANCE_ASSESSMENT')]);
  const updated = applyPlan([baseRow], plan)[0];
  assert.equal(updated.severity, 'HIGH');
  assert.equal(updated.significance, 'YES');
  assert.equal(updated.requiresPreventiveControl, true);
  assert.equal(updated.managementMode, 'CCP');
  assert.equal(updated.criticalLimit, 'Fe 1.5mm');
  assert.equal('managementMode' in plan.updates[0].data, false, '更新字段类型层即排除 managementMode');
  assert.equal('criticalLimit' in plan.updates[0].data, false);

  // Later user defers/rejects the S/L suggestion -> do not silently wipe S/L already applied.
  const rejFact = makeFact('s-sig', 'SIGNIFICANCE_ASSESSMENT', sigFact.value ?? {}, { status: 'REJECTED' });
  const afterReject = runPlan([rejFact], [updated], [makeSugg('s-sig', 'SIGNIFICANCE_ASSESSMENT')]);
  assert.deepEqual(afterReject.updates, []);
  assert.equal(updated.significance, 'YES');
});

test('V3-S3-07：显著性或控制建议目标危害尚未写入草稿时跳过且不单独建危害行', () => {
  const facts = [
    makeFact('s-sig', 'SIGNIFICANCE_ASSESSMENT', {
      targetStepId: STEP_1, candidateKey: 'CHEMICAL|chem.histamine', severity: 'HIGH', likelihood: 'LIKELY', significance: 'YES',
    }),
    makeFact('s-c', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_1, candidateKey: 'CHEMICAL|chem.histamine', controlCode: 'CHILL', controlName: '冷链控温', pathwayId: 'x',
    }),
  ];
  const plan = runPlan(facts, [], [makeSugg('s-sig', 'SIGNIFICANCE_ASSESSMENT'), makeSugg('s-c', 'CONTROL_RECOMMENDATION')]);
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.itemReports.every((r) => r.outcome === 'SKIPPED'), true);
});

test('V3-S3-08：CONTROL_RECOMMENDATION 按 code|pathway 去重合并名称到 controlMethod，绝不写关键限值或分类', () => {
  const existing = makeHazard({
    id: 'hz-c', processStepId: STEP_2, type: 'PHYSICAL', description: '金属碎片',
    candidateKey: undefined, originFacts: { conceptKey: 'PHYSICAL|phys.metal' }, managementMode: 'AUTO',
  } as Partial<MaterializationHazard>);
  const facts = [
    makeFact('s-c-old', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', controlCode: 'METAL', controlName: '金属检测', pathwayId: 'path.metal',
    }),
    makeFact('s-c-new', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_2, candidateKey: 'PHYSICAL|phys.metal', controlCode: 'METAL', controlName: '金属检测', pathwayId: 'path.metal',
    }, { decisionId: 'dec-new' }),
  ];
  const sugg = [makeSugg('s-c-old', 'CONTROL_RECOMMENDATION'), makeSugg('s-c-new', 'CONTROL_RECOMMENDATION')];
  const plan = runPlan(facts, [existing], sugg);
  const updated = applyPlan([existing], plan)[0];
  assert.equal(updated.controlMethod, '金属检测', '相同 code+pathway 只产生一行措施名称');
  assert.equal(updated.criticalLimit, null);
  assert.equal(updated.actionCriterion, null);
  assert.equal(updated.managementMode, 'AUTO');
});

test('V3-S3-09：危害候选改为不采纳时，纯净物化行撤回删除；人工修改过或已有 CCP/限值录入则保留并提示核对', () => {
  const facts = [
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '李斯特菌', candidateKey: 'BIOLOGICAL|bio.listeria',
    }),
  ];
  const sugg = [makeSugg('s-haz', 'HAZARD_CANDIDATE')];
  const initial = applyPlan([], runPlan(facts, [], sugg));
  assert.equal(initial.length, 1);

  // Case A: pristine -> deleted when fact turns REJECTED.
  const rejFact = makeFact('s-haz', 'HAZARD_CANDIDATE', {}, { status: 'REJECTED' });
  const pPristine = runPlan([rejFact], initial, sugg);
  assert.equal(pPristine.deletes.length, 1);
  assert.equal(pPristine.itemReports[0].outcome, 'WITHDRAWN');

  // Case B: user filled criticalLimit / CCP answer -> kept with review note, hazardSources detached.
  const edited = [{ ...initial[0], criticalLimit: '中心温度 ≥ 72℃', ccpQ1CanBeControlledByPrp: false }];
  const pKept = runPlan([rejFact], edited, sugg);
  assert.equal(pKept.deletes.length, 0);
  assert.equal(pKept.itemReports[0].outcome, 'WITHDRAWN_KEPT_FOR_REVIEW');
  const kept = applyPlan(edited, pKept)[0];
  const v3 = (kept.originFacts as Record<string, unknown>).v3 as Record<string, unknown>;
  assert.deepEqual(v3.hazardSources, {});
  assert.ok(Array.isArray(v3.reviewNotes) && (v3.reviewNotes as string[]).length > 0);
  assert.equal(kept.criticalLimit, '中心温度 ≥ 72℃');

  // Manual hazard never linked to V3 is never deleted or touched.
  const manualOnly = makeHazard({ id: 'manual-only', originFacts: null });
  assert.equal(runPlan([rejFact], [manualOnly], sugg).updates.length, 0);
  assert.equal(runPlan([rejFact], [manualOnly], sugg).deletes.length, 0);
});

test('V3-S3-10：决策版本推进（activeDecisionId 变化）或 reset 后目标工序缺失时安全处理不建孤儿危害', () => {
  const facts = [
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: 'step-deleted-by-reset', hazardType: 'BIOLOGICAL', description: '某危害', candidateKey: 'BIOLOGICAL|bio.x',
    }),
  ];
  const orphanPlan = runPlan(facts, [], [makeSugg('s-haz', 'HAZARD_CANDIDATE')]);
  assert.equal(orphanPlan.creates.length, 0);
  assert.equal(orphanPlan.itemReports[0].outcome, 'SKIPPED');

  // Old materialized entry decisionId differs from current fact activeDecisionId -> withdrawn & re-linked with new decisionId.
  const oldFacts = [makeFact('s-haz', 'HAZARD_CANDIDATE', {
    targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '某危害', candidateKey: 'BIOLOGICAL|bio.x',
  }, { decisionId: 'dec-v1' })];
  const synced = applyPlan([], runPlan(oldFacts, [], [makeSugg('s-haz', 'HAZARD_CANDIDATE')]));
  const newFacts = [makeFact('s-haz', 'HAZARD_CANDIDATE', {
    targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '某危害', candidateKey: 'BIOLOGICAL|bio.x',
  }, { decisionId: 'dec-v2' })];
  const p2 = runPlan(newFacts, synced, [makeSugg('s-haz', 'HAZARD_CANDIDATE')]);
  assert.equal(p2.creates.length, 0);
  assert.equal(p2.deletes.length, 0);
  assert.equal(p2.summary.pendingWriteCount, 1);
  const applied2 = applyPlan(synced, p2)[0];
  const v3 = (applied2.originFacts as Record<string, unknown>).v3 as { hazardSources: Record<string, { decisionId: string }> };
  assert.equal(v3.hazardSources['s-haz'].decisionId, 'dec-v2');

});

test('V3-S3-11：草稿一致性检查统计活动建议（排除已替代）并输出同步/被替代/知识过期/缺控制提醒', () => {
  const facts = [
    makeFact('s-old-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '副溶血性弧菌', candidateKey: 'BIOLOGICAL|bio.vp',
    }, { contextExtra: { knowledgeVersion: 'KB-2026.11.1' } }),
  ];
  const suggestions = [
    { suggestionId: 's-old-haz', suggestionType: 'HAZARD_CANDIDATE', derivedStatus: 'ACCEPTED', scope: { type: 'PROCESS_STEP', id: STEP_1 }, supersedesSuggestionId: null },
    { suggestionId: 's-new-haz', suggestionType: 'HAZARD_CANDIDATE', derivedStatus: 'PENDING', scope: { type: 'PROCESS_STEP', id: STEP_1 }, supersedesSuggestionId: 's-old-haz' },
    { suggestionId: 's-gap', suggestionType: 'EVIDENCE_GAP', derivedStatus: 'PENDING', scope: { type: 'PROCESS_STEP', id: STEP_1 }, supersedesSuggestionId: null },
  ];
  const preview = runPlan(facts, [], [makeSugg('s-old-haz', 'HAZARD_CANDIDATE')]);
  const c1 = evaluateDraftConsistency({
    isDraft: true, suggestions, facts, staleFactIds: ['s-old-haz'], materializationPlan: preview, hazards: [], currentKnowledgeVersion: 'KB-2026.12.2',
  });
  assert.equal(c1.suggestionStats.activeSuggestionCount, 2, '被新建议替代的 s-old-haz 不计入活动建议');
  assert.equal(c1.suggestionStats.pendingActiveCount, 2);
  assert.equal(c1.syncState, 'NEEDS_SYNC');
  const codes = c1.issues.map((i) => i.code);
  assert.ok(codes.includes('UNSYNCED_ADOPTED_FACTS'));
  assert.ok(codes.includes('SUPERSEDED_ADOPTED_FACTS'));
  assert.ok(codes.includes('STALE_KNOWLEDGE_ADOPTED_FACTS'));
  assert.ok(codes.includes('PENDING_SUGGESTIONS'));

  // Apply materialization and re-evaluate: IN_SYNC, unsynced warning disappears, PENDING_SL appears.
  const afterHazards = applyPlan([], preview);
  const preview2 = runPlan(facts, afterHazards, [makeSugg('s-old-haz', 'HAZARD_CANDIDATE')]);
  const c2 = evaluateDraftConsistency({
    isDraft: true, suggestions, facts, staleFactIds: ['s-old-haz'], materializationPlan: preview2, hazards: afterHazards, currentKnowledgeVersion: 'KB-2026.12.2',
  });
  assert.equal(c2.syncState, 'IN_SYNC');
  assert.equal(c2.issues.some((i) => i.code === 'UNSYNCED_ADOPTED_FACTS'), false);
  assert.ok(c2.issues.some((i) => i.code === 'PENDING_SL_ON_HAZARDS'));

  // Readonly revision view never claims NEEDS_SYNC or UNSYNCED_ADOPTED_FACTS.
  const c3 = evaluateDraftConsistency({
    isDraft: false, suggestions: [], facts: [], staleFactIds: [], materializationPlan: preview2, hazards: afterHazards, currentKnowledgeVersion: 'KB-2026.12.2',
  });
  assert.equal(c3.syncState, 'READONLY');
  assert.equal(c3.issues.some((i) => i.code === 'UNSYNCED_ADOPTED_FACTS'), false);
});

test('V3-S3-13：链接人工危害（含人工 S/L 与人工 controlMethod）多轮物化与撤回均幂等且不覆盖人工字段', () => {
  const manual = makeHazard({
    id: 'hz-linked', processStepId: STEP_1, type: 'BIOLOGICAL', description: '人工先录危害描述',
    severity: 'SEVERE', likelihood: 'POSSIBLE', significance: 'YES', requiresPreventiveControl: true,
    justification: '人工依据', controlMethod: '人工控制措施A',
    originFacts: { conceptKey: 'BIOLOGICAL|bio.link' },
  });
  const facts = [
    makeFact('hc', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '候选描述不应覆盖人工', candidateKey: 'BIOLOGICAL|bio.link',
    }),
    makeFact('sg', 'SIGNIFICANCE_ASSESSMENT', {
      targetStepId: STEP_1, candidateKey: 'BIOLOGICAL|bio.link', description: '候选描述不应覆盖人工', severity: 'LOW', likelihood: 'RARE', significance: 'NO',
    }),
    makeFact('ct', 'CONTROL_RECOMMENDATION', {
      targetStepId: STEP_1, candidateKey: 'BIOLOGICAL|bio.link', targetHazardDescription: '人工先录危害描述',
      controlCode: 'SANITIZE', controlName: '消毒', pathwayId: 'path.clean',
    }),
  ];
  const s = [makeSugg('hc', 'HAZARD_CANDIDATE'), makeSugg('sg', 'SIGNIFICANCE_ASSESSMENT'), makeSugg('ct', 'CONTROL_RECOMMENDATION')];
  const after1 = applyPlan([manual], runPlan(facts, [manual], s));
  assert.equal(after1[0].description, '人工先录危害描述');
  assert.equal(after1[0].controlMethod, '人工控制措施A；消毒');
  assert.equal(after1[0].severity, 'SEVERE');

  const p2 = runPlan(facts, after1, s);
  assert.equal(p2.summary.pendingWriteCount, 0, JSON.stringify(p2.itemReports));
  const after2 = applyPlan(after1, p2);
  assert.equal(after2[0].controlMethod, '人工控制措施A；消毒');

  // Withdraw control suggestion -> auto line removed, manual line kept, row itself kept.
  const facts2 = facts.map((f) => (f.suggestionId === 'ct' ? { ...f, status: 'REJECTED' } : f));
  const after3 = applyPlan(after2, runPlan(facts2, after2, s));
  assert.equal(after3.length, 1);
  assert.equal(after3[0].controlMethod, '人工控制措施A');
  assert.equal(after3[0].severity, 'SEVERE');
});

test('V3-S3-12：物化规划器不修改输入（深冻结通过）且全部输出零内部复核/批准治理字段', () => {
  const facts = deepFreeze([
    makeFact('s-haz', 'HAZARD_CANDIDATE', {
      targetStepId: STEP_1, hazardType: 'BIOLOGICAL', description: '诺如病毒', candidateKey: 'BIOLOGICAL|bio.noro',
    }),
  ]);
  const suggestions = deepFreeze([makeSugg('s-haz', 'HAZARD_CANDIDATE')]);
  const hazards = deepFreeze([makeHazard()]);
  const plan = planDraftMaterialization({
    facts, suggestions, steps, existingHazards: hazards, currentKnowledgeVersion: 'KB-2026.12.2',
  });
  assert.deepEqual(findForbiddenFieldsDeep(plan, forbiddenGovernanceFields), []);
  assert.equal(JSON.stringify(plan).includes('reviewerId'), false);
  assert.equal(JSON.stringify(plan).includes('approverId'), false);
});
