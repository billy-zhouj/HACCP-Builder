import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisSuggestionSchema,
  forbiddenGovernanceFields,
  getV3EntryContract,
  isKnowledgeStale,
  knowledgeBasisSchema,
} from '../src/domain/plan/suggestionContracts';
import {
  findForbiddenFieldsDeep,
  isKnowledgeVersionFormat,
  isRuleVersionFormat,
  validateKnowledgeVersionFormat,
} from '../src/domain/plan/knowledgeVersion';
import {
  filterVisibleSuggestions,
  summarizeDraftSuggestionValue,
} from '../src/domain/plan/suggestionView';
import { screenPlan } from '../src/modules/professional/professionalEngine';
import {
  applySignificanceSuggestions,
  assessHazardSignificance,
} from '../src/modules/screening/significanceEngine';
import { applyPackagingScreening } from '../src/modules/screening/packagingHazards';
import { applyTeaRouteScreening } from '../src/modules/screening/teaRouteHazards';
import { applySeafoodGuideScreening } from '../src/modules/screening/seafoodGuideHazards';
import { buildStepContexts } from '../src/modules/screening/significanceContext';
import { cfrKnowledgeMeta } from '../src/modules/screening/cfrHaccpRules';
import { cards } from '../src/lib/controlMechanisms';
import { classKeys } from '../src/lib/controlDecisions';
import { matrix } from '../src/lib/controlMatrix';
import { V3_KNOWLEDGE_RELEASE } from '../src/modules/plans/engines/releaseInfo';
import { runProfessionalAnalysis } from '../src/modules/plans/engines/runProfessionalAnalysis';
import { buildHazardCandidateDrafts } from '../src/modules/plans/engines/hazardCandidateEngine';
import {
  assessCandidateSignificanceDraft,
  wrapAssessmentAsSuggestion,
} from '../src/modules/plans/engines/significanceEngine';
import { buildControlSuggestionsForCandidate } from '../src/modules/plans/engines/controlSuggestionEngine';
import type {
  EngineCandidate,
  EngineProduct,
  EngineStepReport,
} from '../src/modules/plans/engines/types';
import type { PlanScreeningReport } from '../src/modules/screening/screeningService';
import {
  assignSupersedesIds,
  resolveSupersedesSuggestionId,
} from '../src/modules/plans/suggestionSupersede';

const KV = V3_KNOWLEDGE_RELEASE.knowledgeVersion;
const RV = V3_KNOWLEDGE_RELEASE.ruleVersion;

function salmonProduct(): EngineProduct {
  return {
    id: 'p-salmon',
    name: '冷冻三文鱼排',
    foodCategory: null,
    foodSubcategory: null,
    packagingType: '真空包装',
    intendedUse: '熟制后食用',
    intendedConsumer: '一般人群',
    shelfLifeAndStorage: '-18℃冷冻 12 个月',
    qualityContext: { scope: { market: '美国市场', activity: '生产加工', regime: 'FDA123', asOf: '2026-12-01', basis: '' } },
    ingredients: [{ id: 'm1', name: '三文鱼', isAllergen: true, allergenType: '鱼' }],
    processSteps: [
      { id: 's1', name: '原料验收', order: 1, hazards: [] },
      { id: 's2', name: '冷藏解冻', order: 2, hazards: [] },
      { id: 's3', name: '真空包装', order: 3, hazards: [] },
      { id: 's4', name: '金属检测', order: 4, hazards: [] },
    ],
  };
}

function genericFlourProduct(): EngineProduct {
  return {
    id: 'p-flour',
    name: '小麦粉',
    foodCategory: null,
    foodSubcategory: null,
    intendedUse: '加工后熟制食用',
    intendedConsumer: '一般人群',
    shelfLifeAndStorage: '阴凉干燥 12 个月',
    qualityContext: null,
    ingredients: [{ id: 'm1', name: '小麦', isAllergen: true, allergenType: '麸质' }],
    processSteps: [
      { id: 'w1', name: '原料验收', order: 1, hazards: [] },
      { id: 'w2', name: '包装', order: 2, hazards: [] },
    ],
  };
}

function screeningReportFor(product: EngineProduct): PlanScreeningReport {
  const base = screenPlan([product as never])[0];
  const withPack = applyPackagingScreening(base, product as never);
  const withTea = applyTeaRouteScreening(withPack, product as never);
  const withSig = applySignificanceSuggestions(withTea, product as never);
  return applySeafoodGuideScreening(withSig, product as never).report as unknown as PlanScreeningReport;
}

