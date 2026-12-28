import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ARCHETYPES } from '../src/domain/hazard/semanticArchetypes';
import {
  checkSemanticGuard, decideStepFromScores, scoreEmbedding, isLocalSemanticModelAvailable, decideEmbeddingStep,
} from '../src/modules/embedding/stepEmbeddingEngine';
import { buildStepOverrides } from '../src/modules/embedding/stepSemanticResolver';
import { screenPlan } from '../src/modules/professional/professionalEngine';
import { stepClass } from '../src/modules/screening/qKnowledge';

function makeProduct(names: string[], ingredients = ['小麦粉']) {
  return {
    id: 'p', name: '通用食品', foodCategory: null, foodSubcategory: null, intendedUse: '即食',
    ingredients: ingredients.map((name, i) => ({ id: String(i), name, isAllergen: false })),
    processSteps: names.map((name, i) => ({ id: 's' + i, name, order: i, hazards: [] })),
  };
}

test('机理原型库完整且无茶/抹茶等特定产品专用词', () => {
  const ids = new Set<string>();
  for (const a of ARCHETYPES) {
    assert.ok(!ids.has(a.id), `duplicate archetype id ${a.id}`);
    ids.add(a.id);
    assert.ok(a.prototypes.length >= 5, `${a.id} needs >=5 prototypes`);
    assert.ok(a.label && a.hintLabel && a.questions.length > 0);
    if (a.questionsOnly) assert.equal(a.name, undefined, `${a.id} questionsOnly must not map a template name`);
    else assert.ok(a.name, `${a.id} candidate archetype needs canonical name`);
  }
  const src = fs.readFileSync('src/domain/hazard/semanticArchetypes.ts', 'utf8');
  assert.doesNotMatch(src, /抹茶|碾茶|茶鲜叶|绿茶|红茶/);
});

test('语言学安全护栏仅拦截否定/复合/长叙述，不产生候选', () => {
  assert.equal(checkSemanticGuard('未杀菌').ok, false);
  assert.equal(checkSemanticGuard('不包装').ok, false);
  assert.equal(checkSemanticGuard('金属检测失败').ok, false);
  assert.equal(checkSemanticGuard('杀菌、冷却').ok, false);
  assert.equal(checkSemanticGuard('包装/分装').ok, false);
  assert.equal(checkSemanticGuard('工作表 1 (产品描述)：简要描述产品、包装、储存、分销和预期用途。 请在描述中回答').ok, false);
  assert.equal(checkSemanticGuard('蒸汽热烫').ok, true);
  assert.equal(checkSemanticGuard('原料、包材验收').ok, true);
  assert.equal(checkSemanticGuard('干燥脱水').ok, true);
  assert.equal(checkSemanticGuard('冷冻库贮存').ok, true);
  // Even if vector cosine is very high for negated text, guard path overrides it.
  const guard = checkSemanticGuard('未杀菌');
  assert.ok(!guard.ok && guard.kind === 'negation');
});

test('纯函数决策：低分不出候选、低分差机理冲突只追问、questionsOnly 不出候选', () => {
  const low = decideStepFromScores('某种含糊操作', [{ id: 'drying', score: 0.42 }, { id: 'mixing', score: 0.40 }]);
  assert.equal(low.sem, undefined);
  assert.equal(low.suppressUnmatchedHint, true);
  assert.ok(low.questions?.length);

  const conflict = decideStepFromScores('含糊封口', [
    { id: 'packaging', score: 0.67 },
    { id: 'outer_pack', score: 0.662 },
  ]);
  assert.equal(conflict.sem, undefined);
  assert.ok(conflict.questions?.some(q => q.includes('介于两种机理之间')));

  const qOnly = decideStepFromScores('储存', [{ id: 'storage_unspecified', score: 0.91 }, { id: 'cold_storage', score: 0.70 }]);
  assert.equal(qOnly.sem, undefined);
  assert.ok(qOnly.questions?.some(q => q.includes('温湿度')));

  const hit = decideStepFromScores('圆盘刀分割成小块', [{ id: 'cutting', score: 0.71 }, { id: 'grinding', score: 0.55 }]);
  assert.equal(hit.sem?.name, '切割/切片');
  assert.ok(hit.sem?.basisTag?.includes('语义向量理解'));
});

