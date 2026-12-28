import test from 'node:test';
import assert from 'node:assert/strict';
import {screenPlan} from '../src/modules/professional/professionalEngine';
import {stepClass} from '../src/modules/screening/qKnowledge';
function run(names:string[],raw:string[],use='即食',category='其他',routes:unknown[]=[]){
 const p={id:'p',foodCategory:category,foodSubcategory:null,intendedUse:use,qualityContext:{use,routes,evidence:[]},ingredients:raw.map((name,i)=>({name,id:String(i),isAllergen:false})),processSteps:names.map((name,i)=>({name,id:String(i),hazards:[]}))};
 const before=structuredClone(p); const out=screenPlan([p])[0].steps;assert.deepEqual(p,before);return out;
}
const text=(s:ReturnType<typeof run>[number])=>s.candidates.map(c=>c.description).join();
const link=(step:string,previous:string[]=[],inputs:string[]=[])=>({step,previous,inputs,line:'',equipment:'',rework:[]});
test('陌生配方：配方内原料可识别，设备与包材不作食材',()=>{
 const r=run(['紫薯泥验收','设备验收','包材验收','不切片'],['紫薯泥']);assert.ok(text(r[0]));
 for(const s of r.slice(1)){assert.equal(text(s),'');assert.match(s.questions.join(),/无候选|未生成候选/)}
});
test('鱼种和多点验收隔离',()=>{
 const r=run(['金枪鱼验收','鳕鱼验收'],['金枪鱼','鳕鱼']); assert.match(text(r[0]),/组胺/); assert.doesNotMatch(text(r[1]),/组胺/);assert.deepEqual(r[0].candidates.find(c=>c.description.includes('组胺'))?.materialIds,['0']);
});
test('绑定冲突不借用其他原料',()=>{
 const s=run(['金枪鱼验收'],['金枪鱼','苹果汁'],'即食','其他',[link('0',[],['1'])])[0];assert.doesNotMatch(text(s),/组胺|展青霉素/);assert.match(s.questions.join(),/核对配方/);
});
test('熟鸭切片仅关联可达的上游，未暴露和非即食不套用即食暴露线索',()=>{
 const n=['蒸煮','切片'],m=['鸭肉']; const out=(use:string,prev:string[],exposed=true)=>run([...n,'称量'],m,use,'熟肉制品',[link('0'),{...link('1',prev),facts:{产品暴露于加工环境:exposed}},link('2',['0'])])[1];
 assert.match(text(out('即食',['0'])),/李斯特/);for(const x of [out('即食',[]),out('非即食',['0']),out('即食',['0'],false)])assert.doesNotMatch(text(x),/李斯特/);
});
test('真实分类编码：罐头与不含罐头的预制水产分开',()=>{
 const check=(foodSubcategory:string)=>text(screenPlan([{id:'p',foodCategory:'09.0',foodSubcategory,ingredients:[],processSteps:[{name:'杀菌',id:'s',hazards:[]}]}])[0].steps[0]);
 assert.match(check('09.05'),/商业无菌/);assert.doesNotMatch(check('09.03'),/商业无菌/);
 assert.match(text(run(['调配'],['水'],'即食','14.0')[0]),/清洗剂/);
});
test('饮料杀菌不直接等于罐藏商业无菌',()=>{assert.doesNotMatch(text(run(['杀菌'],['椰汁'],'即食','饮料')[0]),/商业无菌/)});
test('其他冷链表述与否定词分离',()=>{assert.match(text(run(['冷冻配送'],['虾仁'],'非即食')[0]),/回温/);assert.equal(stepClass('无需冷冻配送'),undefined)});
test('生制馄饨即食用途冲突应显式询问',()=>{const s=run(['成型','速冻','贴标'],['牛肉'],'即食','生制速冻食品');assert.match(s[2].questions.join(),/即食.*核实/);assert.doesNotMatch(text(s[2]),/充分加热/)});