function assertAllDraftsValid(drafts: ReturnType<typeof runProfessionalAnalysis>) {
  assert.ok(drafts.length > 0, '预期引擎至少产出一条建议');
  const logicalKeys = new Set<string>();
  for (const d of drafts) {
    const full = {
      ...d,
      suggestionId: 'sug-test',
      planId: 'plan-test',
      revisionId: 'rev-test',
      generatedAt: new Date().toISOString(),
    };
    const parsed = analysisSuggestionSchema.safeParse(full);
    assert.equal(parsed.success, true, `建议未通过 schema：${parsed.success ? '' : JSON.stringify(parsed.error.issues[0])}`);
    assert.ok(analysisSuggestionSchema.safeParse({ ...full, reviewerId: 'x' }).success === false);
    assert.deepEqual(findForbiddenFieldsDeep(d, forbiddenGovernanceFields), [], '建议嵌套字段不得含治理字段');
    assert.equal(isKnowledgeVersionFormat(d.knowledgeVersion), true);
    assert.equal(isRuleVersionFormat(d.ruleVersion), true);
    const lk = (d.inputFacts as Record<string, unknown>).logicalKey;
    assert.equal(typeof lk, 'string');
    assert.equal(logicalKeys.has(lk as string), false, `同一批次内 logicalKey 必须唯一：${lk}`);
    logicalKeys.add(lk as string);
    assert.ok(d.basis.length >= 1 && d.basis.length <= 30);
    for (const b of d.basis) assert.equal(knowledgeBasisSchema.safeParse(b).success, true);
    assert.ok(d.limitations.length >= 1);
  }
}

test('V3-S2-01: 知识版本格式统一校验：KB-YYYY.MM.N 与语义化 x.y.z', () => {
  assert.equal(isKnowledgeVersionFormat('KB-2026.12.2'), true);
  assert.equal(isKnowledgeVersionFormat('KB-2026.1.2'), false);
  assert.equal(isKnowledgeVersionFormat('KB-2026.13.2'), false);
  assert.equal(isKnowledgeVersionFormat('KB-2026.12.0'), false);
  assert.equal(isKnowledgeVersionFormat('KB-HACK'), false);
  assert.equal(isRuleVersionFormat('3.2.0'), true);
  assert.equal(isRuleVersionFormat('3.2'), false);
  assert.equal(isRuleVersionFormat('3.2.0.1'), false);
  assert.equal(validateKnowledgeVersionFormat({ knowledgeVersion: KV, ruleVersion: RV }).ok, true);
  assert.equal(validateKnowledgeVersionFormat({ knowledgeVersion: 'bad', ruleVersion: '3.2.0' }).ok, false);
});

test('V3-S2-02: 当前知识发布清单组件版本与打包知识一致，isKnowledgeStale 提示准确', () => {
  assert.equal(V3_KNOWLEDGE_RELEASE.components.cfrHaccpKnowledge, cfrKnowledgeMeta.version);
  assert.ok(V3_KNOWLEDGE_RELEASE.components.seafoodGuidePdfSha256.length === 64);
  assert.equal(isKnowledgeStale({ knowledgeVersion: KV }, KV), false);
  assert.equal(isKnowledgeStale({ knowledgeVersion: 'KB-2026.11.9' }, KV), true);
});

test('V3-S2-03: runProfessionalAnalysis 输出全部满足 V3 契约、嵌套无治理字段且 logicalKey 唯一', () => {
  const p = salmonProduct();
  const drafts = runProfessionalAnalysis({
    report: screeningReportFor(p),
    product: p,
    entryMode: 'CREATE',
    knowledgeVersion: KV,
    ruleVersion: RV,
  });
  assertAllDraftsValid(drafts);
  const contract = getV3EntryContract('CREATE')!;
  for (const d of drafts) assert.ok(contract.sharedSuggestionTypes.includes(d.suggestionType));
  assert.equal(drafts.some((d) => (d.suggestionType as string) === 'CHANGE_IMPACT'), false);
});

