import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDeleteFlow,
  computeInsertFlow,
  computeMoveOrder,
  computeMoveFlow,
  computeRelink,
  normalizeFlow,
} from '../src/modules/plans/flowStructure';
import { qualitySchema, validLinks } from '../src/modules/screening/qualityContext';

const ingIds = ['ing-fresh', 'ing-tencha'];

function chainSteps(names: string[]) {
  return names.map((name, i) => ({ id: `s${i + 1}`, name, order: i + 1 }));
}

function validate(rawQc: unknown, stepNamesInIdOrder: Record<string, string>, ingIdsList = ingIds) {
  const ids = Object.keys(stepNamesInIdOrder);
  const productView = {
    ingredients: ingIdsList.map((id) => ({ id })),
    processSteps: ids.map((id) => ({ id, hazards: [{ id: `h-${id}` }] })),
  };
  const parsed = qualitySchema.safeParse(rawQc);
  assert.ok(parsed.success, 'qualitySchema parses');
  assert.ok(validLinks(parsed.data, productView), 'validLinks passes');
}

test('pure linear plan: insert in middle splices chain and keeps sequential orders without breaking branches', () => {
  const steps = chainSteps(['原料验收', '杀青', '包装']);
  const res = computeInsertFlow(undefined, steps, ingIds, 'new-cool', { afterStepId: 's1' });
  assert.deepEqual(res.orderedIds, ['s1', 'new-cool', 's2', 's3']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('new-cool')!.previous, ['s1']);
  assert.deepEqual(map.get('s2')!.previous, ['new-cool'], 'old downstream now follows inserted step');
  assert.deepEqual(map.get('s3')!.previous, ['s2']);
  validate(res.quality, { s1: '', 'new-cool': '', s2: '', s3: '' });
});

test('insert at very beginning (afterStepId=null) and append at end (afterStepId omitted)', () => {
  const steps = chainSteps(['A', 'B']);
  const first = computeInsertFlow(undefined, steps, ingIds, 's0', { afterStepId: null });
  assert.deepEqual(first.orderedIds, ['s0', 's1', 's2']);
  assert.deepEqual(new Map(first.quality.routes.map((r) => [r.step, r])).get('s1')!.previous, ['s0']);

  const last = computeInsertFlow(undefined, steps, ingIds, 's3', {});
  assert.deepEqual(last.orderedIds, ['s1', 's2', 's3']);
  assert.deepEqual(new Map(last.quality.routes.map((r) => [r.step, r])).get('s3')!.previous, ['s2']);
});

test('insert parallel branch from receiving with merge into later step, binding specific input material', () => {
  const steps = chainSteps(['原料、包材验收', '蒸汽杀青', '碾茶储存', '碾茶碎切', '气流灭菌']);
  // Extend merge target 碾茶碎切 (s4) to also have upstream s3; fresh chain already s3<-s2<-s1.
  const res = computeInsertFlow(undefined, steps, ingIds, 's-buy', {
    mode: 'branch',
    branchFromStepId: null, // independent branch root (purchased tencha receiving)
    mergeIntoStepId: 's4',
    inputs: ['ing-tencha'],
  });
  assert.deepEqual(res.orderedIds, ['s1', 's2', 's3', 's-buy', 's4', 's5']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('s-buy')!.previous, []);
  assert.deepEqual(map.get('s-buy')!.inputs, ['ing-tencha']);
  assert.deepEqual(map.get('s4')!.previous, ['s3', 's-buy'], 'both fresh branch and purchased branch feed merge');
  validate(res.quality, { s1: '', s2: '', s3: '', 's-buy': '', s4: '', s5: '' });
});

test('cycle protection rejects linking a step to its own downstream step', () => {
  const steps = chainSteps(['A', 'B', 'C']);
  assert.throws(
    () => computeRelink(undefined, steps, ingIds, 's1', { previousIds: ['s3'] }),
    /循环路线/,
  );
  // Linking merge node s3 to also follow s1 explicitly is fine; linking s3 upstream of its ancestor is not.
  assert.throws(
    () => computeInsertFlow(undefined, steps, ingIds, 's-new', { previousIds: ['s3'], mergeIntoStepId: 's2' }),
    /循环路线/,
  );
});

test('delete step contracts chain and merge predecessors and cleans orphan hazard evidence', () => {
  const steps = chainSteps(['A', 'B', 'C', 'D']);
  // Build graph: s2 (B) has two upstream? Make merge: s4 has previous [s3, s2]; first set via relink on s2? Let's craft qualityContext directly.
  const rawQc = {
    routes: [
      { step: 's1', previous: [], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's2', previous: ['s1'], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's3', previous: ['s2'], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's4', previous: ['s3', 's1'], inputs: [], rework: [], line: '', equipment: '' },
    ],
    evidence: [
      { hazard: 'h-s1', pathway: '', procedure: '', execution: '', effect: '', validation: '', result: '', subject: '{}' },
      { hazard: 'h-s2', pathway: '', procedure: '', execution: '', effect: '', validation: '', result: '', subject: '{}' },
    ],
  };
  const res = computeDeleteFlow(rawQc, steps, ingIds, 's2', ['h-s2']);
  assert.deepEqual(res.orderedIds, ['s1', 's3', 's4']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('s3')!.previous, ['s1'], 's3 now directly follows s1 after deleting s2');
  assert.deepEqual(map.get('s4')!.previous, ['s3', 's1'], 's4 keeps non-deleted upstream s3 and old merge s1, no deleted s2');
  assert.deepEqual(res.quality.evidence.map((e) => e.hazard), ['h-s1']);
  validate(res.quality, { s1: '', s3: '', s4: '' });
});

