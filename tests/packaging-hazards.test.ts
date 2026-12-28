import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPackagingScreening } from '../src/modules/screening/packagingHazards';
import { candidateConceptKey, conceptCode } from '../src/modules/screening/hazardConcept';
import { resolveCandidateAccept } from '../src/modules/screening/candidateAccept';
import { screenPlan } from '../src/modules/professional/professionalEngine';
import type { HazardTypeKey } from '../src/domain/hazard/hazardLibrary';

type HazardSeed = { type: HazardTypeKey; description: string; originFacts?: unknown };
function makeProduct(steps: string[], packagingType = '食品级复合膜袋/卷膜；食品级金属罐（马口铁罐）', seeds: Record<string, HazardSeed[]> = {}) {
  return {
    id: 'prod-1',
    name: '测试粉体食品',
    foodCategory: '14.0',
    foodSubcategory: '14.06',
    packagingType,
    ingredients: [{ id: 'm1', name: '植物叶原料', isAllergen: false }],
    processSteps: steps.map((name, i) => ({
      id: `s-${i}`,
      name,
      order: i + 1,
      hazards: (seeds[name] ?? []).map((h: HazardSeed, j: number) => ({
        id: `h-${i}-${j}`,
        ...h,
        severity: 'PENDING', likelihood: 'PENDING', significance: 'PENDING', ccpStatus: 'NOT_EVALUATED',
      })) as any,
    })),
  };
}

// Build minimal step report as screenPlan would produce for the test
function makeReport(prod: ReturnType<typeof makeProduct>, extraByStep: Record<string, Array<{ type: HazardTypeKey; description: string }>> = {}, extraQuestions: Record<string, string[]> = {}) {
  return {
    productId: prod.id,
    steps: prod.processSteps.map((s) => {
      const base = screenPlan([prod as any])[0].steps.find((x) => x.stepId === s.id)!;
      const extra = (extraByStep[s.name] ?? []).map((it) => ({
        ...it,
        key: candidateConceptKey(it.type, it.description),
        basis: ['模拟基础筛选'],
        materialIds: [],
        existing: s.hazards.some((h: HazardSeed) => h.type === it.type && h.description === it.description),
      }));
      const candidates = [...base.candidates.map((c) => ({ ...c })), ...extra];
      return {
        ...base,
        questions: [...extraQuestions[s.name] ?? base.questions],
        candidates,
      };
    }),
  };
}

test('合并验收“原料、包材验收”同时产出原料候选与内包材候选（含复合膜溶剂/金属罐涂层），去除旧的排除提示', () => {
  const packType = '食品级复合膜袋/卷膜；食品级金属罐（马口铁罐）；食品级纸基复合袋/纸罐；食品级玻璃罐';
  const p = makeProduct(['原料、包材验收'], packType, {
    '原料、包材验收': [{ type: 'CHEMICAL', description: '茶叶原料农药残留' }],
  });
  const before = structuredClone({ p });
  const rep = makeReport(p, { '原料、包材验收': [{ type: 'CHEMICAL', description: '茶叶原料农药残留' }] }, { '原料、包材验收': ['本工序含包材验收部分：此处仅对原辅料提示原料接收候选，食品接触材料迁移与包材完整性请另行核实。'] });
  const out = applyPackagingScreening(rep, p);
  assert.deepEqual({ p }, before, 'inputs must not be mutated');

  const st = out.steps[0];
  const descs = st.candidates.map((c) => c.description);
  assert.ok(descs.includes('茶叶原料农药残留'), 'raw material candidate preserved');
  for (const expected of [
    '食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）',
    '复合包材溶剂残留或油墨、粘合剂迁移污染',
    '金属罐内涂层或密封胶迁移、脱落污染',
    '内包材表面微生物污染（供方储运或防护不当沾染）',
    '包材异物附着、针孔破损或碎片混入',
  ]) assert.ok(descs.includes(expected), `missing pack candidate: ${expected}`);

  assert.ok(!descs.some((d) => d.includes('双酚A')), 'BPA must not be hard-seeded for general films/cans');
  assert.ok(st.questions.some((q) => q.includes('双酚A 适用边界')), 'BPA boundary question included');
  assert.ok(!st.questions.some((q) => q.includes('此处仅对原辅料提示')), 'stale exclusion question removed');
  assert.ok(st.questions.some((q) => q.includes('包材补充') || q.includes('内包装材料部分')), 'combined-receiving scope clarified');
});

