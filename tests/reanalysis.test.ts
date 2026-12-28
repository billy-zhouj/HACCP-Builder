import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eventSchema,analyzeEvent,visibleFields,type ReanalysisInput} from '../src/modules/reanalysis/reanalysis';
const e:ReanalysisInput={kinds:['change'],summary:'设备变更',date:'',productId:'',stepId:'',hazardId:'',details:{}};
const h={id:'h',description:'异物',ccpStatus:'NOT_EVALUATED',managementMode:'OPRP',actionCriterion:'原判据',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null};
const products=[{id:'p',name:'产品甲',processSteps:[{id:'s',name:'包装',hazards:[h]}]}];
test('重大变更可在实施前记录，不强制企业填结论',()=>{
  assert.ok(eventSchema.safeParse(e).success);const r=analyzeEvent(e,[])!;
  assert.match(r.advice.join(),/实施前/);assert.equal(r.urgent,false);assert.equal(r.gaps.length,2);
});
test('新危害允许原计划未列明',()=>{
  const r=analyzeEvent({...e,kinds:['information'],productId:'p'},products)!;
  assert.match(r.advice.join(),/排除理由/);assert.match(r.gaps.join(),/信息来源/);
});
test('非预期问题与控制失效可同时触发，优先处理产品',()=>{
  const kinds:ReanalysisInput['kinds']=['incident','failure'];const r=analyzeEvent({...e,kinds},[])!;
  assert.equal(visibleFields(kinds).filter(x=>x==='lots').length,1);assert.match(r.advice[0],/隔离/);assert.match(r.advice.join(),/监控失灵/);assert.ok(r.links.includes('recall'));
});
test('控制失效关联原有判据且不改动原计划',()=>{
  const original=JSON.stringify(products);const r=analyzeEvent({...e,kinds:['failure'],productId:'p',stepId:'s',hazardId:'h'},products)!;
  assert.match(r.advice.join(),/行动准则：原判据/);assert.equal(JSON.stringify(products),original);
});
test('不接受串产品、工序或危害',()=>{
  const scoped={...e,productId:'p',stepId:'s',hazardId:'h'};
  for(const k of ['productId','stepId','hazardId'])assert.equal(analyzeEvent({...scoped,[k]:'other'},products),null);
});
test('拒绝空事件、异常日期、无父级工序及重复类型',()=>{
  for(const x of [{kinds:[]},{summary:' '},{date:'2026-02-30'},{stepId:'s'},{kinds:['failure','failure']}])assert.equal(eventSchema.safeParse({...e,...x}).success,false);
});
