import test from 'node:test';
import assert from 'node:assert/strict';
import { WIZARD_STEPS } from '../src/components/WizardNav';

test('配套模板库位于召回计划之后、审核与导出之前，编号连续', () => {
  const slugs = WIZARD_STEPS.map((s) => s.slug);
  assert.deepEqual(slugs.slice(0, 2), ['facility', 'haccp-team']);
  const recallIdx = slugs.indexOf('recall');
  const templatesIdx = slugs.indexOf('templates');
  const reviewIdx = slugs.indexOf('review-export');
  assert.ok(recallIdx >= 0 && templatesIdx === recallIdx + 1 && reviewIdx === templatesIdx + 1);
  assert.equal(WIZARD_STEPS[recallIdx].label, '10. 召回计划');
  assert.equal(WIZARD_STEPS[templatesIdx].label, '11. 配套模板库（自愿选用）');
  assert.equal(WIZARD_STEPS[reviewIdx].label, '12. 审核与导出');
  assert.equal(slugs[slugs.length - 1], 'reanalysis');

  const numbered = WIZARD_STEPS.filter((s) => /^\d+\./.test(s.label));
  assert.deepEqual(numbered.map((s) => Number(s.label.split('.')[0])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(new Set(slugs).size, slugs.length);
});
