import test from 'node:test';
import assert from 'node:assert/strict';
import { screenProduct } from '../src/modules/professional/professionalEngine';
import { candidateConceptKey, hazardConceptKey } from '../src/modules/screening/hazardConcept';
import { resolveCandidateAccept } from '../src/modules/screening/candidateAccept';
import type { SemanticStep } from '../src/domain/hazard/stepSemantics';

function makeProduct(stepNames: string[], ingredientNames: string[], stepHazards: Record<number, Array<{ type: string; description: string; originFacts?: unknown }>> = {}) {
  return {
    id: 'p1',
    name: '植物粉',
    foodCategory: '14.0',
    foodSubcategory: '14.06',
    intendedUse: '冲泡饮用',
    ingredients: ingredientNames.map((name, i) => ({ id: `i${i}`, name, isAllergen: false, allergenType: null })),
    processSteps: stepNames.map((name, i) => ({
      id: `s${i}`,
      name,
      order: i,
      hazards: (stepHazards[i] ?? []).map((h, j) => ({
        id: `h${i}-${j}`,
        ...h,
        severity: 'PENDING',
        likelihood: 'PENDING',
        significance: 'PENDING',
        isLikelyToOccur: false,
        requiresPreventiveControl: false,
        managementMode: 'AUTO',
        controlMethod: null,
        actionCriterion: null,
        otherCriterion: null,
      })),
    })),
  } as any;
}

test('危害概念键：同机理不同文案归一，originFacts.conceptKey 优先于已编辑文案', () => {
  const k1 = candidateConceptKey('BIOLOGICAL', '包装时接触面或环境引入再污染');
  const k2 = candidateConceptKey('BIOLOGICAL', '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染');
  assert.equal(k1, k2, '包装再污染的两种历史/原型文案应共享概念键');

  const c1 = candidateConceptKey('BIOLOGICAL', '冷却/降温过程中接触环境、冷凝水或设备表面引起再污染');
  const c2 = candidateConceptKey('BIOLOGICAL', '冷却或除湿过程中接触环境空气、冷凝水或设备表面引起再污染');
  assert.equal(c1, c2, '冷却再污染规则与旧原型文案应共享概念键');

  const s1 = candidateConceptKey('BIOLOGICAL', '沙门氏菌');
  const s2 = candidateConceptKey('BIOLOGICAL', '低水分原料中的沙门氏菌污染');
  assert.equal(s1, s2, '同一接收沙门氏菌应去重');

  const edited = hazardConceptKey('BIOLOGICAL', '用户后续补充过描述的危害', { conceptKey: k1 });
  assert.equal(edited, k1, '采纳后用户微调描述仍能通过 conceptKey 匹配原候选');
});

test('候选去重与已列入：跨措辞命中已存危害，不产生重复可点候选', () => {
  const p = makeProduct(['降温散湿'], ['茶叶'], {
    0: [
      { type: 'BIOLOGICAL', description: '冷却/降温过程中接触环境、冷凝水或设备表面引起再污染' },
    ],
  });
  // Simulate an override emitting a different historical paraphrase for the same mechanism.
  const sem: SemanticStep = {
    name: '冷却除湿',
    label: '冷却/除湿',
    useBase: false,
    routeName: '',
    extra: [{ type: 'BIOLOGICAL', description: '冷却或除湿过程中接触环境空气、冷凝水或设备表面引起再污染' }],
  };
  const overrides = new Map([[ 's0', { sem } ]]);
  const out = screenProduct(p, undefined as any, overrides).steps[0];
  assert.equal(out.candidates.length, 1, '同一机理不应重复出候选');
  assert.equal(out.candidates[0].existing, true, '已存等效危害必须标为已列入');
});

