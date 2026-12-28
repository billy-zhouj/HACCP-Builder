import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {screenPlan} from '../src/modules/professional/professionalEngine';
import {controlWarnings} from '../src/domain/screening/planControls';
import {buildPlanDocx} from '../src/modules/export/legacyDocx';
import {parsePlan,fields} from '../src/lib/planImport';
import {parseEnterpriseFile} from '../src/lib/enterpriseParse';
import {importAdvice} from '../src/modules/imports/importAdvice';
import {analyzeEvent,eventSchema} from '../src/modules/reanalysis/reanalysis';
import {canExportPlan} from '../src/modules/plans/entitlements';

const bad={id:'h',type:'PHYSICAL',description:'金属碎片',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null,significance:'YES',managementMode:'CCP',controlMethod:'金属检测与剔除',criticalLimit:'正常即可',monitoringTasks:[{target:'剔除装置',method:'看一下',frequency:'偶尔',owner:'操作员',record:'金检表'}]};
const product={id:'p',name:'花生饼干',foodCategory:null,foodSubcategory:null,intendedUse:'开袋即食',ingredients:['花生仁','小麦粉','鸡蛋','奶粉'].map((name,i)=>({name,id:String(i),isAllergen:false})),processSteps:['花生仁验收','配料称量','调粉','隧道炉烘烤','自然冷却','金检','内包装','标签核对'].map((name,i)=>({name,id:String(i),order:i+1,hazards:i===5?[bad]:[]}))};
test('车间工序逐项匹配，不默认使用强化剂',()=>{
 const steps=screenPlan([product])[0].steps;
 const descriptions=steps.map(s=>s.candidates.map(c=>c.description).join('|'));
 [/黄曲霉毒素/,/过敏原/,/过敏原/,/病原体存活/,/再污染/,/金属/,/包装/,/声明/].forEach((pattern,i)=>assert.match(descriptions[i],pattern));
 assert.doesNotMatch(descriptions.join('|'),/营养强化剂|食品添加剂/);
 assert.match(steps.flatMap(s=>s.questions).join('|'),/未标记过敏原/);
});
test('CCP、OPRP 提醒仅检查当前判据，明确频率不误报',()=>{
 const warnings=controlWarnings(bad).join('|');
 for(const re of [/关键限值：判据/,/监控方法不明确/,/频率不可复现/,/判定依据/])assert.match(warnings,re);
 const op={...bad,managementMode:'OPRP',actionCriterion:'合格',monitoringTasks:[{...bad.monitoringTasks[0],frequency:'开机时及每次换产后'}]};
 assert.match(controlWarnings(op).join('|'),/行动准则：判据/);
 assert.doesNotMatch(controlWarnings(op).join('|'),/频率不可复现|关键限值：判据/);
 assert.equal(canExportPlan(),true);
});
test('错误计划导出再导入，三处模糊内容须定位到原文',async()=>{
 const plan={name:'车间计划',products:[product],vendors:[],sops:[],haccpTeamMembers:[],recallContacts:[],mockRecallRecords:[]};
 const doc=await buildPlanDocx(plan as unknown as Parameters<typeof buildPlanDocx>[0]);
 const r=await parsePlan('车间计划.docx',new Uint8Array(doc));
 const out=importAdvice({...r,sourceFile:r});
 for(const text of ['正常即可','看一下','偶尔'])assert.ok(out.findings.some(f=>f.kind==='建议修订'&&f.raw.includes(text)&&r.anchors[f.index].at===f.at),text+JSON.stringify(r.anchors.filter(a=>a.raw.includes(text))));
});
test('排除列位不确定、空白与示例，重复主题只提示一次',()=>{
 const anchors=['偶尔','', '金检机','金检机'].map((raw,i)=>({raw,at:`T1R${i+1}C1`,heading:'',field:'monitor.frequency'}));
 const batch={anchors,issues:['T1R1 列位待核'],sourceFile:{template:false}};
 const out=importAdvice(batch);assert.equal(out.held,2);assert.deepEqual(out.findings.map(f=>f.kind),['对照核实']);
 assert.equal(importAdvice({...batch,sourceFile:{template:false,example:true}}).findings.length,0);
});
for(const [id,count] of Object.entries({CN01:1404,CN02:1076,CN03:1509,CN04:2370}))test(id+' 企业入口样本定位',async()=>{
 const dir=`benchmark/samples/${id}/`,name=readdirSync(dir).find(f=>/\.(pdf|docx)$/i.test(f))!;
 const r=await (/\.pdf$/i.test(name)?parseEnterpriseFile:parsePlan)(name,new Uint8Array(readFileSync(dir+name)));
 assert.equal(r.anchors.length,count);assert.ok(r.anchors.every(a=>!a.field||fields.some(f=>f.key===a.field)));
 const out=importAdvice({...r,sourceFile:r});assert.ok(out.findings.length>0);assert.ok(out.reviewed>0);
 for(const f of out.findings)assert.equal(r.anchors.at(f.index)?.at,f.at);
 console.log(id,'规则检查',out.reviewed,'暂缓',out.held,'修订',out.findings.filter(f=>f.kind==='建议修订').length);
});
function report(kind:string,details:Record<string,string>){
 const input=eventSchema.parse({summary:'复核',date:'',productId:'p',stepId:'',hazardId:'',kinds:[kind],details,...(kind==='change'?{area:'供应商或原料'}:{})});
 const copy=structuredClone(product);const out=analyzeEvent(input,[copy]);assert.deepEqual(copy,product);return out!.advice.join('|');
}
test('原料变更：替代物不同，建议不同',()=>{
 const change=(after:string)=>report('change',{before:'大豆',after});assert.notEqual(change('花生'),change('玉米'));assert.match(change('花生'),/黄曲霉毒素/);
});
test('预警：回查验收或包装',()=>{
 assert.match(report('information',{information:'花生黄曲霉毒素预警',source:'供方'}),/花生仁验收.*抽样代表性/);
 assert.match(report('information',{information:'包装材料迁移预警',source:'供方'}),/内包装.*迁移试验/);
});
test('投诉：区分已出货和未发货、异物与标签',()=>{
 assert.match(report('incident',{incident:'金属丝投诉',lots:'A已出货'}),/金检.*金属碎片.*已出货线索/);
 const out=report('incident',{incident:'漏标花生',lots:'B尚未发货'});assert.match(out,/标签核对.*换卷.*未出货线索/);assert.doesNotMatch(out,/已出货线索/);
});
test('控制失效：设备、记录、标签不混判',()=>{
 assert.match(report('failure',{control:'金检机',failure:'剔除装置失灵'}),/上次成功测试/);
 const gap=report('failure',{control:'金检机',failure:'记录缺页'});assert.match(gap,/不倒填/);assert.doesNotMatch(gap,/剔除异常线索/);
 assert.match(report('failure',{control:'标签核对',failure:'错版'}),/首件、换卷/);
});
