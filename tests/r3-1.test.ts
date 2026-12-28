import test from 'node:test';
import {projectFamily} from '../src/modules/professional/facts/family';
import {parsePart} from '../src/modules/professional/facts/composition';
import assert from 'node:assert/strict';
import {project, type Input} from '../src/modules/professional/facts';
import {previewReview} from '../src/modules/professional/facts/review';
test('临时确认保留依据，拒绝不反推否定，不改变输入',()=>{
 const r=run({packagingType:'瓶装'}),before=structuredClone(r),id=r.edges[0].id;
 const f=r.facts.find(x=>x.predicate==='包装')!;
 const v=previewReview(r,{[id]:'accept',[f.id]:'accept'});
 assert.equal(v.edges[0].confirmed,true);assert.ok(v.facts.some(x=>x.id===f.id&&x.state==='confirmed'&&x.sources.length===2));
 assert.deepEqual(previewReview(r,{[id]:'decline'}).edges,r.edges);assert.deepEqual(r,before);
});
test('否定加工不推断接触物',()=>assert.equal(run({processSteps:[{id:'s',name:'不进行清洗'},{id:'b',name:'不挂冰衣'}]}).edges.length,0));
test('冲突包装不进入情景',()=>{const r=run({packagingType:'真空、不采用真空'});assert.equal(r.packaging.length,0);assert.ok(r.facts.some(f=>f.state==='conflict'));});
const scope={tenant:'t',plan:'p',product:'a',scenario:'base'};
const base:Input={id:'a',name:'冷冻鸡肉',ingredients:[{id:'m',name:'三聚磷酸钠'}],processSteps:[{id:'s',name:'配料混合'},{id:'b',name:'包装'}]};
const run=(change:Partial<Input>={})=>project({...base,...change},scope,'1');
const recipe=(name:string)=>run({ingredients:[{id:'m',name}]});
test('嵌套配料保留层级：带入的膨松剂不新增配方和投入边',()=>{
 const r=recipe('夹心（配料：预拌粉[小麦粉,碳酸氢钠]、乳粉、糖粉）');
 assert.equal(r.composition[0].part.children[0].children.length,2);
 assert.deepEqual(r.allergens.map(a=>a.group),['小麦','乳']);
 assert.ok(r.allergens.every(a=>a.origin==='子成分'&&r.facts.some(f=>f.id===a.source)));
 assert.equal(r.materials.filter(m=>m.registered).length,1);assert.ok(!r.edges.some(e=>e.from==='m'));
 assert.ok(r.questions.some(q=>q.includes('仅随复合配料')));
});
test('括注别名和规格不拆成子配料',()=>{
 for(const name of ['食盐（海盐）','芝士粉【再制干酪】','可可粉(30%)'])assert.equal(parsePart(name).children.length,0);
});
test('含糊、否定、共线及破损括注不当作直接来源',()=>{
 for(const name of ['可能含花生','植物黄油','鸡蛋味香精','基料（不含牛奶、鸡蛋）','基料（牛奶、鸡蛋]','基料（与花生共线、牛奶）'])assert.equal(recipe(name).allergens.length,0);
});
test('登记角色优先，未勾选与名称候选不互相覆盖',()=>{
 const r=run({ingredients:[{id:'m',name:'蛋清',functionalRole:'企业辅料',isAllergen:false}]});
 assert.equal(r.materials[0].role,'企业辅料');assert.equal(r.allergens[0].conflict,true);
 assert.ok(r.facts.some(f=>f.predicate==='isAllergen'&&f.value===false));
});
test('包装材质与形态保留，否定和不确定项除外',()=>{
 assert.deepEqual(run({packagingType:'卷膜、PET透明盒、注塑盒、铁罐、可能散装、不采用真空'}).packaging,['卷膜','PET盒','注塑盒','铁罐']);
});
test('来源和状态分层，不由名称猜定物种',()=>{
 const x=recipe('冷冻养殖草鱼片');assert.deepEqual(x.profilesByMaterial[0].states,['冷冻','养殖']);assert.equal(x.profilesByMaterial[0].species,'草鱼');
 assert.equal(recipe('鱼胶').profilesByMaterial[0].species,undefined);assert.equal(recipe('鱼胶').allergens[0].group,'鱼');
});
test('未知商品名可用企业规格补充，保留多用途，不虚构角色',()=>{
 const r=run({ingredients:[{id:'m',name:'基料甲',evidence:{category:'fruit',state:'冻干',uses:['浸泡','配料'],specification:'企业规格A'}}]});
 assert.equal(r.materials[0].role,'待辨识');assert.equal(r.profilesByMaterial[0].path[0],'植物源');assert.equal(r.facts.filter(f=>f.predicate==='登记用途').length,2);
});
test('营养角色与实际用途分离，复合带入不直接投料',()=>{
 const r=run({name:'维生素DE钙补充剂',ingredients:[{id:'m',name:'预拌粉（VD3、柠檬酸钙）'}]});
 assert.equal(r.issues.length,1);assert.match(r.issues[0].text,/维生素E/);assert.ok(r.constituents.every(x=>x.indirect));assert.equal(r.constituents.length,2);
 assert.equal(recipe('乳酸锌').allergens.length,0);assert.deepEqual(recipe('VE').profilesByMaterial[0].functions,['营养成分来源','抗氧化']);
});
test('负面或不确定成分不填补来源缺口',()=>{
 for(const name of ['可能含VD','不含VD','VD味香精','未添加VD'])assert.equal(recipe(name).constituents.length,0);
});
test('限制人群与一般消费者冲突，补充证据触发指标对照',()=>{
 const r=run({name:'锌补充剂',ingredients:[{id:'m',name:'葡萄糖酸锌'}],indicators:'维生素E',intendedConsumer:'适宜人群：成人；不适宜人群：孕妇及乳母',analysisConsumer:'一般消费者'});
 assert.deepEqual(r.people.exclude,['孕妇及乳母']);assert.deepEqual(r.issues.map(x=>x.code).sort(),['audience','indicator','source']);
});
test('仅明确列出配套组件才提出配对，外包材验收不默认直接接触',()=>{
 const r=run({packagingType:'铝碗、礼盒',packageDetails:'铝盖、勺子',processSteps:[{id:'s',name:'外包装材料验收'}]});
 assert.equal(r.pair?.confirmed,false);assert.equal(r.components.length,4);assert.equal(r.edges.length,0);
 assert.equal(run({packagingType:'铝碗',packageDetails:'不使用铝盖'}).pair,null);assert.equal(run({packagingType:'铝碗'}).pair,null);
});
test('冲突分类不擅用推断成分，显式信息保留',()=>{
 const r=run({ingredients:[{id:'m',name:'碳酸钙',functionalRole:'企业登记',evidence:{category:'fruit'}}]});
 assert.ok(r.profilesByMaterial[0].conflict);assert.equal(r.constituents.length,0);assert.equal(r.materials[0].role,'企业登记');
});
const familyScope={tenant:'t',plan:'p',scenario:'trial'};
test('共性建议不覆盖产品，缺配方不借用相邻产品，问题合并保留归属',()=>{
 const p={...base,ingredients:[{id:'m',name:'腰果'}],packagingType:'袋装'};
 const rows=[p,{...base,id:'second',ingredients:[]}];const before=structuredClone(rows);
 const f=projectFamily(rows,familyScope,'v',{packagingType:'铁罐'});
 assert.deepEqual(rows,before);assert.deepEqual(f.rows[0].proposed,{});assert.equal(f.rows[1].proposed.packagingType,'铁罐');
 assert.equal(f.rows[1].missingRecipe,true);assert.equal(f.rows[1].allergens.length,0);assert.equal(f.rows[0].allergens[0].group,'坚果');
 assert.ok(f.queue.some(q=>q.ids.length===2));assert.deepEqual(f.queue.find(q=>q.text.includes('腰果'))?.ids,['a']);
});
test('拒绝跨计划与重复产品',()=>{
 assert.throws(()=>projectFamily([base,base],familyScope,'v'));assert.throws(()=>projectFamily([{...base,planId:'q'}],familyScope,'v'));
});
test('花生与坚果不混并，未知保留',()=>{
 assert.equal(recipe('花生仁').allergens[0].group,'花生');assert.equal(recipe('核桃仁').allergens[0].group,'坚果');
 assert.equal(recipe('未知基料').materials[0].role,'待辨识');
});
test('组合情景不做笛卡尔积',()=>{
 const r=run({packagingType:'托盘或散装',intendedUse:'即食或加热后食用'});
 assert.deepEqual(r.packaging,['托盘','散装']); assert.equal(r.uses.length,2);assert.ok(r.questions.some(x=>x.includes('对应')));
});
test('否定、不确定与非即食不反向推断',()=>{
 const r=run({packagingType:'不采用真空包装，托盘包装，可能散装',intendedUse:'非即食'});
 assert.deepEqual(r.packaging,['托盘']);assert.deepEqual(r.uses,['非即食']);
 assert.ok(r.facts.some(f=>f.value==='真空'&&f.polarity==='negative'));
});
test('配料别名与关联只作候选',()=>{
 const r=run();assert.equal(r.materials[0].identity,'磷酸盐类');assert.ok(r.edges.some(e=>e.from==='m'&&e.to==='s'&&!e.confirmed));
});
test('配方水与清洗水不合并，接触材料不写入配方',()=>{
 const r=run({ingredients:[{id:'w',name:'水'}],processSteps:[{id:'c',name:'清洗'},{id:'b',name:'封口'}]});
 assert.equal(r.materials.filter(m=>m.registered).length,1);assert.ok(!r.edges.some(e=>e.from==='w'&&e.to==='c'));assert.ok(r.edges.filter(e=>e.kind==='contact').length===2);
});
test('已有投入关系优先，禁止猜测其他分支',()=>{
 const r=run({qualityContext:{routes:[{step:'b',inputs:['m']}]}});assert.deepEqual(r.edges.filter(e=>e.from==='m').map(e=>[e.to,e.confirmed]),[['b',true]]);
});
test('不完整路线不补边，越界拒绝',()=>{
 assert.ok(!run({qualityContext:{routes:[{step:'b',inputs:[]}]}}).edges.some(e=>e.from==='m'));
 assert.throws(()=>run({qualityContext:{routes:[{step:'b',inputs:['foreign']}]}}));assert.throws(()=>run({planId:'other'}));assert.throws(()=>run({id:'other'}));
});
test('不关联异种原料接收或清洁液配制',()=>{
 const r=run({ingredients:[...base.ingredients,{id:'meat',name:'鸡肉'}],processSteps:[{id:'s',name:'猪肉验收'},{id:'x',name:'消毒剂配制'}]});assert.equal(r.edges.length,0);
});
test('多投料点不自动选择',()=>assert.ok(!run({processSteps:[{id:'x',name:'调配'},{id:'y',name:'腌制'}]}).edges.some(e=>e.from==='m')));
test('无资料仍未知，来源完整，重放不修改对象',()=>{
 const before=structuredClone(base),r=run();assert.deepEqual(base,before);assert.deepEqual(run(),r);assert.ok(r.facts.some(f=>f.predicate==='市场'&&f.state==='unknown'));
 assert.ok(r.edges.every(e=>e.basis.length&&e.basis.every(id=>r.facts.some(f=>f.id===id&&f.sources.length))));
});