test('向量包装原型复用规范条目：与已存两条包装危害完全对应且无多余过敏原候选', async () => {
  const { ARCHETYPES: SEMANTIC_ARCHETYPES } = await import('../src/domain/hazard/semanticArchetypes');
  const pack = SEMANTIC_ARCHETYPES.find((a) => a.id === 'packaging')!;
  const p = makeProduct(['定量充填封口'], ['茶叶'], {
    0: [
      { type: 'PHYSICAL', description: '包装材料破损或切边碎片混入' },
      { type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' },
    ],
  });
  const sem: SemanticStep = {
    name: pack.name ?? '包装',
    label: pack.label,
    useBase: pack.useBase,
    routeName: pack.routeName,
    extra: pack.extra,
    basisTag: '语义向量理解',
  };
  const out = screenProduct(p, undefined as any, new Map([[ 's0', { sem } ]] as any)).steps[0];
  assert.ok(out.candidates.length >= 2);
  assert.ok(out.candidates.every((c) => c.existing), '已有包装危害应全部标已列入');
  assert.ok(!out.candidates.some((c) => /过敏原标识/.test(c.description)), '非致敏配方不应硬塞预印包材过敏原候选');
});

test('子类模板配方适配门控：纯植物叶配方不套谷物/乳粉霉菌毒素与乳大豆坚果过敏原，但保留对真实含乳配方的提示', () => {
  const leaf = makeProduct(['原料、包材验收'], ['茶鲜叶', '碾茶']);
  const outLeaf = screenProduct(leaf).steps[0];
  assert.ok(!outLeaf.candidates.some((c) => /谷物\/乳粉/.test(c.description)), '不应出谷物/乳粉霉菌毒素候选');
  assert.ok(!outLeaf.candidates.some((c) => /乳、大豆、坚果/.test(c.description)), '不应出乳大豆坚果过敏原候选');
  assert.ok(outLeaf.questions.some((q) => /谷物\/乳粉/.test(q) && /未识别到对应原料类别/.test(q)), '应转为核实问题');
  assert.ok(outLeaf.questions.some((q) => /乳、大豆、坚果/.test(q) && /未识别到相应致敏原料/.test(q)), '过敏原应转为核实问题');
  assert.equal(outLeaf.candidates.filter((c) => /沙门氏菌/.test(c.description)).length, 1, '接收沙门氏菌至多一条候选');

  // Positive control: recipe containing dairy powder + soybean flour keeps carrier & allergen candidates.
  const dairySoy = makeProduct(['原料验收'], ['全脂乳粉', '大豆粉']);
  (dairySoy.ingredients[0] as any).isAllergen = true;
  const outDS = screenProduct(dairySoy).steps[0];
  assert.ok(outDS.candidates.some((c) => /谷物\/乳粉/.test(c.description)), '含乳粉配方应保留谷物/乳粉候选');
  assert.ok(outDS.candidates.some((c) => /乳、大豆、坚果/.test(c.description)), '含乳大豆配方应保留对应过敏原候选');
});

test('已存重复危害给出非破坏性核实提示（不自动删数据）', () => {
  const p = makeProduct(['原料验收'], ['茶鲜叶'], {
    0: [
      { type: 'BIOLOGICAL', description: '沙门氏菌' },
      { type: 'BIOLOGICAL', description: '固体饮料原料中的沙门氏菌污染（低水分）' },
    ],
  });
  const out = screenProduct(p).steps[0];
  assert.equal(out.reviews.length, 2, '不自动删除用户已存记录');
  assert.ok(out.reviews.every((r) => r.messages.some((m) => m.includes('同一机理/致病因子'))), '两条重复记录都应收到合并提示');
});

test('采纳决策幂等：新候选可创建，已存/等价已存直接返回 existing，未知候选 not_found', () => {
  const candidates = [{
    key: candidateConceptKey('BIOLOGICAL', '包装时接触面或环境引入再污染'),
    type: 'BIOLOGICAL',
    description: '包装时接触面或环境引入再污染',
    basis: ['b'],
    materialIds: [],
  }];

  const fresh = resolveCandidateAccept(candidates, { type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' }, []);
  assert.equal(fresh.kind, 'create');

  // Client sent stale/old paraphrase text + current candidateKey -> still matches candidate, detects existing.
  const byKey = resolveCandidateAccept(
    candidates,
    { type: 'BIOLOGICAL', description: '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染', candidateKey: candidates[0].key },
    [{ id: 'h1', type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' }],
  );
  assert.equal(byKey.kind, 'existing');
  assert.equal(byKey.kind === 'existing' ? byKey.hazard.id : '', 'h1');

  // Even without candidateKey, concept-equivalent description detects already-saved hazard.
  const byConcept = resolveCandidateAccept(
    [{ ...candidates[0], key: undefined, description: '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染' }],
    { type: 'BIOLOGICAL', description: '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染' },
    [{ id: 'h2', type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' }],
  );
  assert.equal(byConcept.kind, 'existing');

  const missing = resolveCandidateAccept(candidates, { candidateKey: 'BIOLOGICAL|nonexistent' }, []);
  assert.equal(missing.kind, 'not_found');
});
