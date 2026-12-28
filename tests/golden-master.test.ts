import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGolden, GOLDEN_CASES } from './golden/compute';
import wizardExpected from './golden/wizard-ccp.json';
import boundaryExpected from './golden/prp-oprp-boundary.json';
import importExpected from './golden/import-r3-evidence.json';

const expected: Record<string, unknown> = {
  'wizard-ccp': wizardExpected,
  'prp-oprp-boundary': boundaryExpected,
  'import-r3-evidence': importExpected,
};

for (const id of GOLDEN_CASES) {
  test(`金样护栏：${id}（判定/显著性/R1/R3/三类 Word 文本快照零差异）`, async () => {
    const actual = await computeGolden(id);
    assert.deepStrictEqual(actual, expected[id]);
  });
}

test('金样护栏非平凡性：人工控制方式覆盖不被显著性或判定树改写，PRP/PRW/OPRP/CCP 全覆盖', async () => {
  const a = (await computeGolden('wizard-ccp')) as any;
  const b = (await computeGolden('prp-oprp-boundary')) as any;
  const allModes = new Set([...a.hazardEvaluation, ...b.hazardEvaluation].map((h: any) => h.mode));
  for (const m of ['PRP', 'PRW', 'OPRP', 'CCP', 'PENDING']) assert.ok(allModes.has(m), `缺少模式覆盖 ${m}`);
  const override = b.hazardEvaluation.find((h: any) => h.hazardId === 'h_b_override');
  assert.equal(override.mode, 'OPRP'); // 企业人工选择 OPRP，即便 significance=NO 且 Q1=true 也不被 AUTO 覆盖
  for (const snap of [a, b]) {
    assert.ok(snap.docx.plan13.length > 150, '独立 13 章计划书文本块异常偏少');
    assert.ok(snap.docx.legacy.length > 100, '旧版合订本导出文本块异常偏少');
    assert.doesNotMatch(JSON.stringify(snap.docx), /undefined|NaN|\[object Object\]/);
  }
});

test('金样护栏：含 PlanEvidence 的 R3 证据链路产出系统评估且驳回项不混入事实', async () => {
  const c = (await computeGolden('import-r3-evidence')) as any;
  assert.ok(c.r3Evidence, '缺少 R3 证据快照');
  assert.ok(c.r3Evidence.assessments.length >= 1, 'R3 应至少产出一条系统核对评估');
  assert.equal(c.r3Evidence.savedAssessments.length, c.r3Evidence.assessments.length);
  assert.ok(c.r3Evidence.evidenceSeries.some((s: any) => s.revision === 2 && s.decisionCount === 1));
  // series 只取最新版本 revision=2，旧版 revision=1（80℃）不重复进入当前判断，只保留新版 85℃
  const allItems = [...c.r3Evidence.facts, ...c.r3Evidence.judgments];
  const sources = new Set(allItems.map((x: any) => `${x.series}@${x.revision}`));
  assert.ok(sources.has('灭菌工艺说明.docx@2'));
  assert.ok(!sources.has('灭菌工艺说明.docx@1'));
  assert.ok(c.r3Evidence.judgments.length >= 8, '应保留新版资料中的 CCP 判定/关键限值/监控等企业判断');
  assert.ok(c.r3Evidence.judgments.some((x: any) => x.kind === '关键限值' && x.value === '温度≥85℃'));
  assert.ok(!c.r3Evidence.judgments.some((x: any) => x.value === '温度≥80℃'), '旧版关键限值不得混入当前信息');
  // 驳回（dismiss）声明的 locator 必须同时从 cleanBatch.claims 与 separateInformation 结果中排除
  assert.deepEqual(c.r3Evidence.excludedLocators, ['T1R1C2 #3']);
  assert.ok(c.r3Evidence.facts.every((x: any) => x.locator !== 'T1R1C2 #3' && x.value !== '抹茶粉'), '被驳回的产品名称声明不得进入事实');
});