test('V3-S2-04: 水产品指南候选写明非约束性参考性质与出处、不预填 S/L，默认不生成其分级建议', () => {
  const p = salmonProduct();
  const report = screeningReportFor(p);
  const drafts = runProfessionalAnalysis({ report, product: p, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV });
  assertAllDraftsValid(drafts);

  const guideCandidates = drafts.filter(
    (d) => d.suggestionType === 'HAZARD_CANDIDATE' && d.result.sourceKind === 'FDA_SEAFOOD_GUIDE_2022',
  );
  assert.ok(guideCandidates.length >= 3, '三文鱼产品应有来自指南表 3-2/3-4 的候选');
  for (const d of guideCandidates) {
    assert.equal(d.result.isNonBindingGuidelineReference, true);
    assert.equal(d.result.relatedSignificanceLogicalKey, null);
    assert.ok(d.basis.some((b) => b.sourceType === 'GUIDELINE' && b.title.includes('FDA') && b.title.includes('2022')));
    assert.ok(d.limitations.some((l) => l.includes('非约束性') && l.includes('21 CFR 123')));
    assert.ok(d.limitations.some((l) => l.includes('不提供本企业特定步骤的 S/L 分值') || l.includes('不附带预填 S/L')));
    // Guide-only candidate must NOT get a default SIGNIFICANCE_ASSESSMENT card.
    assert.equal(
      drafts.some(
        (s) => s.suggestionType === 'SIGNIFICANCE_ASSESSMENT' && s.result.candidateKey === d.result.candidateKey,
      ),
      false,
      '指南参考候选不应自动附送 S/L 分级建议',
    );
  }

  // Explicit live significance evaluation still works via assessHazardSignificance wrapper.
  const firstStep = p.processSteps[0];
  const firstCand = report.steps.find((s) => s.stepId === firstStep.id)!.candidates[0] as EngineCandidate;
  const live = assessCandidateSignificanceDraft({
    candidate: firstCand,
    product: p,
    stepId: firstStep.id,
    stepName: firstStep.name,
    entryMode: 'CREATE',
    knowledgeVersion: KV,
    ruleVersion: RV,
  });
  assert.ok(analysisSuggestionSchema.safeParse({ ...live, suggestionId: 'x', planId: 'p', revisionId: 'r', generatedAt: new Date().toISOString() }).success);
});

test('V3-S2-05: 非水产品产品的候选与建议不携带水产品指南标记', () => {
  const p = genericFlourProduct();
  const report = screeningReportFor(p);
  const drafts = runProfessionalAnalysis({ report, product: p, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV });
  assertAllDraftsValid(drafts);
  assert.equal(drafts.some((d) => d.inputFacts.sourceKind === 'FDA_SEAFOOD_GUIDE_2022'), false);
  assert.equal(drafts.some((d) => d.suggestionType === 'HAZARD_CANDIDATE' && d.basis.some((b) => b.code === 'FDA-SEAFOOD-GUIDE-2022')), false);
});

test('V3-S2-06: significanceEngine 收敛包装保留 assessHazardSignificance 原结果并补齐限制与缺证', () => {
  const p = salmonProduct();
  const step = p.processSteps[1];
  const ctx = buildStepContexts(p).get(step.id)!;
  const raw = assessHazardSignificance({ type: 'BIOLOGICAL', description: '致病菌生长繁殖(时间温度失控)' }, ctx, []);
  const draft = wrapAssessmentAsSuggestion({
    assessment: raw,
    candidate: { key: 'BIOLOGICAL|test-growth', type: 'BIOLOGICAL', description: '致病菌生长繁殖(时间温度失控)' },
    product: p,
    stepId: step.id,
    stepName: step.name,
    entryMode: 'CREATE',
    knowledgeVersion: KV,
    ruleVersion: RV,
    sourceMode: 'LIVE_ASSESS_HAZARD_SIGNIFICANCE',
  });
  assert.equal(draft.result.severity, raw.severity);
  assert.equal(draft.result.likelihood, raw.likelihood);
  assert.equal(draft.result.significance, raw.significance);
  assert.equal(draft.result.controlLocation, raw.controlLocation);
  assert.ok(draft.limitations.some((l) => l.includes('未预扣下游')));
  assert.ok(draft.limitations.some((l) => l.includes('分类')));
  assert.ok(draft.missingFacts.length >= 3);
  assert.ok(analysisSuggestionSchema.safeParse({ ...draft, suggestionId: 's', planId: 'p', revisionId: 'r', generatedAt: new Date().toISOString() }).success);
});