test('move up/down/moveAfterStepId reorders cleanly and preserves graph previous links', () => {
  const steps = chainSteps(['A', 'B', 'C', 'D']);
  const down = computeMoveOrder(steps, 's1', { direction: 'down' });
  assert.deepEqual(down, ['s2', 's1', 's3', 's4']);
  const top = computeMoveOrder(steps, 's4', { moveAfterStepId: null });
  assert.deepEqual(top, ['s4', 's1', 's2', 's3']);
  const after = computeMoveOrder(steps, 's1', { moveAfterStepId: 's3' });
  assert.deepEqual(after, ['s2', 's3', 's1', 's4']);
});

test('normalizeFlow keeps line/equipment/facts/scope/use intact', () => {
  const steps = chainSteps(['A', 'B']);
  const raw = {
    use: '即食',
    routes: [
      { step: 's1', previous: [], inputs: ['ing-fresh'], rework: [], line: 'L1', equipment: 'E1', facts: { 人食用低水分食品: true } },
    ],
    evidence: [],
  };
  const q = normalizeFlow(raw, steps, ingIds);
  assert.equal(q.use, '即食');
  const r1 = q.routes.find((r) => r.step === 's1')!;
  assert.equal(r1.line, 'L1');
  assert.equal(r1.facts?.人食用低水分食品, true);
  assert.deepEqual(r1.inputs, ['ing-fresh']);
});

test('computeMoveFlow moves a middle step up/down and re-splices chain links', () => {
  const steps = chainSteps(['A', 'B', 'C', 'D']);
  // Move C (s3) up above B -> order A, C, B, D and chain A->C->B->D
  const res = computeMoveFlow(undefined, steps, ingIds, 's3', { direction: 'up' });
  assert.deepEqual(res.orderedIds, ['s1', 's3', 's2', 's4']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('s3')!.previous, ['s1']);
  assert.deepEqual(map.get('s2')!.previous, ['s3']);
  assert.deepEqual(map.get('s4')!.previous, ['s2']);
  validate(res.quality, { s1: '', s3: '', s2: '', s4: '' });
});

test('computeMoveFlow on merge node changes display order only, preserving both branch links', () => {
  const steps = chainSteps(['A', 'B', 'M']);
  const raw = {
    routes: [
      { step: 's1', previous: [], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's2', previous: [], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's3', previous: ['s1', 's2'], inputs: [], rework: [], line: '', equipment: '' },
    ],
    evidence: [],
  };
  const res = computeMoveFlow(raw, steps, ingIds, 's3', { direction: 'up' });
  assert.deepEqual(res.orderedIds, ['s1', 's3', 's2']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('s3')!.previous, ['s1', 's2']);
  validate(res.quality, { s1: '', s3: '', s2: '' });
});

test('regression: mode linear with mergeIntoStepId=null from API defaults still splices linearly', () => {
  // Exact payload shape previously sent by API route (mergeIntoStepId defaulted to null).
  const steps = chainSteps(['原料验收', '蒸汽杀菌', '包装']);
  const res = computeInsertFlow(undefined, steps, ingIds, 'mid', { mode: 'linear', afterStepId: 's1', mergeIntoStepId: null } as never);
  assert.deepEqual(res.orderedIds, ['s1', 'mid', 's2', 's3']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('mid')!.previous, ['s1']);
  assert.deepEqual(map.get('s2')!.previous, ['mid']);
});

test('moving an independent branch root keeps its downstream merge link intact', () => {
  const steps = chainSteps(['A', 'B', '外购验收', '汇合']);
  const raw = {
    routes: [
      { step: 's1', previous: [], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's2', previous: ['s1'], inputs: [], rework: [], line: '', equipment: '' },
      { step: 's3', previous: [], inputs: ['ing-tencha'], rework: [], line: '', equipment: '' },
      { step: 's4', previous: ['s2', 's3'], inputs: [], rework: [], line: '', equipment: '' },
    ],
    evidence: [],
  };
  const res = computeMoveFlow(raw, steps, ingIds, 's3', { moveAfterStepId: 's1' });
  assert.deepEqual(res.orderedIds, ['s1', 's3', 's2', 's4']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('s3')!.previous, []);
  assert.deepEqual(map.get('s4')!.previous, ['s2', 's3']);
  validate(res.quality, { s1: '', s3: '', s2: '', s4: '' });
});

test('inline branch insert: from anchor previousIds=[anchor] merging into mergeTarget keeps original chain intact', () => {
  const steps = chainSteps(['A', 'B', 'C']);
  const res = computeInsertFlow(undefined, steps, ingIds, 'br', {
    mode: 'branch',
    afterStepId: 's1',
    placeBeforeStepId: 's3',
    previousIds: ['s1'],
    mergeIntoStepId: 's3',
  });
  assert.deepEqual(res.orderedIds, ['s1', 's2', 'br', 's3']);
  const map = new Map(res.quality.routes.map((r) => [r.step, r]));
  assert.deepEqual(map.get('br')!.previous, ['s1']);
  assert.deepEqual(map.get('s2')!.previous, ['s1'], 'original chain downstream still follows anchor');
  assert.deepEqual(map.get('s3')!.previous, ['s2', 'br'], 'merge target now has both original and branch upstream');
  validate(res.quality, { s1: '', br: '', s2: '', s3: '' });
});
