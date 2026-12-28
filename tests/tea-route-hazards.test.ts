import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTeaRouteScreening } from '../src/modules/screening/teaRouteHazards';
import { applyPackagingScreening } from '../src/modules/screening/packagingHazards';
import { candidateConceptKey, hazardConceptKey } from '../src/modules/screening/hazardConcept';
import { resolveCandidateAccept } from '../src/modules/screening/candidateAccept';
import { quality, validLinks } from '../src/modules/screening/qualityContext';
import { screenPlan } from '../src/modules/professional/professionalEngine';
import type { HazardTypeKey } from '../src/domain/hazard/hazardLibrary';

type HazardSeed = { type: string; description: string; originFacts?: unknown };

function buildDualRouteProduct() {
  // 21-step dual-route flow: steps 1..10 fresh-leaf line, step 11 purchased
  // tencha receiving branch, step 12 merge at 碾茶碎切.
  const names = [
    '原料、包材验收', // combined raw-material + inner-pack receiving; route.inputs binds 茶鲜叶
    '贮青', '切叶', '蒸汽杀青', '冷却除湿', '初烘', '梗叶分离（除梗）', '复烘', '茎叶分离（除茎）', '碾茶储存',
    '碾茶验收', '碾茶碎切', '风选', '色选', '气流灭菌', '磨粉', '筛分', '金属检测', '定量包装', '装箱', '入库',
  ];
  const ingredients = [
    { id: 'ing-fresh', name: '茶鲜叶', isAllergen: false },
    { id: 'ing-tencha', name: '碾茶', isAllergen: false },
  ];
  const steps = names.map((name, i) => ({
    id: `s-${i + 1}`,
    name,
    order: i + 1,
    hazards: (name === '原料、包材验收'
      ? [
          { type: 'BIOLOGICAL', description: '沙门氏菌' },
          { type: 'CHEMICAL', description: '茶叶原料农药残留' },
          { type: 'CHEMICAL', description: '原料中的重金属污染' },
        ]
      : []) as HazardSeed[],
  }));

  const routes = steps.map((s, idx) => {
    let previous: string[] = idx > 0 ? [`s-${idx}`] : [];
    let inputs: string[] = [];
    if (s.name === '原料、包材验收') { previous = []; inputs = ['ing-fresh']; }
    if (s.name === '碾茶验收') { previous = []; inputs = ['ing-tencha']; }
    if (s.name === '碾茶碎切') previous = ['s-10', 's-11']; // merge 碾茶储存 + 碾茶验收
    return { step: s.id, inputs, previous, rework: [], line: '', equipment: '' };
  });
  const qualityContext = { routes, evidence: [], use: '即食' as const };
  const prod = {
    id: 'prod-tea',
    name: '抹茶粉',
    foodCategory: '14.0',
    foodSubcategory: '14.06',
    packagingType: '食品级复合膜袋/卷膜；食品级金属罐（马口铁罐）',
    intendedUse: '直接冲泡饮用',
    qualityContext,
    ingredients,
    processSteps: steps,
  };
  return prod;
}

type TestCandidate = { key?: string; type: string; description: string; basis: string[]; materialIds: string[]; existing: boolean };
type TestStepReport = { stepId: string; questions: string[]; candidates: TestCandidate[] };
function runScreening(prod: ReturnType<typeof buildDualRouteProduct>): { steps: TestStepReport[] } {
  const base = screenPlan([prod as any])[0];
  // Simulate semantic override mapping 原料、包材验收 -> 收货（原料接收）:
  // base candidates before post-passes (pesticide + heavy metals + low-moisture
  // salmonella concept-linked to stored 沙门氏菌).
  const s1 = base.steps.find((s) => s.stepId === 's-1')!;
  const mk = (type: HazardTypeKey, description: string) => ({
    type, description, key: candidateConceptKey(type, description),
    basis: ['模拟语义基础筛选'], materialIds: [], existing: false,
  });
  s1.candidates.push(
    mk('CHEMICAL', '茶叶原料农药残留'),
    mk('CHEMICAL', '原料中的重金属污染'),
    mk('BIOLOGICAL', '低水分原料中的沙门氏菌污染'),
  );
  const withPack = applyPackagingScreening(base as any, prod as any);
  return applyTeaRouteScreening(withPack, prod) as unknown as { steps: TestStepReport[] };
}

test('qualityContext dual-route DAG passes official schema and validLinks (acyclic merge)', () => {
  const prod = buildDualRouteProduct();
  const q = quality(prod.qualityContext);
  assert.equal(q.routes.length, 21);
  assert.equal(q.use, '即食');
  assert.ok(validLinks(q, prod as any), 'validLinks should accept two roots merging at 碾茶碎切');
});