test('V3-S2-07: controlSuggestionEngine 桥接 matchControl/cards/basisDecision/classDecision，NEED_LINK 按既有措施精确判断', () => {
  const p = salmonProduct();
  const step = p.processSteps[3]; // 金属检测 (empty hazards -> no REJECT)
  const cand: EngineCandidate = {
    key: 'PHYSICAL|text:金属异物残留(另核检测能力、剔除和失效处置)',
    type: 'PHYSICAL',
    description: '金属异物残留（另核检测能力、剔除和失效处置）',
    basis: ['内部初筛规则'],
    materialIds: [],
    existing: false,
  };
  const cards1 = buildControlSuggestionsForCandidate({
    candidate: cand, product: p, step, stepName: step.name, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV, maxCodesPerHazard: 5,
  }).filter((d) => d.suggestionType === 'CONTROL_RECOMMENDATION');
  assert.ok(cards1.length >= 2);
  const metal1 = cards1.find((d) => d.result.controlCode === 'METAL')!;
  assert.ok(metal1, '金属检测步骤应包含 METAL 控制建议');
  assert.equal(metal1.result.matchStatus, 'NEED_LINK');
  assert.equal(metal1.result.limit, cards.METAL[3]);
  assert.equal(metal1.result.reviewLocator, cards.METAL[4]);
  assert.equal(metal1.result.managementClassHint, 'PENDING_CLASSIFICATION');
  const classCheck = metal1.result.classificationCheck as { missing: string[]; missingLabels: string[] };
  assert.deepEqual(classCheck.missing, [...classKeys]);
  assert.equal(classCheck.missingLabels.length, classKeys.length);
  const basisCheck = metal1.result.basisCheck as { state: string; missing: string[] };
  assert.equal(basisCheck.state, 'UNKNOWN');
  assert.equal(basisCheck.missing.length, 6);
  assert.ok(metal1.limitations.some((l) => l.includes('不是该标准强制规定') || l.includes('复核提示')));
  assert.ok(cards1.every((d) => matrix.some((m) => m.hazard === d.result.matrixHazard && m.pathway === d.result.pathwayId && m.code === d.result.controlCode)));

  // When the step already has REJECT ("异常品剔除"), METAL no longer needs link.
  const stepWithReject = {
    ...step,
    hazards: [{ id: 'h1', type: 'PHYSICAL', description: '已有异物控制', controlMethod: '异常品剔除' }],
  };
  const cards2 = buildControlSuggestionsForCandidate({
    candidate: cand, product: p, step: stepWithReject, stepName: step.name, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV, maxCodesPerHazard: 5,
  });
  const metal2 = cards2.find((d) => d.result.controlCode === 'METAL')!;
  assert.equal(metal2.result.matchStatus, 'CANDIDATE');
  assertAllDraftsValid(cards2);
});

test('V3-S2-08: 控制矩阵未收录精确映射的危害不硬套措施，产出合规 EVIDENCE_GAP', () => {
  const p = salmonProduct();
  const step = p.processSteps[0];
  const unmapped: EngineCandidate = {
    key: 'CHEMICAL|id:chem.ctx',
    type: 'CHEMICAL',
    description: '西加毒素',
    basis: ['FDA 水产品指南 2022 · 表3-2 PDF 第 40 页'],
    materialIds: [],
    existing: false,
    assessment: undefined,
  };
  const drafts = buildControlSuggestionsForCandidate({
    candidate: unmapped, product: p, step, stepName: step.name, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV,
  });
  assert.equal(drafts.filter((d) => d.suggestionType === 'CONTROL_RECOMMENDATION').length, 0);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].suggestionType, 'EVIDENCE_GAP');
  assert.equal(drafts[0].result.gapType, 'CONTROL_MATRIX_UNMAPPED');
  assert.ok(drafts[0].limitations.some((l) => l.includes('不等于该危害不存在或不需要控制')));
  assertAllDraftsValid(drafts);
});

test('V3-S2-09: 过敏原候选途径桥接到标识/交叉接触类途径，不混入无关杀菌途径', () => {
  const p = salmonProduct();
  const step = p.processSteps[0];
  const allergenCand: EngineCandidate = {
    key: 'CHEMICAL|text:过敏原交叉接触:鱼(来自原料「三文鱼」)',
    type: 'CHEMICAL',
    description: '过敏原交叉接触:鱼(来自原料「三文鱼」)',
    basis: ['过敏原索引'],
    materialIds: [],
    existing: false,
  };
  const drafts = buildControlSuggestionsForCandidate({
    candidate: allergenCand, product: p, step, stepName: step.name, entryMode: 'CREATE', knowledgeVersion: KV, ruleVersion: RV,
  });
  assert.ok(drafts.length > 0);
  for (const d of drafts) {
    if (d.suggestionType !== 'CONTROL_RECOMMENDATION') continue;
    assert.ok(String(d.result.pathwayId).startsWith('allergen.'), `过敏原途径不应是 ${d.result.pathwayId}`);
    assert.equal(d.result.pathwayId, 'allergen.contact');
  }
  assertAllDraftsValid(drafts);
});

