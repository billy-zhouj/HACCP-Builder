import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {screenPlan} from '../src/modules/professional/professionalEngine';
import {scopeSchema} from '../src/domain/screening/screenContext';
import {analyzeEvent,compareRecord,eventSchema,type ReanalysisInput} from '../src/modules/reanalysis/reanalysis';
const product={id:'p',name:'产品甲',foodCategory:null,foodSubcategory:null,intendedUse:'即食',ingredients:[{id:'i',name:'核桃',isAllergen:false}],processSteps:['原料验收','加热/热处理','混合/调配','包装'].map((name,i)=>({id:String(i),name,hazards:[]}))};
const view=screenPlan([product],{market:'中国境内',regime:'FSIS',asOf:'2099-01-01'},[{templateKey:'sanitation',title:'清洁程序',isCustom:false}])[0];
test('境内筛查不套用美国范围，越界日期不认定版本',()=>{
  assert.deepEqual(view.profiles.filter(p=>p.relevant).map(p=>p.id),['GB','CXC']);
  assert.match(view.profiles[0].checks.join(),/暂无对应日期快照/);
  assert.equal(scopeSchema.safeParse({asOf:'2026-02-30'}).success,false);
});
test('FDA 与 FSIS 按企业填报分别筛选，豁免不自动成立',()=>{
  for(const regime of ['FDA','FSIS']){
    const r=screenPlan([product],{market:'美国市场',regime,exemption:'拟适用'})[0];
    assert.deepEqual(r.profiles.filter(x=>x.relevant).map(x=>x.id),['CXC',regime]);assert.equal(r.applicability.state,'UNKNOWN');assert.match(r.applicability.reason,/豁免条件/);
  }
});
test('核桃按树坚果候选并标明证据状态，不把杏仁歧义消解成树坚果',()=>{
  assert.match(view.steps[0].candidates.flatMap(c=>c.basis).join(),/AF-3.*核桃.*(摘要一致|原件缺失)/);
  const r=screenPlan([{...product,ingredients:[{id:'i',name:'杏仁',isAllergen:false}]}])[0];
  assert.doesNotMatch(r.steps[0].candidates.flatMap(c=>c.basis).join(),/AF-3/);
});
test('即食与非即食不作子串匹配；热加工不等于已控制',()=>{
  assert.match(view.steps[2].questions.join(),/处理后添加.*标明即食/);
  const r=screenPlan([{...product,intendedUse:'非即食'}])[0];
  assert.doesNotMatch(r.steps[2].questions.join(),/标明即食/);assert.match(r.steps[0].questions.join(),/不自动降低/);
});
test('前提方案仅提示文档线索，不能继承其他工序程序',()=>{
  assert.match(view.steps[2].questions.join(),/清洁程序.*不证明有效/);assert.doesNotMatch(view.steps[0].questions.join(),/清洁程序/);
});
const e:ReanalysisInput={kinds:['information'],term:'金属碎屑',summary:'风险信息',date:'',productId:'p',stepId:'s',hazardId:'h',details:{}};
const row={id:'h',description:'金属碎片',significance:'NO',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null};
const products=[{id:'p',name:'甲',processSteps:[{id:'s',name:'切割',hazards:[row]}]},{id:'q',name:'乙',processSteps:[{id:'q1',name:'其他工序',hazards:[row]}]}];
test('同义词匹配不跨产品，非显著理由复核',()=>{
  const text=analyzeEvent(e,products)!.advice.join();assert.match(text,/复查非显著理由/);assert.doesNotMatch(text,/其他工序/);
});
test('已实施变更与原因假设分别呈现，隐藏字段不保存',()=>{
  const raw={...e,term:undefined,kinds:['change','failure'],area:'工艺或设备',stage:'已实施',cause:'监控失灵',details:{before:'旧设备',after:'新设备'}};
  const text=analyzeEvent(eventSchema.parse(raw),products)!.advice.join();assert.match(text,/首次使用.*旧设备 → 新设备.*原因假设.*校准/);
  assert.equal(eventSchema.safeParse({...raw,kinds:['failure']}).success,false);
});
function sample(id:string,start:string){
  const lines=readFileSync(`benchmark/samples/${id}/text.txt`,'utf8').split(/\r?\n/).filter(x=>x.startsWith(start));
  assert.equal(lines.length,1);return JSON.parse(lines[0].slice(lines[0].indexOf('['))) as string[];
}
test('CN02 内包材验收：复合描述不按重金属子串继承控制',()=>{
  const cells=sample('CN02','R12 ["内包材验收（铝碗、铝盖）", "化学性危害：重金属超标"');
  const r=analyzeEvent({...e,term:'重金属'},[{id:'p',name:'CN02',processSteps:[{id:'s',name:cells[0],hazards:[{...row,description:cells[1],controlMethod:cells[5]}]}]}])!;
  assert.match(r.advice.join(),/未匹配独立名称.*不自动沿用/);assert.match(r.baseline!.控制措施,/供方/);
});
test('CN03 两道称量工序同名危害，保留两条线索且快照按工序隔离',()=>{
  const a=sample('CN03','R5 ["称量/溶胶\\n", "添加剂/营养强化剂超标"'),b=sample('CN03','R6 ["称量/配液", "添加剂/营养强化剂超标"');
  const p={id:'p',name:'CN03',processSteps:[a,b].map((x,i)=>({id:i?'s2':'s',name:x[0],hazards:[{...row,id:i?'h2':'h',description:x[1],verificationProcedure:''}]}))};
  const input={...e,term:a[1]};const saved=analyzeEvent(input,[p])!;
  assert.match(saved.advice.join(),/称量\/溶胶[\s\S]*称量\/配液/);
  p.processSteps[1].hazards[0].verificationProcedure='另一步';assert.deepEqual(compareRecord(saved,input,[p]),[]);
  p.processSteps[0].hazards[0].verificationProcedure='本步';assert.deepEqual(compareRecord(saved,input,[p]),['验证：未填 → 本步']);
});
test('CN04 金属检测：原措施保留，删除后不按名称重绑',()=>{
  const x=sample('CN04','R118 ["金属检测\\nCCP2"');
  const p={id:'p',name:'CN04',processSteps:[{id:'s',name:x[0],hazards:[{...row,description:x[1],significance:'YES',controlMethod:x[7]}]}]};
  const r=analyzeEvent(e,[p])!;assert.match(r.baseline!.控制措施,/标准测试块/);
  p.processSteps[0].hazards[0].id='another';assert.match(compareRecord(r,e,[p]).join(),/不可定位/);
});