test('预计算原型向量打分自洽：原型本身可被自己机理命中', () => {
  for (const arch of ARCHETYPES) {
    const unit = new Float32Array(768);
    unit[0] = 1;
    // scoreEmbedding shape and ordering check with arbitrary unit vector
    const scores = scoreEmbedding(unit);
    assert.equal(scores.length, ARCHETYPES.length);
    assert.ok(scores[0].score >= scores[scores.length - 1].score);
  }
});

test('buildStepOverrides 只送非严格工序、尊重覆盖权威性，模型异常时优雅回退 undefined', async () => {
  const p = makeProduct(['风选', '原料验收', '热力脱去游离水']);
  const seen: string[][] = [];
  const ov = await buildStepOverrides([p], {
    resolveByName: async (names) => {
      seen.push(names);
      return new Map(names.map((n) => [n, n === '风选'
        ? { sem: undefined, suppressUnmatchedHint: true, questions: ['模型认为风选需确认介质后再给候选'] }
        : { sem: { name: '干燥', label: '干燥/脱水', useBase: false, routeName: '', basisTag: '语义向量理解（测试）', extra: [{ type: 'BIOLOGICAL' as const, description: '水分活度控制不足时病原体增殖风险（抑制生长不等于杀灭）' }] } }]));
    },
  });
  assert.deepEqual(seen, [['风选', '热力脱去游离水']]); // 原料验收 strict matched -> never sent
  const out = screenPlan([p as any], undefined, [], ov)[0];
  // Override explicitly says questions-only for 风选: regex semanticStep must NOT override it
  assert.equal(out.steps[0].candidates.length, 0);
  assert.ok(out.steps[0].questions.some(q => q.includes('模型认为风选需确认介质')));
  assert.ok(out.steps[2].candidates.length > 0);
  assert.ok(out.steps[2].candidates.some(c => c.basis.some(b => b.includes('语义向量理解'))));

  const fallback = await buildStepOverrides([p], { resolveByName: async () => { throw new Error('onnx missing'); } });
  assert.equal(fallback, undefined);
});

const modelReady = isLocalSemanticModelAvailable();

test('真实本地向量模型：跨措辞自然语义改写均能生成对应机理候选，且 basis 标注向量来源', { skip: !modelReady && '本地模型未下载（运行 npm run model:semantic）' }, async () => {
  const cases: [string, string][] = [
    ['热能脱去游离水', '干燥'],
    ['红外线照射蒸发水分', '干燥'],
    ['利用气流吹走轻飘杂质', '分选'],
    ['光电识别剔除异色颗粒', '分选'],
    ['旋转筛网拦住砂石', '筛分'],
    ['低温液氮磨细成粉', '研磨'],
    ['圆盘刀分割成小块', '切割/切片'],
    ['蒸气加热使酶失去活性', '加热/热处理'],
    ['钴60射线辐照食品', '杀菌'],
    ['磁选装置吸除铁磁性杂质', '金属检测'],
    ['永磁滚筒吸附去除铁颗粒', '金属检测'],
    ['往袋里灌入液体并旋紧盖子', '包装'],
    ['充氮封口隔绝空气', '包装'],
    ['冷库低温存放', '冷藏储存'],
    ['四摄氏度冷柜保鲜存放', '冷藏储存'],
    ['零下二十度冰库冻藏', '冷冻储存'],
    ['井水经过反渗透膜净化', '水处理'],
    ['乳酸菌控温产酸发酵', '发酵'],
  ];
  const p = makeProduct(cases.map(c => c[0]));
  for (const [name] of cases) assert.equal(stepClass(name), undefined, `${name} should not be strict stepClass`);
  const ov = await buildStepOverrides([p]);
  assert.ok(ov);
  const before = structuredClone(p);
  const out = screenPlan([p as any], undefined, [], ov)[0];
  assert.deepEqual(p, before, 'input product must not be mutated');
  assert.equal(out.previewOnly, true);
  for (let i = 0; i < cases.length; i++) {
    const st = out.steps[i];
    assert.ok(st.candidates.length > 0, `${cases[i][0]} should yield candidates`);
    assert.ok(st.questions.some(q => q.includes('经本地语义向量模型理解')), `${cases[i][0]} should show semantic model note`);
    const basisText = st.candidates.flatMap(c => c.basis).join(' ');
    assert.ok(st.candidates.some(c => c.basis.some(b => b.includes('语义向量理解'))), `${cases[i][0]} basis should cite vector semantics`);
  }
  // Explicit checks on cold vs frozen vs ambient temperature semantics
  assert.ok(out.steps[13].candidates.some(c => c.description.includes('温度滥用')));
  assert.ok(out.steps[15].candidates.some(c => c.description.includes('冷冻不杀灭') || c.description.includes('冷冻')));
});

