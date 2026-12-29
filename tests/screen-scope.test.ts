import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeOptions, scopeSchema, scopeHints, scopeOptionLabel } from '../src/domain/screening/screenContext';
import { screenPlan } from '../src/modules/professional/professionalEngine';

const product = {
  id: 'p-scope',
  name: '测试产品',
  foodCategory: null,
  foodSubcategory: null,
  intendedUse: '即食',
  ingredients: [],
  processSteps: [{ id: 's1', name: '杀菌', hazards: [] }],
};

test('监管体系字段不再限定为美国，且保留全部旧值向后兼容', () => {
  assert.equal(scopeOptions.regime[0], '拟核对的法规标准体系');
  assert.ok(!scopeOptions.regime[0].includes('美国监管'));
  for (const legacy of ['FDA', 'FSIS', '分别核查 FDA 和 FSIS']) {
    assert.equal(scopeSchema.safeParse({ regime: legacy }).success, true, legacy);
  }
  for (const added of ['GB', 'CXC', 'FDA123', 'FDA120', 'FSIS417', 'ALL']) {
    assert.equal(scopeSchema.safeParse({ regime: added }).success, true, added);
  }
  assert.equal(scopeSchema.safeParse({ regime: '未知体系' }).success, false);
  assert.ok(scopeOptionLabel('regime', 'GB').includes('中国国标'));
  assert.ok(scopeOptionLabel('regime', 'CXC').includes('Codex'));
  assert.equal(scopeOptionLabel('market', '中国境内'), '中国境内');
});

test('既有默认行为不变：中国市场不套用美国体系，金样输入的 ids 保持不变', () => {
  const chinaDefault = scopeHints({ market: '中国境内', activity: '生产加工', asOf: '2026-06-01' });
  assert.deepEqual(chinaDefault.ids, ['CXC', 'GB']);

  const chinaWithUsRegime = scopeHints({ market: '中国境内', regime: 'FSIS', asOf: '2099-01-01' });
  assert.deepEqual(chinaWithUsRegime.ids, ['CXC', 'GB']);
  assert.match(chinaWithUsRegime.reason, /当前销售市场不含美国/);
  const view = screenPlan([product], { market: '中国境内', regime: 'FSIS', asOf: '2099-01-01' })[0];
  assert.deepEqual(view.profiles.filter((x) => x.relevant).map((x) => x.id), ['GB', 'CXC']);

  const usFda = scopeHints({ market: '美国市场', regime: 'FDA' });
  assert.deepEqual(usFda.ids, ['CXC', 'FDA']);
});

test('显式选择非美或跨体系选项时按所选体系筛选', () => {
  const gb = scopeHints({ market: '中国境内及美国市场', regime: 'GB' });
  assert.deepEqual(gb.ids, ['CXC', 'GB']);
  assert.ok(!gb.ids.includes('FDA') && !gb.ids.includes('FSIS'));

  const codexOnly = scopeHints({ market: '其他市场', regime: 'CXC' });
  assert.deepEqual(codexOnly.ids, ['CXC']);
  assert.ok(codexOnly.reason.includes('当前索引未覆盖该市场'), '其他市场仍需提示人工核对当地法规');

  const all = scopeHints({ market: '中国境内', regime: 'ALL' });
  assert.deepEqual([...all.ids].sort(), ['CXC', 'FDA', 'FSIS', 'GB']);
  assert.match(all.reason, /分别核对.*不能相互替代/);

  const allView = screenPlan([product], { market: '中国境内', regime: 'ALL' })[0];
  assert.deepEqual(allView.profiles.filter((x) => x.relevant).map((x) => x.id), ['GB', 'CXC', 'FDA', 'FSIS']);
});
