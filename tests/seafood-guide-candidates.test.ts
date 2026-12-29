import test from 'node:test';
import assert from 'node:assert/strict';
import { seafood, seafoodIndex } from '../src/lib/seafoodGuide';
import {
  applySeafoodGuideScreening,
  matchSeafoodGuide,
  seafoodGuideSourceMeta,
  SEAFOOD_GUIDE_PROFILE_ID,
  type SeafoodGuideProductInput,
} from '../src/modules/screening/seafoodGuideHazards';
import { resolveCandidateAccept } from '../src/modules/screening/candidateAccept';
import type { SuggestedAssessment } from '../src/modules/screening/significanceEngine';

type MockHazard = { id: string; type: string; description: string; originFacts?: unknown };
type MockCandidate = {
  key: string;
  type: string;
  description: string;
  basis: string[];
  materialIds: string[];
  existing: boolean;
  assessment?: SuggestedAssessment;
};

function makeProduct(over: Partial<SeafoodGuideProductInput> = {}) {
  const base: SeafoodGuideProductInput = {
    name: '冷冻三文鱼柳',
    foodCategory: '09',
    foodSubcategory: '09.02',
    packagingType: '真空袋装',
    ingredients: [{ id: 'ing1', name: '三文鱼' }],
    processSteps: [
      { id: 's-recv', order: 1, name: '三文鱼验收', hazards: [] },
      { id: 's-thaw', order: 2, name: '冷藏解冻', hazards: [] },
      { id: 's-metal', order: 3, name: '金属检测', hazards: [] },
      { id: 's-pack', order: 4, name: '真空包装', hazards: [] },
    ],
  };
  const merged = { ...base, ...over };
  merged.processSteps = (over.processSteps ?? base.processSteps).map((s) => ({ hazards: [], ...s }));
  return merged;
}

function mockReport(p: SeafoodGuideProductInput) {
  return {
    productId: 'p1',
    steps: p.processSteps.map((s) => ({ stepId: s.id, questions: [] as string[], candidates: [] as MockCandidate[] })),
  };
}

function guideCandidates(report: { steps: Array<{ candidates: MockCandidate[] }> }): MockCandidate[] {
  return report.steps.flatMap((s) => s.candidates).filter((c) => c.basis.some((b) => b.includes('FDA 水产品指南')));
}

test('水产品指南出处元数据与库内锁定原件一致，明确非约束性参考性质', () => {
  assert.equal(seafoodGuideSourceMeta.sha256, seafood.sha256);
  assert.equal(seafoodGuideSourceMeta.originalName, seafood.originalName);
  assert.match(seafoodGuideSourceMeta.title, /June 2022/);
  assert.match(seafoodGuideSourceMeta.disclaimer, /非约束性/);
  assert.match(seafoodGuideSourceMeta.disclaimer, /不是 21 CFR 123 法规正文/);
  assert.equal(seafoodGuideSourceMeta.profileId, SEAFOOD_GUIDE_PROFILE_ID);
});

test('非水产品不触发指南候选，报告候选与 profile.relevant 保持不变', () => {
  const tea = makeProduct({
    name: '抹茶粉',
    foodCategory: '19',
    foodSubcategory: null,
    packagingType: '铝箔袋',
    ingredients: [{ id: 't1', name: '碾茶' }],
    processSteps: [{ id: 't-recv', order: 1, name: '碾茶验收', hazards: [] }],
  });
  const before = mockReport(tea);
  const res = applySeafoodGuideScreening(before, tea);
  assert.equal(res.profiles.length, 1);
  assert.equal(res.profiles[0].id, SEAFOOD_GUIDE_PROFILE_ID);
  assert.equal(res.profiles[0].relevant, false);
  assert.equal(res.report, before);
  assert.deepEqual(res.report.steps[0].candidates, []);
  assert.equal(guideCandidates(res.report).length, 0);
});