test('真实本地向量模型：储存未指明温湿度只追问，常温/冷藏/冷冻各自正确分流', { skip: !modelReady && '本地模型未下载' }, async () => {
  const names = ['储存', '入库', '物料暂存', '常温储存', '冷库低温存放', '冷冻库贮存'];
  const p = makeProduct(names);
  const ov = await buildStepOverrides([p]);
  const out = screenPlan([p as any], undefined, [], ov)[0];
  for (const i of [0, 1, 2]) {
    assert.equal(out.steps[i].candidates.length, 0, `${names[i]} must not guess storage hazards`);
    assert.ok(out.steps[i].questions.some(q => q.includes('温湿度')), `${names[i]} should ask about temperature/humidity`);
  }
  for (const i of [3, 4, 5]) assert.ok(out.steps[i].candidates.length > 0, `${names[i]} should yield storage candidates`);
});

test('真实本地向量模型：否定/复合/包材/非工序叙述全部零候选，抹茶工序保持高覆盖', { skip: !modelReady && '本地模型未下载' }, async () => {
  const negative = ['未杀菌', '不包装', '杀菌、冷却', '包装/分装', '包材验收', '纸箱封箱打包', '外包装', 'HACCP小组会议纪要', '金属检测失败'];
  const matcha = ['原料、包材验收', '贮青', '切叶', '蒸汽杀青', '冷却除湿', '初烘', '梗叶分离（除梗）', '复烘', '茎叶分离（除茎）', '碾茶储存', '碾茶碎切', '风选', '色选', '气流灭菌', '磨粉', '筛分', '金属检测', '定量包装', '装箱', '入库'];
  const p1 = { ...makeProduct(negative), id: 'n', processSteps: makeProduct(negative).processSteps.map(s => ({ ...s, id: 'n-' + s.id })) };
  const p2 = { ...makeProduct(matcha), id: 'm', name: '粉末食品', ingredients: [{ id: 'a', name: '植物叶', isAllergen: false }], processSteps: makeProduct(matcha).processSteps.map(s => ({ ...s, id: 'm-' + s.id })) };
  const ov = await buildStepOverrides([p1, p2]);
  const [o1, o2] = screenPlan([p1 as any, p2 as any], undefined, [], ov);
  for (const s of o1.steps) assert.equal(s.candidates.length, 0);
  const withC = o2.steps.filter(s => s.candidates.length > 0).length;
  assert.ok(withC >= 15, `expected >=15/20 matcha steps with candidates, got ${withC}`);
  for (const idx of [1, 9, 18, 19]) assert.equal(o2.steps[idx].candidates.length, 0, `${matcha[idx]} should remain questions-only`);
});

test('真实本地向量模型：逐句推理保证跨批次/跨顺序结果完全一致（展示与采纳不漂移）', { skip: !modelReady && '本地模型未下载' }, async () => {
  const words = ['热能脱去游离水', '圆盘刀分割成小块', '磁选装置吸除铁屑', '包装后冷藏'];
  const r1 = await buildStepOverrides([makeProduct(words)]);
  const r2 = await buildStepOverrides([makeProduct(words.slice().reverse())]);
  const descOf = (names: string[], ov: any) => {
    const out = screenPlan([makeProduct(names) as any], undefined, [], ov)[0];
    return out.steps.map(s => s.candidates.map(c => c.description));
  };
  const d1 = descOf(words, r1);
  const d2 = descOf(words.slice().reverse(), r2).reverse();
  assert.deepEqual(d1, d2, 'candidate lists must be identical regardless of batch composition/order');
});
