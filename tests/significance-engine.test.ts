import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIGNIFICANCE_MATRIX,
  assessHazardSignificance,
  applySignificanceSuggestions,
  matrixSignificance,
  type SeverityKey,
  type LikelihoodKey,
} from '../src/modules/screening/significanceEngine';
import { buildStepContexts, classifyStepRole } from '../src/modules/screening/significanceContext';
import { refer } from '../src/lib/controlReferral';

const SEV: SeverityKey[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE'];
const LIK: LikelihoodKey[] = ['RARE', 'POSSIBLE', 'LIKELY', 'ALMOST_CERTAIN'];

// Dual-route fixture matching the production branch topology (IDs simplified).
const STEP_DEFS = [
  ['s1', '原料、包材验收'],
  ['s2', '贮青'],
  ['s3', '切叶'],
  ['s4', '蒸汽杀青'],
  ['s5', '冷却除湿'],
  ['s6', '初烘'],
  ['s7', '除梗'],
  ['s8', '复烘'],
  ['s9', '除茎'],
  ['s10', '碾茶储存'],
  ['s11', '碾茶验收'],
  ['s12', '碾茶碎切'],
  ['s13', '风选'],
  ['s14', '色选'],
  ['s15', '气流灭菌'],
  ['s16', '磨粉'],
  ['s17', '筛分'],
  ['s18', '金属检测'],
  ['s19', '定量包装'],
] as const;

function dualRouteProduct(overrides: Record<string, unknown> = {}) {
  const idx = (id: string) => STEP_DEFS.findIndex((s) => s[0] === id);
  const prevMap: Record<string, string[]> = {
    s1: [], s2: ['s1'], s3: ['s2'], s4: ['s3'], s5: ['s4'], s6: ['s5'], s7: ['s6'], s8: ['s7'], s9: ['s8'], s10: ['s9'],
    s11: [], s12: ['s10', 's11'],
    s13: ['s12'], s14: ['s13'], s15: ['s14'], s16: ['s15'], s17: ['s16'], s18: ['s17'], s19: ['s18'],
  };
  return {
    id: 'p1',
    name: '抹茶粉',
    foodCategory: '14',
    foodSubcategory: '14.06',
    intendedUse: '即食',
    packagingType: '复合膜袋',
    qualityContext: {
      use: '即食',
      evidence: [],
      routes: STEP_DEFS.map(([id]) => ({
        step: id,
        inputs: id === 's1' ? ['i-fresh'] : id === 's11' ? ['i-tencha'] : [],
        previous: prevMap[id] ?? [],
        rework: [],
        line: '',
        equipment: '',
      })),
    },
    ingredients: [
      { id: 'i-fresh', name: '茶鲜叶' },
      { id: 'i-tencha', name: '碾茶' },
    ],
    processSteps: STEP_DEFS.map(([id, name], i) => ({ id, name, order: i + 1 })),
    ...overrides,
  };
}

function ctxAt(product: Parameters<typeof buildStepContexts>[0], stepId: string) {
  const c = buildStepContexts(product).get(stepId);
  assert.ok(c, `missing context for ${stepId}`);
  return c!;
}

test('4x4 matrix is pure and deterministic, matching expected reference cells', () => {
  for (const s of SEV) {
    for (const l of LIK) {
      assert.equal(matrixSignificance(s, l), SIGNIFICANCE_MATRIX[s][l] ? 'YES' : 'NO');
    }
  }
  assert.equal(matrixSignificance('HIGH', 'POSSIBLE'), 'YES');
  assert.equal(matrixSignificance('HIGH', 'RARE'), 'NO');
  assert.equal(matrixSignificance('MODERATE', 'POSSIBLE'), 'NO');
});

test('unsterilized merge topology: pre-merge steaming compromised, post-merge sterilization reliable', () => {
  const p = dualRouteProduct();
  const s1 = ctxAt(p, 's1');
  assert.equal(s1.role, 'RECEIVING');
  assert.deepEqual(s1.reliableDownstreamKillNames, ['气流灭菌']);
  assert.deepEqual(s1.compromisedDownstreamKillNames, ['蒸汽杀青']);

  const s11 = ctxAt(p, 's11');
  assert.deepEqual(s11.reliableDownstreamKillNames, ['气流灭菌']);
  assert.deepEqual(s11.planKillNamesNotOnBranch, ['蒸汽杀青']);
  assert.ok(s11.exposedStepsBeforeFirstReliableKillCount > 0, 'dry tencha branch has open mechanical steps before kill');
});

test('pathogen at fresh-leaf receiving vs purchased dry tencha receiving: D2 inherent significance + tree placement', () => {
  const p = dualRouteProduct();
  const freshSal = assessHazardSignificance({ type: 'BIOLOGICAL', description: '沙门氏菌' }, ctxAt(p, 's1'));
  // D2: inherent L at fresh receiving is POSSIBLE -> significance YES even though controlled downstream.
  assert.equal(freshSal.likelihood, 'POSSIBLE');
  assert.equal(freshSal.severity, 'HIGH');
  assert.equal(freshSal.significance, 'YES');
  assert.equal(freshSal.inherentSignificance, 'YES');
  assert.equal(freshSal.controlLocation, 'DOWNSTREAM');
  assert.equal(freshSal.suggestedControlMode, undefined, 'this-step mode is never set when placed downstream');
  assert.equal(freshSal.downstreamControlMode, 'CCP');
  assert.deepEqual(freshSal.downstreamStepNames, ['气流灭菌']);
  assert.match(freshSal.justification, /气流灭菌/);
  assert.match(freshSal.justification, /蒸汽杀青.*位于与未杀菌支路汇合点之前/, 'explains why pre-merge steaming is not relied on');
  assert.doesNotMatch(freshSal.justification, /显著性为 NO|显著性 NO/);

  const drySal = assessHazardSignificance({ type: 'BIOLOGICAL', description: '低水分原料中的沙门氏菌污染' }, ctxAt(p, 's11'));
  assert.equal(drySal.significance, 'YES');
  assert.equal(drySal.severity, 'HIGH');
  assert.equal(drySal.likelihood, 'POSSIBLE');
  assert.equal(drySal.controlLocation, 'THIS_STEP');
  assert.equal(drySal.suggestedControlMode, 'OPRP');
  assert.match(drySal.justification, /气流灭菌/);
  assert.match(drySal.justification, /蒸汽杀青.*位于其他支路/);
});

test('D2 kill chain placement: pre-merge/backup kill follows Q3 to final kill CCP; final kill takes THIS_STEP CCP', () => {
  const p = dualRouteProduct();
  const steam = assessHazardSignificance({ type: 'BIOLOGICAL', description: '蒸青后病原体存活' }, ctxAt(p, 's4'));
  assert.equal(steam.likelihood, 'POSSIBLE');
  assert.equal(steam.significance, 'YES');
  assert.equal(steam.controlLocation, 'DOWNSTREAM');
  assert.deepEqual(steam.downstreamStepNames, ['气流灭菌']);
  assert.equal(steam.suggestedControlMode, undefined);

  const finalKill = assessHazardSignificance({ type: 'BIOLOGICAL', description: '杀菌/灭菌强度不足' }, ctxAt(p, 's15'));
  assert.equal(finalKill.likelihood, 'POSSIBLE');
  assert.equal(finalKill.significance, 'YES');
  assert.equal(finalKill.controlLocation, 'THIS_STEP');
  assert.equal(finalKill.suggestedControlMode, 'CCP');
});

test('general consistency invariants: inherent matrix, tree placement decoupled from significance, refer() clean', () => {
  const p = dualRouteProduct();
  const contexts = buildStepContexts(p);
  const samples: Array<[string, string, string]> = [
    ['s1', 'CHEMICAL', '茶叶原料农药残留'],
    ['s1', 'CHEMICAL', '原料中的重金属污染'],
    ['s1', 'BIOLOGICAL', '沙门氏菌'],
    ['s1', 'CHEMICAL', '食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）'],
    ['s1', 'CHEMICAL', '复合包材溶剂残留或油墨、粘合剂迁移污染'],
    ['s1', 'CHEMICAL', '金属罐内涂层或密封胶迁移、脱落污染'],
    ['s1', 'BIOLOGICAL', '内包材表面微生物污染（供方储运或防护不当沾染）'],
    ['s1', 'PHYSICAL', '原料携带砂石、金属屑、虫体等外来异物'],
    ['s3', 'BIOLOGICAL', '设备或人员造成的交叉污染'],
    ['s3', 'PHYSICAL', '刀片或磨损设备产生的金属碎片'],
    ['s4', 'BIOLOGICAL', '蒸青后病原体存活'],
    ['s5', 'BIOLOGICAL', '降温或除湿不充分导致后续存放吸潮霉变'],
    ['s5', 'BIOLOGICAL', '冷却/降温过程中接触环境、冷凝水或设备表面引起再污染'],
    ['s6', 'BIOLOGICAL', '水分活度控制不足时病原体增殖风险（抑制生长不等于杀灭）'],
    ['s6', 'BIOLOGICAL', '干燥不足或回潮造成霉变及潜在毒素风险'],
    ['s8', 'BIOLOGICAL', '干燥不足或回潮造成霉变及潜在毒素风险'],
    ['s8', 'BIOLOGICAL', '水分活度控制不足时病原体增殖风险（抑制生长不等于杀灭）'],
    ['s10', 'CHEMICAL', '碾茶吸潮霉变导致的真菌毒素污染'],
    ['s10', 'PHYSICAL', '碾茶储存及转运混入异物碎片'],
    ['s11', 'CHEMICAL', '碾茶吸潮霉变导致的真菌毒素污染'],
    ['s12', 'PHYSICAL', '刀片或磨损设备产生的金属碎片'],
    ['s15', 'BIOLOGICAL', '杀菌/灭菌强度或处理覆盖不足导致目标微生物存活'],
    ['s16', 'PHYSICAL', '磨件破损带入金属碎片'],
    ['s17', 'PHYSICAL', '破损筛网脱落的碎片'],
    ['s17', 'PHYSICAL', '砂石等硬质异物残留'],
    ['s18', 'PHYSICAL', '金属异物残留（另核检测能力、剔除和失效处置）'],
    ['s19', 'BIOLOGICAL', '包装时接触面或环境引入再污染'],
    ['s19', 'PHYSICAL', '包装材料破损或切边碎片混入'],
  ];

  for (const [stepId, type, description] of samples) {
    const s = assessHazardSignificance({ type, description }, ctxAt(p, stepId), [description]);
    const tag = `${stepId} ${description}`;
    assert.equal(s.significance, matrixSignificance(s.severity, s.likelihood), tag);
    assert.equal(s.inherentSignificance, s.significance, tag);
    assert.equal(s.engineVersion, 'SIG.M2', tag);
    if (s.controlLocation === 'THIS_STEP') {
      assert.ok(s.suggestedControlMode === 'CCP' || s.suggestedControlMode === 'OPRP', tag);
      assert.equal(s.downstreamControlMode, undefined, tag);
    } else if (s.controlLocation === 'DOWNSTREAM') {
      assert.equal(s.suggestedControlMode, undefined, `${tag}: downstream control must not set this-step mode`);
      assert.ok(s.downstreamStepNames.length > 0, `${tag}: downstream placement names carrying steps`);
    } else if (s.controlLocation === 'REVIEW_REQUIRED') {
      assert.equal(s.suggestedControlMode, undefined, tag);
      assert.equal(s.downstreamControlMode, undefined, tag);
      assert.deepEqual(s.downstreamStepIds, [], tag);
    } else {
      assert.equal(s.controlLocation, 'PRP_BASELINE', tag);
      assert.equal(s.suggestedControlMode, undefined, tag);
      assert.equal(s.significance, 'NO', `${tag}: PRP-only placement is reserved for non-significant inherent ratings`);
    }
    assert.ok(s.justification.length > 120, `${tag}: justification should be substantive`);
    assert.doesNotMatch(s.justification, /CN04|参考文档|T10|后续|后道|下道|downstream/i, tag);
    assert.ok(s.justification.includes(`固有发生可能性：${s.likelihood === 'RARE' ? '罕见' : s.likelihood === 'POSSIBLE' ? '可能' : s.likelihood === 'LIKELY' ? '很可能' : '几乎确定'}`), `${tag}: slTag likelihood matches returned likelihood`);

    const ref = refer({
      hazard: description,
      assessment: [s.significance === 'YES' ? '是' : '否'],
      basis: s.justification,
      measure: '',
      classification: 'PENDING',
    });
    assert.equal(ref.flag, false, `${tag}: referral flags = ${ref.reasons.join(';')}`);
    assert.ok(stepModelExists(contexts, stepId));
  }
});

function stepModelExists(map: Map<string, unknown>, id: string) {
  return map.has(id);
}

test('chemical hazards never drop likelihood from downstream kill/drying steps', () => {
  const p = dualRouteProduct();
  const pest = assessHazardSignificance({ type: 'CHEMICAL', description: '茶叶原料农药残留' }, ctxAt(p, 's1'));
  assert.equal(pest.significance, 'YES');
  assert.equal(pest.suggestedControlMode, 'OPRP');
  assert.match(pest.justification, /GB 2763/);

  const metal = assessHazardSignificance({ type: 'CHEMICAL', description: '原料中的重金属污染' }, ctxAt(p, 's11'));
  assert.equal(metal.significance, 'YES');
  assert.match(metal.justification, /GB 2762/);
});

test('drying interim vs final drying: inherent POSSIBLE both, interim control placed at downstream drying', () => {
  const p = dualRouteProduct();
  const interim = assessHazardSignificance({ type: 'BIOLOGICAL', description: '干燥不足或回潮造成霉变及潜在毒素风险' }, ctxAt(p, 's6'));
  assert.equal(interim.likelihood, 'POSSIBLE');
  assert.equal(interim.significance, 'YES');
  assert.equal(interim.controlLocation, 'DOWNSTREAM');
  assert.equal(interim.suggestedControlMode, undefined);
  assert.ok(interim.downstreamStepNames.length > 0);

  const finalDry = assessHazardSignificance({ type: 'BIOLOGICAL', description: '干燥不足或回潮造成霉变及潜在毒素风险' }, ctxAt(p, 's8'));
  assert.equal(finalDry.likelihood, 'POSSIBLE');
  assert.equal(finalDry.significance, 'YES');
  assert.equal(finalDry.controlLocation, 'THIS_STEP');
  assert.equal(finalDry.suggestedControlMode, 'OPRP');
  assert.match(finalDry.justification, /不能消除已经形成/);

  const storeToxin = assessHazardSignificance({ type: 'CHEMICAL', description: '碾茶吸潮霉变导致的真菌毒素污染' }, ctxAt(p, 's10'));
  assert.equal(storeToxin.significance, 'NO');
  assert.equal(storeToxin.controlLocation, 'PRP_BASELINE');
});

test('packaging coating notes GB 4806.10 distinction and inner-pack micro notes post-kill position', () => {
  const p = dualRouteProduct();
  const coat = assessHazardSignificance({ type: 'CHEMICAL', description: '金属罐内涂层或密封胶迁移、脱落污染', conceptKey: 'CHEMICAL|chem.pack.coating' }, ctxAt(p, 's1'));
  assert.match(coat.justification, /GB 4806\.10/);
  assert.match(coat.justification, /GB 4806\.9/);

  const micro = assessHazardSignificance({ type: 'BIOLOGICAL', description: '内包材表面微生物污染（供方储运或防护不当沾染）' }, ctxAt(p, 's1'));
  assert.equal(micro.significance, 'YES');
  assert.match(micro.justification, /低水分.*抑制.*增殖/);
});

test('metal detection separates target material and leaves placement and classification for review', () => {
  const product = {
    name: '面粉', ingredients: [],
    processSteps: [{ id: 'a', name: '金属检测', order: 1 }, { id: 'b', name: '金属检测', order: 2 }],
  };
  const first = ctxAt(product, 'a');
  assert.equal(first.downstreamMetalDetectNames.length, 1);
  for (const description of ['玻璃异物', '玻璃碎片', '异物', '非金属异物', '金属碎片（含玻璃）', '金属检测发现异物', '未检出金属碎片']) {
    const r = assessHazardSignificance({ type: 'PHYSICAL', description, conceptKey: 'phys.metal' }, first);
    assert.equal(r.ruleCode, 'PHYS.FOREIGN.CD_SCOPE_REVIEW', description);
    assert.equal(r.controlLocation, 'REVIEW_REQUIRED', description);
    assert.equal(r.suggestedControlMode, undefined, description);
  }
  for (const [id, code] of [['a', 'PHYS.METAL.CD_MULTIPLE_REVIEW'], ['b', 'PHYS.METAL.CD_SCOPE_REVIEW']]) {
    const r = assessHazardSignificance({ type: 'PHYSICAL', description: '金属异物残留（另核检测能力、剔除和失效处置）' }, ctxAt(product, id));
    assert.equal(r.ruleCode, code);
    assert.equal(r.controlLocation, 'REVIEW_REQUIRED');
    assert.equal(r.suggestedControlMode, undefined);
    assert.equal(r.downstreamControlMode, undefined);
    assert.deepEqual(r.downstreamStepIds, []);
  }
});

test('physical interception matches mechanism: metal-only gold check cannot clear non-metal foreign body', () => {
  // New plan without sieve/sorting: metal detection alone cannot absorb mixed stones/insects.
  const bare = {
    name: '干香料粉',
    foodSubcategory: '14.06',
    ingredients: [{ id: 'm1', name: '干辣椒碎' }],
    processSteps: [
      { id: 'a', name: '香辛料验收', order: 1 },
      { id: 'b', name: '金属检测', order: 2 },
      { id: 'c', name: '包装', order: 3 },
    ],
    qualityContext: { routes: [], evidence: [] },
  };
  const ctxs = buildStepContexts(bare);
  assert.equal(classifyStepRole('香辛料验收', ['干辣椒碎']), 'RECEIVING');
  const foreign = assessHazardSignificance(
    { type: 'PHYSICAL', description: '原料携带砂石、金属屑、虫体等外来异物' },
    ctxs.get('a')!,
  );
  assert.equal(foreign.significance, 'YES');
  assert.match(foreign.justification, /金属检测.*非金属/);


  const cutOnly = {
    name: '肉制品',
    ingredients: [{ id: 'm', name: '鲜肉' }],
    processSteps: [{ id: 'c1', name: '切叶', order: 1 }],
    qualityContext: { routes: [], evidence: [] },
  };
  const wearNoCd = assessHazardSignificance({ type: 'PHYSICAL', description: '刀片或磨损设备产生的金属碎片' }, ctxAt(cutOnly, 'c1'));
  assert.equal(wearNoCd.significance, 'YES');
  assert.equal(wearNoCd.suggestedControlMode, 'OPRP');

  const matchaWear = assessHazardSignificance({ type: 'PHYSICAL', description: '刀片或磨损设备产生的金属碎片' }, ctxAt(dualRouteProduct(), 's3'));
  assert.equal(matchaWear.likelihood, 'POSSIBLE');
  assert.equal(matchaWear.significance, 'YES');
  assert.equal(matchaWear.controlLocation, 'DOWNSTREAM');
  assert.equal(matchaWear.suggestedControlMode, undefined);
  assert.ok(matchaWear.downstreamStepNames.some((n) => /金属检测/.test(n)));
});

test('user matcha scenario: merge at 碾茶储存 -> fresh-leaf Salmonella is HIGH x POSSIBLE = YES, placed at 气流灭菌 via Q3', () => {
  // Exact current production topology after user merged 碾茶验收 into 碾茶储存 (merge AFTER 蒸汽杀青).
  const steps = [
    ['u1', '原料、包材验收'], ['u2', '贮青'], ['u3', '切叶'], ['u4', '蒸汽杀青'], ['u5', '冷却除湿'],
    ['u6', '初烘'], ['u7', '梗叶分离（除梗）'], ['u8', '复烘'], ['u9', '茎叶分离（除茎）'], ['u10', '碾茶储存'],
    ['uBuy', '碾茶验收'], ['u11', '碾茶碎切'], ['u15', '气流灭菌'], ['u18', '金属检测'], ['u19', '定量包装'],
  ];
  const prev: Record<string, string[]> = {};
  const chainIds = steps.map((s) => s[0]).filter((id) => id !== 'uBuy');
  chainIds.forEach((id, i) => { prev[id] = i === 0 ? [] : [chainIds[i - 1]]; });
  prev.uBuy = [];
  prev.u10 = ['u9', 'uBuy']; // purchased tencha merges at 碾茶储存

  const prod = {
    name: '抹茶', foodSubcategory: '14.06', intendedUse: '即食',
    ingredients: [{ id: 'm-fresh', name: '茶鲜叶' }, { id: 'm-tencha', name: '碾茶' }],
    processSteps: steps.map(([id, name], i) => ({ id, name, order: i + 1 })),
    qualityContext: { routes: steps.map(([id]) => ({ step: id, inputs: id === 'u1' ? ['m-fresh'] : id === 'uBuy' ? ['m-tencha'] : [], previous: prev[id] ?? [], rework: [], line: '', equipment: '' })), evidence: [] },
  };
  const c = buildStepContexts(prod).get('u1')!;
  assert.ok(c.compromisedDownstreamKillNames.includes('蒸汽杀青'), 'pre-merge steaming compromised by unsterilized tencha merge at 碾茶储存');
  assert.deepEqual(c.reliableDownstreamKillNames, ['气流灭菌']);

  const s = assessHazardSignificance({ type: 'BIOLOGICAL', description: '鲜叶中的沙门氏菌污染', conceptKey: 'BIOLOGICAL|bio.salmonella.receiving' }, c);
  assert.equal(s.severity, 'HIGH');
  assert.equal(s.likelihood, 'POSSIBLE');
  assert.equal(s.significance, 'YES');
  assert.equal(s.controlLocation, 'DOWNSTREAM');
  assert.deepEqual(s.downstreamStepNames, ['气流灭菌']);
  assert.doesNotMatch(s.justification, /罕见|RARE|显著性为 NO/);
});

test('linear fallback works for new plans without qualityContext routes', () => {
  const fresh = {
    name: '冻干菠菜粉',
    foodSubcategory: '14.06',
    ingredients: [{ id: 'i1', name: '鲜菠菜叶' }],
    processSteps: [
      { id: 'r', name: '原料验收', order: 1 },
      { id: 'k', name: '蒸汽杀菌', order: 2 },
      { id: 'pk', name: '内包装', order: 3 },
    ],
    qualityContext: { routes: [], evidence: [] },
  };
  const ctxs = buildStepContexts(fresh);
  assert.equal(ctxs.get('r')!.graphMode, false);
  assert.deepEqual(ctxs.get('r')!.reliableDownstreamKillNames, ['蒸汽杀菌']);
});

test('applySignificanceSuggestions attaches assessment without mutating source report', () => {
  const p = dualRouteProduct();
  const base = {
    steps: [
      { stepId: 's11', candidates: [{ key: 'BIOLOGICAL|bio.salmonella.receiving', type: 'BIOLOGICAL', description: '低水分原料中的沙门氏菌污染' }] },
    ],
  };
  const out = applySignificanceSuggestions(base, p);
  const c = out.steps[0].candidates[0] as typeof base.steps[0]['candidates'][number] & { assessment: { significance: string } };
  assert.ok(c.assessment);
  assert.equal(c.assessment.significance, 'YES');
  assert.equal('assessment' in base.steps[0].candidates[0], false, 'input report not mutated');
});

test('packaging umbrella migration with parenthetical heavy-metal note is NOT classified as GB 2762 heavy metal', () => {
  const a = assessHazardSignificance(
    { type: 'CHEMICAL', description: '食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）' },
    ctxAt(dualRouteProduct(), 's1'),
  );
  assert.match(a.ruleCode, /PACK_MIGRATION/);
  assert.match(a.justification, /GB 4806/);
  assert.doesNotMatch(a.justification, /GB 2762/);
  assert.equal(a.significance, 'YES');
});