test('表3-2 物种候选只挂验收类工序、写明出处/页码/非约束性质且不预填 S/L', () => {
  const p = makeProduct();
  const data = seafoodIndex();
  const validRowIds = new Set(data.matrix.map((r) => r.id));
  void validRowIds;
  const res = applySeafoodGuideScreening(mockReport(p), p);
  assert.equal(res.profiles[0].relevant, true);
  assert.ok(res.profiles[0].checks.some((c) => c.includes('非约束性参考') || c.includes('非约束性')));

  const stepOf = (id: string) => res.report.steps.find((s) => s.stepId === id)!;
  const recvGuide = stepOf('s-recv').candidates.filter((c) => c.basis.some((b) => b.includes('表3-2')));
  assert.ok(recvGuide.length >= 3, `expected species guide candidates on receiving, got ${recvGuide.length}`);
  assert.ok(recvGuide.some((c) => c.description === '寄生虫'));
  assert.ok(recvGuide.some((c) => c.description === '环境化学污染物'));

  // Metal detection step should not receive species aquaculture/parasite candidates;
  // it receives Table 3-4 metal candidate instead.
  const metalGuide = stepOf('s-metal').candidates.filter((c) => c.basis.some((b) => b.includes('FDA 水产品指南')));
  assert.ok(metalGuide.some((c) => c.description === '金属异物'));
  assert.ok(!metalGuide.some((c) => c.description === '水产养殖用药相关危害'));
  assert.ok(!metalGuide.some((c) => c.description === '寄生虫'));

  for (const c of guideCandidates(res.report)) {
    assert.equal(c.assessment, undefined, `guide candidate ${c.description} must not carry assessment`);
    assert.ok(c.key && c.key.length > 0);
    assert.match(c.basis[0], /FDA Fish and Fishery Products Hazards and Controls Guidance, June 2022/);
    assert.match(c.basis[0], /SeafoodHazardsGuide-CompleteDocument-June2022\.pdf/);
    assert.match(c.basis[0], /SHA-256/);
    assert.match(c.basis[0], /非约束性/);
    assert.ok(c.basis.some((b) => /匹配依据：/.test(b) && /PDF 第 \d+/.test(b)), `missing page citation on ${c.description}`);
  }

  // Table 3-2 note 17 harvest-water pathogen question is asked, not invented as a mark.
  assert.ok(stepOf('s-recv').questions.some((q) => q.includes('脚注 17') || q.includes('表题注17')));
});

test('表3-4 包装方式区分低氧与非低氧，并在包装方式缺省时给出确认提示', () => {
  const lowO2 = makeProduct({ packagingType: '真空袋装' });
  const rLow = applySeafoodGuideScreening(mockReport(lowO2), lowO2);
  const packLow = rLow.report.steps.find((s) => s.stepId === 's-pack')!;
  assert.ok(packLow.candidates.some((c) => c.description === '肉毒毒素' && c.basis.some((b) => b.includes('表3-4'))));

  const nonLow = makeProduct({ name: '冷冻罗非鱼片', packagingType: '普通PE袋', ingredients: [{ id: 'i2', name: '罗非鱼' }] });
  const rNon = applySeafoodGuideScreening(mockReport(nonLow), nonLow);
  const packNon = rNon.report.steps.find((s) => s.stepId === 's-pack')!;
  assert.ok(!packNon.candidates.some((c) => c.description === '肉毒毒素' && c.basis.some((b) => b.includes('表3-4'))));

  const noPackInfo = makeProduct({
    packagingType: null,
    processSteps: [
      { id: 'np1', order: 1, name: '原料验收', hazards: [] },
      { id: 'np2', order: 2, name: '装箱', hazards: [] },
    ],
  });
  const rNo = applySeafoodGuideScreening(mockReport(noPackInfo), noPackInfo);
  assert.ok(rNo.report.steps.some((s) => s.questions.some((q) => q.includes('包装类型暂按“非低氧包装”'))));
});

test('官方毒素代码 CFP 映射到西加毒素并保留原表缩写说明', () => {
  const amber = makeProduct({
    name: '鰤鱼（油甘鱼）',
    packagingType: null,
    ingredients: [{ id: 'i3', name: '鰤鱼' }],
    processSteps: [{ id: 'a1', order: 1, name: '原料验收', hazards: [] }],
  });
  const m = matchSeafoodGuide(amber);
  assert.ok(m.speciesGroups.some((g) => g.key === 'amberjack'));
  const res = applySeafoodGuideScreening(mockReport(amber), amber);
  const cig = res.report.steps[0].candidates.find((c) => c.key === 'CHEMICAL|id:chem.ctx');
  assert.ok(cig, 'expected specific ciguatoxin candidate from CFP token');
  assert.equal(cig.description, '西加毒素');
  assert.ok(cig.basis.some((b) => b.includes('CFP') && b.includes('Ciguatera Fish Poisoning')));
});

