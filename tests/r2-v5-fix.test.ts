import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeEvent,eventSchema} from '../src/modules/reanalysis/reanalysis';
const plan=(names:string[],desc:string[]=[])=>({id:'z',name:'测试产品',processSteps:names.map((name,i)=>({name,id:String(i),hazards:[{id:'h'+i,description:desc[i]||'待评估',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null}]}))});
function run(p:ReturnType<typeof plan>,details:Record<string,string>,term?:string,area?:string){
 const input=eventSchema.parse({productId:'z',stepId:'',hazardId:'',summary:'独立核查',date:'',term,area,kinds:[area?'change':term?'information':'failure'],details});
 const old=structuredClone(p);const r=analyzeEvent(input,[p])!;assert.deepEqual(p,old);return r.impacts.map(x=>x.stepId).sort();
}
for(const [control,target,other] of [
 ['冷冻配送','冷冻发运','快速冻结'],['冷藏运输','冷藏配送','冷藏储存'],['筛分','过筛','磨粉'],['预冷','快速降温','冷冻运输'],['二重卷封','封罐','压盖'],['压盖','封盖','卷封'],['金属探测','金探','内包装'],['工艺用水处理','水处理','清洗'],['快速冻结','单体速冻','冷冻储存'],['磨粉','粉碎','过筛']
])test('失效位置隔离 '+control,()=>assert.deepEqual(run(plan([target,other]),{control,failure:'运行异常'}),['0']));
for(const [term,yes,no] of [
 ['组胺','组胺积累','组胺风险已排除'],['展青霉素','展青霉素风险','青霉素残留'],['黄曲霉毒素','黄曲霉毒素污染','花生过敏原漏标'],['李斯特菌','分装后李斯特菌再污染','未检出李斯特菌'],['沙门氏菌','原料沙门氏菌污染','不涉及沙门氏菌'],['农药残留','茶叶农药残留','兽药残留']
])test('独立危害证据 '+term,()=>assert.deepEqual(run(plan(['甲','乙'],[yes,no]),{information:'来源通报'},term),['0']));
for(const f of ['未发生剔除异常','排除筛网破损','未发现泄漏','设备正常'])test('否定不定位 '+f,()=>assert.deepEqual(run(plan(['金检','筛选','旋盖']),{control:'金检',failure:f}),[]));
const change={before:'旧磨机',after:'更换研磨机'};
test('同名下游不同生产分支隔离',()=>{
 const p={...plan(['研磨','金检','金检']),qualityContext:{routes:['0','1','2'].map(step=>({step,previous:step==='1'?['0']:[],inputs:[],rework:[],line:'',equipment:''})),evidence:[]}};
 assert.deepEqual(run(p,change,undefined,'工艺或设备'),['0','1']);
});
test('无路线不按显示顺序传播',()=>assert.deepEqual(run(plan(['研磨','金检']),change,undefined,'工艺或设备'),['0']));
test('人工选错工序不能覆盖证据',()=>{
 const input=eventSchema.parse({productId:'z',stepId:'1',hazardId:'',summary:'运输',date:'',kinds:['failure'],details:{control:'冷冻运输',failure:'记录缺页'}});
 const r=analyzeEvent(input,[plan(['冷冻配送','速冻'])])!;
 assert.deepEqual(r.impacts.map(x=>x.stepId),['0']);assert.match(r.advice.join(),/所选工序未获/);
});
for(const m of ['紫薯泥','燕麦片','金枪鱼','杏仁'])test('不同接收点 '+m,()=>{
 const p={...plan([m+'验收','奶粉验收','包材验收']),ingredients:[{name:m,id:'a'},{name:'奶粉',id:'b'}]};
 assert.deepEqual(run(p,{before:m+'甲供方',after:m+'乙供方'},undefined,'供应商或原料'),['0']);
});