test('V3-S2-10: 审核/修订入口若调用同一引擎，亦只输出其入口契约允许的建议类型', () => {
  const p = genericFlourProduct();
  const report = screeningReportFor(p);
  for (const mode of ['REVIEW', 'UPDATE'] as const) {
    const allowed = getV3EntryContract(mode)!.sharedSuggestionTypes;
    const drafts = runProfessionalAnalysis({ report, product: p, entryMode: mode, knowledgeVersion: KV, ruleVersion: RV });
    assertAllDraftsValid(drafts);
    assert.ok(drafts.every((d) => allowed.includes(d.suggestionType)));
  }
});

test('V3-S2-11: 重新分析 supersedes 规则：同草稿优先最新，跨草稿取历史最新，键不冲突', () => {
  const rows = [
    { id: 'old-rev-r1', revisionId: 'rev-old', inputFacts: { logicalKey: 'L1' }, createdAt: '2026-12-20T00:00:00.000Z' },
    { id: 'newer-rev-r2', revisionId: 'rev-old', inputFacts: { logicalKey: 'L1' }, createdAt: '2026-12-21T00:00:00.000Z' },
    { id: 'cur-1', revisionId: 'rev-cur', inputFacts: { logicalKey: 'L2' }, createdAt: '2026-12-25T00:00:00.000Z' },
    { id: 'cur-2', revisionId: 'rev-cur', inputFacts: { logicalKey: 'L2' }, createdAt: '2026-12-26T00:00:00.000Z' },
    { id: 'noise', revisionId: 'rev-cur', inputFacts: {}, createdAt: '2026-12-27T00:00:00.000Z' },
  ];
  assert.equal(resolveSupersedesSuggestionId('L1', 'rev-cur', rows), 'newer-rev-r2');
  assert.equal(resolveSupersedesSuggestionId('L2', 'rev-cur', rows), 'cur-2');
  assert.equal(resolveSupersedesSuggestionId('L-NONE', 'rev-cur', rows), null);

  const drafts = [
    { inputFacts: { logicalKey: 'L1' }, suggestionType: 'HAZARD_CANDIDATE' as const },
    { inputFacts: { logicalKey: 'L2' }, suggestionType: 'HAZARD_CANDIDATE' as const },
    { inputFacts: { logicalKey: 'L3' }, suggestionType: 'HAZARD_CANDIDATE' as const },
  ];
  const out = assignSupersedesIds(drafts, 'rev-cur', rows);
  assert.deepEqual(out.map((o) => o.supersedesSuggestionId), ['newer-rev-r2', 'cur-2', null]);
});

test('V3-S2-12: 前端视图过滤正确隐藏被替代建议，且草稿摘要函数输出可读', () => {
  const mk = (id: string, sup: string | null, status = 'PENDING') => ({
    suggestionId: id,
    supersedesSuggestionId: sup,
    derivedStatus: status,
    suggestionType: 'HAZARD_CANDIDATE',
    scope: { type: 'PROCESS_STEP', id: 'st1' },
    result: { candidateKey: `KEY-${id}`, description: `危害${id}`, targetStepName: '验收', hazardType: 'BIOLOGICAL', kind: 'HAZARD_CANDIDATE' },
  });
  const rows = [mk('s1', null, 'ACCEPTED'), mk('s2', 's1'), mk('s3', null, 'REJECTED')];
  const def = filterVisibleSuggestions(rows);
  assert.deepEqual(def.visible.map((v) => v.suggestionId), ['s2', 's3']);
  assert.equal(def.activeCount, 2);
  assert.equal(def.supersededCount, 1);
  const withHist = filterVisibleSuggestions(rows, { showSuperseded: true, statusFilter: 'ACCEPTED' });
  assert.deepEqual(withHist.visible.map((v) => v.suggestionId), ['s1']);
  const byCand = filterVisibleSuggestions(rows, { candidateKey: 'KEY-s3' });
  assert.deepEqual(byCand.visible.map((v) => v.suggestionId), ['s3']);

  assert.ok(summarizeDraftSuggestionValue(rows[0].result).includes('危害s1'));
  assert.ok(summarizeDraftSuggestionValue({ kind: 'CONTROL_RECOMMENDATION', controlName: '金属检测', controlCode: 'METAL', targetHazardDescription: '金属异物' }).includes('METAL'));
  assert.equal(buildHazardCandidateDrafts.length > 0, true);
});
