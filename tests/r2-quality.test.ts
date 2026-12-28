import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import manifest from '../benchmark/samples/manifest.json';
import {screenPlan,identifyCandidate} from '../src/modules/professional/professionalEngine';
import {materials} from '../src/lib/foodMaterials';
import {receivingRules} from '../src/modules/screening/materialRules';
import {analyzeEvent,compareRecord,type ReanalysisInput} from '../src/modules/reanalysis/reanalysis';
import {qualitySchema,validLinks,proofReview,subject} from '../src/modules/screening/qualityContext';
import {materialDelta,stepClass} from '../src/modules/screening/qKnowledge';
import {COMMON_STEP_NAMES} from '../src/domain/hazard/hazardLibrary';
import {catalog} from '../src/lib/hazardKnowledge';
test('浏览器端接收投影与已核定知识的条件、来源和描述逐条一致',()=>{
 const original=catalog().filter(x=>x.when.原料接收===true&&Object.keys(x.when).length===2);
 assert.deepEqual(receivingRules,original.map(({id,category,hazard,pathway,when,refs,reason})=>({id,category,hazard,pathway,when,refs,reason})));
});
const event:ReanalysisInput={summary:'核对',date:'',kinds:['information'],term:'黄曲霉毒素',productId:'p',stepId:'0',hazardId:'h',details:{}};
const h={id:'h',description:'金属碎片',type:'PHYSICAL',severity:'LOW',likelihood:'RARE',controlMethod:'金属检测',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null};
function make(names:string[],items:string[]=[]){return {id:'p',name:'甲',foodCategory:null,foodSubcategory:null,ingredients:items.map((name,i)=>({id:String(i),name,isAllergen:false})),processSteps:names.map((name,i)=>({id:String(i),name,hazards:[] as typeof h[]}))};}
const route=(step:string,previous:string[]=[],inputs:string[]=[])=>({step,previous,inputs,rework:[] as string[],line:'',equipment:''});
test('通用工序全覆盖且排除旧错误描述',()=>{
 const steps=screenPlan([make([...COMMON_STEP_NAMES])])[0].steps;
 for(const s of steps){assert.ok(s.candidates.length);assert.doesNotMatch(s.candidates.map(c=>c.description).join(),/原料温度滥用|油过热或劣化产生的丙烯酰胺|冷冻温度控制不当导致病原体存活|过敏原或添加剂配比错误|水分活度（Aw）降低不足导致病原体存活/);}
});
test('231物料按接收候选经真实描述向再分析回查，覆盖23条规则',()=>{
 const seen=new Set<string>();
 for(const m of materials){const p=make(['原料验收'],[m.name]);
 for(const c of screenPlan([p])[0].steps[0].candidates){const rule=receivingRules.find(r=>c.basis.some(b=>b.startsWith(r.id+' · ')));if(!rule)continue;
 assert.deepEqual(c.materialIds,['0']);assert.equal(identifyCandidate(c.description).name,rule.hazard);
 p.processSteps[0].hazards=[{...h,description:c.description,type:c.type}];
 const report=analyzeEvent({...event,term:rule.hazard},[p])!;
 assert.match(report.advice.join(),/同产品名称/);assert.doesNotMatch(report.advice.join(),/名称不一致/);seen.add(rule.id);
 }}assert.equal(seen.size,23);assert.equal(materials.length,231);
});
test('工序只接受已核别名，不把否定及无关括注当作同义',()=>{
 for(const name of ['金检','金属检测 CCP2','金属检测\nCCP2','Metal Detection'])assert.equal(stepClass(name),'金属检测');
 for(const name of ['不包装','包材验收','包装后冷藏','金属检测失败'])assert.equal(stepClass(name),undefined);
 const p=make(['验收']);p.processSteps[0].hazards=[{...h,description:'黄曲霉毒素（不存在）'}];assert.match(analyzeEvent(event,[p])!.advice.join(),/未匹配独立名称/);
});
test('未勾选大豆仍提示，玉米不直接继承干玉米结论',()=>{
 const x=screenPlan([make(['原料验收','贴标'],['大豆','玉米'])])[0];assert.match(x.steps[1].questions.join(),/大豆.*未标记/);assert.doesNotMatch(JSON.stringify(x),/AF-2 ·/);
});
test('验收点和分支隔离、返工另列、禁止跨产品和普通循环',()=>{
 const p=make(['原料验收','原料验收','热处理','包装'],['花生','苹果']);const q={routes:[route('0',[],['0']),route('1',[],['1']),route('2',['0']),{...route('3',['1']),rework:['2']}],evidence:[]};
 const s=screenPlan([{...p,intendedUse:'开袋即食',qualityContext:q}])[0].steps;
 assert.match(JSON.stringify(s[0]),/黄曲霉毒素/);assert.doesNotMatch(JSON.stringify(s[1]),/黄曲霉毒素/);assert.match(s[3].questions.join(),/标明即食.*返工来源/);assert.doesNotMatch(s[3].questions.join(),/前方列有热加工/);
 assert.ok(validLinks(q,p));q.routes[0].previous=['2'];assert.ok(!validLinks(q,p));q.routes[0].previous=['外国工序'];assert.ok(!validLinks(q,p));
});
test('其余四项条件型规则仅在所需事实齐备时提示，未填写不等于否',()=>{
 const p=make(['原料验收','混合/调配']);
 const dry={人食用低水分食品:true,已核对CXC75修正2018第2点1节范围:true};
 const check=(first:Record<string,boolean>)=>screenPlan([{...p,qualityContext:{evidence:[],routes:[{...route('0'),facts:first},{...route('1'),facts:{...dry,加工步骤:true,存在金属对金属接触:true,已过病原降低步骤:true,产品暴露于加工环境:true,本步添加配料:true}}]}}])[0].steps;
 const [a,b]=check(dry);assert.doesNotMatch(JSON.stringify(a),/LM-3/);
 for(const id of ['PHY-1','LM-1','LM-2'])assert.ok(JSON.stringify(b).includes(id));
 assert.match(JSON.stringify(check({...dry,路线含病原降低步骤:false})[0]),/LM-3/);
});
test('控制机理与效果冲突、证据过期和缺项',()=>{
 const e={hazard:'h',subject:subject(h),pathway:'foreign.machine',procedure:'P',validation:'',execution:'E',effect:'E',result:'冲突' as const};
 assert.match(proofReview(h,e).join(),/效果证据冲突.*能力依据.*引用相同.*检出不等于剔除/);
 assert.match(proofReview({...h,controlMethod:'更换'},e).join(),/已变化/);
 assert.ok(!qualitySchema.safeParse({routes:[],evidence:[{...e,verified:true}]}).success);
});
test('变更差异不凭原料退出就建议删除危害',()=>{
 assert.match(materialDelta('大豆','花生'),/黄曲霉毒素.*不据此删除/);assert.match(materialDelta('大豆','玉米'),/干玉米/);
});
test('范围快照记录严重度、可能性、配方和新条目，全计划不混用结论',()=>{
 const p=make(['包装'],['花生']);p.processSteps[0].hazards=[{...h}];const e={...event,term:'金属碎屑',productId:'',stepId:'',hazardId:''};const r=analyzeEvent(e,[p])!;
 assert.match(r.advice.join(),/全计划名称.*甲/);p.processSteps[0].hazards[0].severity='HIGH';p.processSteps[0].hazards[0].likelihood='LIKELY';p.ingredients[0].name='大豆';p.processSteps[0].hazards.push({...h,id:'new'});
 const d=compareRecord(JSON.parse(JSON.stringify(r)),e,[p]).join();for(const v of ['严重程度','发生可能性','配方','新增危害'])assert.ok(d.includes(v));
});
test('共线共设备同原料仅提供线索，不继承控制',()=>{
 const p={...make(['包装'],['花生']),qualityContext:{routes:[{...route('0'),line:'L1',equipment:'A'}],evidence:[]}};
 const r=analyzeEvent({...event,hazardId:''},[p,{...p,id:'b',name:'乙'}])!;assert.match(r.advice.join(),/乙.*同名原料.*共线.*共用设备/);assert.equal(r.range.filter(x=>x.label==='乙').length,0);
});
test('产品单设范围不与企业默认混合，校验历史范围与资料性质',()=>{
 const p=make(['包装']);const [a,b]=screenPlan([p,{...p,id:'b',qualityContext:{routes:[],evidence:[],scope:{market:'美国市场',activity:'仓储',regime:'FSIS',asOf:'2026-12-16'}}}],{market:'中国境内'});
 assert.deepEqual(a.profiles.filter(x=>x.relevant).map(x=>x.id),['GB','CXC']);assert.deepEqual(b.profiles.filter(x=>x.relevant).map(x=>x.id),['CXC','FSIS']);assert.match(b.applicability.reason,/温控责任/);assert.match(a.profiles[0].checks.join(),/资料性附录/);
});
const cases:Record<string,[string,RegExp][] >={CN02:[['R12 ["内包材验收（铝碗、铝盖）"',/重金属/]],CN03:[['R5 ["称量/溶胶',/添加剂/],['R6 ["称量/配液',/营养强化剂/]],CN04:[['R118 ["金属检测',/金属异物/]]};
for(const sample of manifest.samples)test('公开分层筛查 '+sample.id,()=>{
 const file='text.md' in sample.sha256?'text.md':'text.txt';const lines=readFileSync(`benchmark/samples/${sample.id}/${file}`,'utf8').split(/\r?\n/);
 if(cases[sample.id])for(const [start,expected] of cases[sample.id]){
   const line=lines.find(x=>x.startsWith(start))!;assert.ok(line);const [name,raw]=JSON.parse(line.slice(line.indexOf('[')));assert.match(raw,expected);
   const p=make([name]);const c=screenPlan([p])[0].steps[0].candidates.find(x=>expected.test(x.description));assert.ok(c);
   p.processSteps[0].hazards.push({...h,description:c.description,type:c.type});assert.match(analyzeEvent({...event,term:c.description},[p])!.advice.join(),/同产品名称/);
 }else{
   const actual=lines.find(x=>/^(Packaging|COOLING|称量)$/i.test(x.trim()));
   const context=lines.find(x=>x.length>25&&/packaging|cutting|labeling|storage|包装|热处理|称量/i.test(x));
   if(actual){const s=screenPlan([make([actual])])[0].steps[0];assert.ok(s.candidates.length);}
   if(context){const s=screenPlan([make([context])])[0].steps[0];assert.equal(s.candidates.length,0);assert.ok(s.questions.length);}
   assert.ok(actual||context);
 }
});