test('无独立验收工序时暂挂首步并在 basis 与问题中说明；既有危害设置 existing 标记', () => {
  const p = makeProduct({
    name: '三文鱼刺身原料',
    packagingType: null,
    processSteps: [
      {
        id: 'f1', order: 1, name: '切片分切', hazards: [
          { type: 'BIOLOGICAL', description: '寄生虫', originFacts: { conceptKey: 'BIOLOGICAL|id:bio.parasite' } },
        ],
      },
      { id: 'f2', order: 2, name: '装盘', hazards: [] },
    ],
  });
  const res = applySeafoodGuideScreening(mockReport(p), p);
  const first = res.report.steps[0];
  const para = first.candidates.find((c) => c.key === 'BIOLOGICAL|id:bio.parasite');
  assert.ok(para);
  assert.equal(para.existing, true);
  assert.ok(para.basis.some((b) => b.includes('未识别到独立原料验收工序')));
  assert.ok(first.questions.some((q) => q.includes('暂挂在首道工序')));
});

test('与既有同概念候选合并 basis 而不重复建卡，且保留原候选 assessment', () => {
  const p = makeProduct();
  const rep = mockReport(p);
  const existingKey = 'CHEMICAL|id:chem.environment';
  const syntheticAssessment = { engineVersion: 'SIG.M2', significance: 'NO' } as unknown as SuggestedAssessment;
  rep.steps[0].candidates.push({
    key: existingKey,
    type: 'CHEMICAL',
    description: '环境化学污染物',
    basis: ['原有规则依据'],
    materialIds: [],
    existing: false,
    assessment: syntheticAssessment,
  });
  const res = applySeafoodGuideScreening(rep, p);
  const matching = res.report.steps[0].candidates.filter((c) => c.key === existingKey);
  assert.equal(matching.length, 1, 'must not create duplicate candidate with same concept key');
  assert.equal(matching[0].basis[0], '原有规则依据');
  assert.ok(matching[0].basis.some((b) => b.includes('FDA 水产品指南')));
  assert.deepEqual(matching[0].assessment, syntheticAssessment);
});

test('表3-3 无脊椎动物候选接入、resolveCandidateAccept 采纳与幂等回执闭环', () => {
  const shrimp = makeProduct({
    name: '南美白对虾虾仁',
    packagingType: 'PE袋',
    ingredients: [{ id: 'sh1', name: '南美白对虾' }],
    processSteps: [{ id: 'r1', order: 1, name: '原料验收', hazards: [] }],
  });
  const res = applySeafoodGuideScreening(mockReport(shrimp), shrimp);
  const cands = res.report.steps[0].candidates.filter((c) => c.basis.some((b) => b.includes('表3-3')));
  assert.ok(cands.some((c) => c.description === '水产养殖用药相关危害'));

  const target = cands[0];
  const adopt1 = resolveCandidateAccept(
    res.report.steps[0].candidates,
    { type: target.type, description: target.description, candidateKey: target.key },
    [],
  );
  assert.equal(adopt1.kind, 'create');
  if (adopt1.kind === 'create') {
    assert.equal(adopt1.conceptKey, target.key);
    assert.ok(adopt1.candidate.basis.join('\n').includes('非约束性'));
    assert.ok(adopt1.candidate.basis.join('\n').includes('PDF 第'));
    const storedHazards: MockHazard[] = [{
      id: 'h1',
      type: adopt1.candidate.type,
      description: adopt1.candidate.description,
      originFacts: { conceptKey: adopt1.conceptKey, sources: adopt1.candidate.basis },
    }];
    const adopt2 = resolveCandidateAccept(res.report.steps[0].candidates, { candidateKey: target.key }, storedHazards);
    assert.equal(adopt2.kind, 'existing');
  }
});
