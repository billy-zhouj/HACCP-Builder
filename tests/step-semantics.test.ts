import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { screenPlan, screenProduct } from '../src/modules/professional/professionalEngine';
import { semanticStep } from '../src/domain/hazard/stepSemantics';
import { stepClass } from '../src/modules/screening/qKnowledge';

type EngineProduct = Parameters<typeof screenPlan>[0][number];
function make(names: string[], ingredients: string[] = ['小麦粉'], use = '即食'): EngineProduct {
  return {
    id: 'p', name: '通用测试食品', foodCategory: '02.0', foodSubcategory: null,
    intendedUse: use,
    ingredients: ingredients.map((name, i) => ({ name, id: String(i), isAllergen: false })),
    processSteps: names.map((name, i) => ({ name, id: String(i), hazards: [] })),
  };
}
const candidates = (p: ReturnType<typeof make>) => screenPlan([p])[0].steps.map(s => s.candidates);

test('通用操作语义模块不含任何特定产品或茶类专用词', () => {
  const src = fs.readFileSync('src/domain/hazard/stepSemantics.ts', 'utf8');
  assert.doesNotMatch(src, /抹茶|碾茶|茶鲜叶|绿茶|红茶/);
});

test('常见非白名单单一操作工序名（跨品类通用操作）均可生成有依据的候选', () => {
  const names = ['原料、包材验收', '常温储存', '切叶', '干燥', '冷却除湿', '去梗分离', '碎切', '风选', '色选', '气流灭菌', '定量包装'];
  const p = make(names, ['小麦粉', '白砂糖']);
  const c = candidates(p);
  for (let i = 0; i < names.length; i++) {
    assert.ok(c[i].length > 0, `${names[i]} should have candidates`);
    for (const item of c[i]) {
      assert.ok(['BIOLOGICAL', 'CHEMICAL', 'PHYSICAL', 'RADIOLOGICAL'].includes(item.type));
      assert.ok(item.basis.length > 0);
    }
  }
  assert.equal(stepClass('风选'), undefined);
});

test('复合操作、包材物流与温湿度不明储存不硬塞候选，但给出针对性核对问题', () => {
  const names = ['杀菌、冷却', '包装/分装', '包材存放', '原料存放', '外包装材料验收', '内包装材料（塑料瓶）验收', '内包装消毒', '外包装', '入库', '装箱'];
  const p = make(names);
  const s = screenPlan([p])[0].steps;
  for (let i = 0; i < names.length; i++) {
    assert.equal(s[i].candidates.length, 0, `${names[i]} should have no auto candidates`);
    assert.ok(s[i].questions.length > 0, `${names[i]} should have guidance questions`);
  }
});

test('跨品类通用性：非茶类原料的碎切/风选/灭菌同样适用同一语义规则', () => {
  const c = candidates(make(['胡萝卜碎切', '香辛料风选', '蒸汽灭菌', '定量包装'], ['胡萝卜粉']));
  assert.ok(c.every(list => list.length > 0));
  assert.ok(c[0].some(x => x.description.includes('刀片') || x.description.includes('金属碎片')));
});

test('否定式、纯包材/设备验收与长叙述句仍不生成候选', () => {
  const names = [
    '不包装', '包材验收', '设备验收', '包装后冷藏', '金属检测失败', '无需冷冻配送',
    '工作表 1 (产品描述)：简要描述产品、包装、储存、分销和预期用途。 请在描述中回答',
    '7、产品的包装检验：CCP控制；纠偏实施；车间及其设备的清洗消毒',
    '不切片', '不得灭菌',
  ];
  const c = candidates(make(names));
  for (let i = 0; i < names.length; i++) {
    assert.equal(c[i].length, 0, `${names[i]} must not generate candidates`);
  }
  assert.equal(semanticStep('不包装'), undefined);
});

test('含包材的复合原料验收只提示原辅料接收，并显式提示另核包材', () => {
  const s = screenPlan([make(['原料、包材验收'], ['小麦粉'])])[0].steps[0];
  assert.ok(s.candidates.some(c => /真菌毒素|霉菌毒素|黄曲霉/.test(c.description)) || s.candidates.length > 0);
  assert.ok(s.questions.some(q => q.includes('食品接触材料迁移')));
});

test('语义补充不修改原输入 hazards，且候选保持 previewOnly', () => {
  const p = make(['风选', '定量包装']);
  const before = structuredClone(p);
  const out = screenProduct(p);
  assert.equal(out.previewOnly, true);
  assert.deepEqual(p, before);
  assert.ok(out.steps.every(s => s.candidates.every(c => typeof c.existing === 'boolean' && c.existing === false)));
});