test('材质条件护栏：纯塑料复合袋不触发金属罐涂层项；外包纸箱/外包装验收不触发内包材迁移候选', () => {
  const pPlastic = makeProduct(['包材验收'], '食品级PE塑料袋');
  const sPlastic = applyPackagingScreening(makeReport(pPlastic), pPlastic).steps[0];
  const dPlastic = sPlastic.candidates.map((c) => c.description);
  assert.ok(dPlastic.includes('食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）'));
  assert.ok(!dPlastic.some((d) => d.includes('金属罐内涂层')), 'no metal coating candidate for pure plastic bag');
  assert.ok(!dPlastic.some((d) => d.includes('复合包材溶剂残留')), 'no solvent residue candidate for non-laminated plain bag');

  const pOuter = makeProduct(['外包装材料验收', '原料、包材验收'], '纸箱；外包装礼盒');
  const repOuter = makeReport(pOuter, {}, { '原料、包材验收': ['未生成候选，不代表无危害。请核对本步作业、投入和接触方式，并记录企业判断。'] });
  const outOuter = applyPackagingScreening(repOuter, pOuter);
  assert.equal(outOuter.steps[0].candidates.length, 0, 'outer packaging receiving gets no inner migration candidates');
  assert.equal(outOuter.steps[1].candidates.filter((c) => conceptCode(c.description).startsWith('chem.pack') || conceptCode(c.description) === 'bio.pack.surface').length, 0,
    'outer-only packagingType does not produce inner migration candidates even on combined step');
  assert.ok(outOuter.steps[1].questions.some((q) => q.includes('未识别到明确内接触食品包材特征')), 'explains missing inner-contact material info');

  const pUnknown = makeProduct(['包材验收'], '');
  const sUnknown = applyPackagingScreening(makeReport(pUnknown), pUnknown).steps[0];
  const dUnknown = sUnknown.candidates.map((c) => c.description);
  assert.ok(dUnknown.includes('食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）'), 'unknown material still gets general migration');
  assert.ok(!dUnknown.some((d) => d.includes('金属罐内涂层') || d.includes('溶剂残留') || d.includes('玻璃')), 'unknown material gets only generic items, not material-specific guesses');
});