test('fresh-leaf receiving bound via route.inputs gets physical foreign body and drops tencha noise, keeps packaging', () => {
  const prod = buildDualRouteProduct();
  const report = runScreening(prod);
  const st = report.steps.find((s) => s.stepId === 's-1')!;
  const descs = st.candidates.map((c) => c.description);

  assert.ok(descs.some((d) => d.includes('农药残留')), 'keeps pesticide candidate');
  assert.ok(descs.includes('原料携带砂石、金属屑、虫体等外来异物'), 'adds fresh-leaf physical foreign body');
  assert.ok(descs.includes('复合包材溶剂残留或油墨、粘合剂迁移污染'), 'packaging enrichment still runs');
  assert.ok(!st.questions.some((q) => q.includes('请核对「碾茶」的具体物料')), 'no tencha material question on fresh-leaf step');
  assert.ok(!st.questions.some((q) => q.startsWith('子类模板提示「谷物/乳粉原料中的霉菌毒素污染」')), 'pure tea binding drops grain/dairy template noise');
  assert.ok(st.questions.some((q) => q.includes('鲜叶支路专项')));
  // Existing 3 hazards are marked existing via concept keys (including 沙门氏菌 alias group).
  assert.equal(st.candidates.filter((c) => c.existing).length, 3);
});

test('purchased tencha receiving step produces independent candidates without fresh-leaf or finished-pack packaging items', () => {
  const prod = buildDualRouteProduct();
  const report = runScreening(prod);
  const st = report.steps.find((s) => s.stepId === 's-11')!;
  const descs = st.candidates.map((c) => c.description);

  assert.ok(descs.includes('低水分原料中的沙门氏菌污染'), 'dry tencha gets low-moisture salmonella template');
  assert.ok(descs.includes('茶叶原料农药残留'), 'tencha gets pesticide candidate');
  assert.ok(descs.includes('原料中的重金属污染'), 'tencha gets heavy metal candidate');
  assert.ok(descs.includes('碾茶吸潮霉变导致的真菌毒素污染'), 'tencha gets mycotoxin candidate');
  assert.ok(descs.includes('原料携带砂石、金属屑、虫体等外来异物'), 'tencha gets physical foreign body');
  // Must NOT receive finished-product inner packaging 5 candidates (its name has no 包材).
  assert.ok(!descs.includes('复合包材溶剂残留或油墨、粘合剂迁移污染'));

  assert.ok(st.questions.some((q) => q.includes('后续蒸青可消除此危害') && q.includes('不成立')));
  assert.ok(st.questions.some((q) => q.includes('气流灭菌') && q.includes('log')));
  assert.ok(st.questions.some((q) => q.includes('食品欺诈')));
  assert.ok(!st.questions.some((q) => q === '请核对「碾茶」的具体物料和状态，暂不按名称推断。'));
  assert.ok(!st.questions.some((q) => q.startsWith('未生成候选，不代表无危害。')));

  // Candidates are adoptable via candidateKey and concept dedupe against existing.
  const cand = st.candidates.find((c) => c.description === '碾茶吸潮霉变导致的真菌毒素污染')!;
  const decision = resolveCandidateAccept(st.candidates, { candidateKey: cand.key }, prod.processSteps[10].hazards as any);
  assert.equal(decision.kind, 'create');
  if (decision.kind === 'create') {
    assert.equal(decision.conceptKey, candidateConceptKey('CHEMICAL', cand.description));
    assert.equal(hazardConceptKey('CHEMICAL', cand.description), 'CHEMICAL|chem.tencha.mycotoxin');
  }
});

test('tencha storage gets mycotoxin and storage foreign-body candidates instead of zero candidates', () => {
  const prod = buildDualRouteProduct();
  const report = runScreening(prod);
  const st = report.steps.find((s) => s.stepId === 's-10')!;
  const descs = st.candidates.map((c) => c.description);
  assert.ok(descs.includes('碾茶吸潮霉变导致的真菌毒素污染'));
  assert.ok(descs.includes('碾茶储存及转运混入异物碎片'));
  assert.ok(!st.questions.some((q) => q.startsWith('未生成候选，不代表无危害。')));
  assert.ok(!st.questions.some((q) => q.startsWith('本步为储存/暂存但未明确温湿度条件')));
  assert.ok(st.questions.some((q) => q.includes('<10℃')));
});

test('non-tea products and unbound steps are left completely unchanged', () => {
  const prod = buildDualRouteProduct();
  const base = screenPlan([prod as any])[0];
  const other = { ...prod, ingredients: [{ id: 'm1', name: '小麦粉', isAllergen: true }] };
  const out = applyTeaRouteScreening(base, other);
  assert.equal(out, base, 'returns same report reference when recipe has no tea materials');
});

test('synchronous screenPlan without post-pass stays unchanged (frozen benchmark safety)', () => {
  const prod = buildDualRouteProduct();
  const syncBefore: any = screenPlan([prod as any])[0];
  const full = runScreening(prod);
  const syncAfter = screenPlan([prod as any])[0];
  assert.deepEqual(syncAfter, syncBefore, 'screenPlan is pure and unaffected by post-pass module');
  assert.notDeepEqual(full.steps.find((s) => s.stepId === 's-11')!.candidates.length, 0);
});