test('内包装工序：补封口密封失效候选；上游已有包材验收时不重复堆迁移候选而给衔接问题；玻璃罐补玻璃碎片项', () => {
  const p = makeProduct(['原料、包材验收', '定量包装'], '食品级复合膜袋/卷膜；食品级玻璃罐');
  const rep = makeReport(p, { '定量包装': [{ type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' }] });
  const out = applyPackagingScreening(rep, p);
  const packSt = out.steps[1];
  const codes = packSt.candidates.map((c) => conceptCode(c.description));
  assert.ok(codes.includes('bio.pack.seal'), 'seal failure hazard added');
  assert.ok(codes.includes('phys.pack.glass'), 'glass fragment hazard added when glass jar listed');
  assert.ok(!codes.includes('chem.pack.migration'), 'upstream-controlled migration not duplicated as standalone candidate');
  assert.ok(packSt.questions.some((q) => q.includes('迁移危害上下游衔接') && q.includes('OPRP')), 'linkage question to upstream OPRP included');
  assert.ok(codes.includes('bio.pack.recontam'), 'existing base packaging recontamination candidate kept');

  // When no packaging receiving step exists anywhere in flow, migration candidate IS surfaced at inner pack
  const pNoRecv = makeProduct(['定量包装'], '食品级PP复合袋');
  const rep2 = makeReport(pNoRecv, { '定量包装': [{ type: 'BIOLOGICAL', description: '包装时接触面或环境引入再污染' }] });
  const out2 = applyPackagingScreening(rep2, pNoRecv);
  assert.ok(out2.steps[0].candidates.some((c) => conceptCode(c.description) === 'chem.pack.migration'), 'standalone inner pack gets migration candidate when upstream receiving absent');
});

test('包材储存与包材消毒分流：储存不出迁移项；消毒残留仅在明确化学药剂时出现；含 UV/臭氧/乙醇局限提示', () => {
  const p = makeProduct(['包材储存', '包材消毒', '包材酒精消毒'], '食品级PP复合袋');
  const rep = makeReport(p, {}, {
    '包材储存': ['工序「包材储存」属于包装材料验收/贮存/消毒环节，请按食品接触材料标准与材质特性核对迁移、污染和清洁消毒残留风险，不套用食品原料候选。', '未生成候选，不代表无危害。请核对本步作业、投入和接触方式，并记录企业判断。'],
  });
  const out = applyPackagingScreening(rep, p);
  assert.ok(out.steps[0].candidates.some((c) => conceptCode(c.description) === 'bio.pack.storage'));
  assert.ok(!out.steps[0].candidates.some((c) => conceptCode(c.description) === 'chem.pack.migration'), 'no chemical migration candidate at storage');
  assert.ok(!out.steps[0].questions.some((q) => q.startsWith('未生成候选')), 'stale no-candidate question removed when candidates added');

  const dis = out.steps[1];
  assert.ok(dis.candidates.some((c) => conceptCode(c.description) === 'bio.pack.disinfect'));
  assert.ok(!dis.candidates.some((c) => conceptCode(c.description) === 'chem.pack.sanitizer'), 'no sanitizer residue without chemical agent in name');
  assert.ok(dis.questions.some((q) => q.includes('紫外线') && q.includes('臭氧') && q.includes('不宜简单称为“灭菌”')));

  assert.ok(out.steps[2].candidates.some((c) => conceptCode(c.description) === 'chem.pack.sanitizer'), 'alcohol disinfection step gets sanitizer residue candidate');
});

test('已列入判定与幂等采纳闭环：已存迁移项标记 existing；采纳包材候选写 conceptKey 后再次筛选显示已列入', () => {
  const genDesc = '食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）';
  const p1 = makeProduct(['包材验收'], '食品级PP复合袋', {
    '包材验收': [{ type: 'CHEMICAL', description: genDesc, originFacts: { conceptKey: 'CHEMICAL|chem.pack.migration' } }],
  });
  const out1 = applyPackagingScreening(makeReport(p1), p1);
  const st1 = out1.steps[0];
  const migrationCand = st1.candidates.find((c) => c.key === 'CHEMICAL|chem.pack.migration')!;
  assert.ok(migrationCand.existing, 'existing saved pack migration shown as 已列入');
  const decisionExisting = resolveCandidateAccept(st1.candidates, { type: migrationCand.type, description: migrationCand.description, candidateKey: migrationCand.key }, p1.processSteps[0].hazards);
  assert.equal(decisionExisting.kind, 'existing');

  // Adopt another candidate (solvent) -> simulate saving to DB with originFacts.conceptKey -> rescreen
  const solventCand = st1.candidates.find((c) => conceptCode(c.description) === 'chem.pack.solvent') ?? st1.candidates.find((c) => c.type === 'BIOLOGICAL')!;
  const decisionNew = resolveCandidateAccept(st1.candidates, { type: solventCand.type, description: solventCand.description, candidateKey: solventCand.key }, p1.processSteps[0].hazards);
  assert.equal(decisionNew.kind, 'create');
  assert.equal((decisionNew as any).conceptKey, solventCand.key);

  const p2 = makeProduct(['包材验收'], '食品级PP复合袋', {
    '包材验收': [
      { type: 'CHEMICAL', description: genDesc, originFacts: { conceptKey: 'CHEMICAL|chem.pack.migration' } },
      { type: solventCand.type, description: solventCand.description, originFacts: { conceptKey: solventCand.key } },
    ],
  });
  const st2 = applyPackagingScreening(makeReport(p2), p2).steps[0];
  const afterCand = st2.candidates.find((c) => c.key === solventCand.key)!;
  assert.ok(afterCand.existing, 'newly adopted pack hazard becomes existing on re-screen');
  const reAccept = resolveCandidateAccept(st2.candidates, { candidateKey: afterCand.key }, p2.processSteps[0].hazards);
  assert.equal(reAccept.kind, 'existing', 'second click is idempotent');
});

test('严格内包材验收与原同步 screenPlan 行为不被包材补充层意外改动；补充层只合并同概念项不重复', () => {
  const p = makeProduct(['内包材验收'], '内包材塑料瓶');
  // Pure sync screenPlan keeps its original single specialStep candidate + packaging layer dedupes to 1 migration item
  const syncOut = screenPlan([p as any])[0];
  const syncMigs = syncOut.steps[0].candidates.filter((c) => conceptCode(c.description) === 'chem.pack.migration');
  assert.equal(syncMigs.length, 1, 'strict 内包材验收 sync path keeps its original candidate');

  const out = applyPackagingScreening(syncOut, p);
  const migs = out.steps[0].candidates.filter((c) => conceptCode(c.description) === 'chem.pack.migration');
  assert.equal(migs.length, 1, 'packaging layer dedupes migration by concept code instead of adding a second row');
  assert.ok(migs[0].basis.some((b) => b.includes('包材补充')), 'basis arrays merged on deduped candidate');
});
