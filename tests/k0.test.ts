import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bindSource,projectWithEvidence,resolveK0,type EvidenceBatch} from '../src/modules/professional/facts/k0';
import {project} from '../src/modules/professional/facts';
const ctx={tenant:'t',enterprise:'e',plan:'plan',scenario:'base',product:'p'};
const p={name:'样品',id:'p',ingredients:[],processSteps:[]};
function fixture(document='a',value='袋装'):EvidenceBatch{
 const text='包装：'+value;
 return {source:{tenant:'t',enterprise:'e',document,title:'说明',version:'1',kind:'declaration',status:'current',sha256:createHash('sha256').update(text).digest('hex'),blocks:[{locator:'段1',text}]},claims:[{subject:'p',predicate:'packagingType',value,mode:'single',locator:'段1',offset:3,quote:value,applies:'listed',range:{product:'p'},polarity:'positive',intent:'statement'}]};
}
const run=(...entries:EvidenceBatch[])=>projectWithEvidence(p,ctx,'1',entries);
function audit(){
 const policy=fixture('制度','应填写'),form=fixture('表单','表头'),log=fixture('记录','已检查');
 policy.source.kind='manual';form.source.kind='plan';log.source.kind='record';
 const base={procedure:'卫生程序',control:'清洁核查',form:'清洁表'};
 const fields=['时间','检查结果'];
 policy.claims=[{...policy.claims[0],link:{type:'procedure',procedure:base.procedure}},...fields.map(field=>({...policy.claims[0],intent:'requirement' as const,link:{type:'requirement' as const,...base,field}}))];
 form.claims=fields.map(field=>({...form.claims[0],link:{type:'column',form:base.form,field}}));
 log.claims=fields.map(field=>({...log.claims[0],link:{type:'entry',form:base.form,control:base.control,field,record:'r1'}}));
 return {policy,form,log};
}
test('C4 制度与空表均不能替代记录；不混入产品建议',()=>{
 const {policy,form,log}=audit();const r=run(policy,form);assert.equal(r.k0.controls[0].gaps.length,1);assert.equal(r.k0.controls[0].observations.length,0);
 const full=run(log,form,policy);assert.deepEqual(full.k0.controls[0].gaps,[]);assert.deepEqual(full.suggestions,[]);assert.equal(full.k0.controls[0].checks[0].requirements[0].anchor.document,'制度');
});
test('C4 缺失表头和程序分别提示，不能拼接两行补齐',()=>{
 const {policy,form,log}=audit();policy.claims.shift();form.claims.pop();const l=log.claims[1].link;if(l?.type==='entry')l.record='r2';
 const c=run(policy,form,log).k0.controls[0];assert.equal(c.gaps.length,4);assert.deepEqual(c.observations.map(o=>o.missing),[['检查结果'],['时间']]);
});
test('C4 非现行、跨产品、模板、误引用、未填值不作证据',()=>{
 const {policy,form,log}=audit();for(const update of [(x:EvidenceBatch)=>x.source.status='draft',(x:EvidenceBatch)=>x.source.kind='template',(x:EvidenceBatch)=>x.claims.forEach(c=>c.range.product='其他'),(x:EvidenceBatch)=>x.claims.forEach(c=>c.value='未在引用中出现'),(x:EvidenceBatch)=>x.claims.forEach(c=>c.intent='example')]){
 const copy=structuredClone(log);update(copy);assert.equal(run(policy,form,copy).k0.controls[0].observations.length,0);}
 form.source.kind='template';assert.equal(run(policy,form,log).k0.controls[0].gaps.length,2);
});
test('C4 同一行相反值保留来源并提示',()=>{
 const {policy,form,log}=audit();log.source.blocks.push({locator:'段2',text:'未检查'});log.claims.push({...log.claims[1],locator:'段2',offset:0,quote:'未检查',value:'未检查'});
 const r=run(policy,form,log).k0.controls[0];assert.deepEqual(r.observations[0].conflicts,['检查结果']);assert.equal(r.observations[0].entries.length,3);
});
test('原件、原文与锚点',()=>{
 const a=fixture();assert.throws(()=>bindSource(Buffer.from('x'),a));
 const r=run(bindSource(Buffer.from('包装：袋装'),a));assert.equal(r.suggestions[0].anchors[0].end,5);assert.deepEqual(r.registration.packaging,[]);
 a.claims[0].offset++;assert.throws(()=>run(a));a.claims[0].offset--;a.source.blocks.push(a.source.blocks[0]);assert.throws(()=>run(a));
});
test('同版重复及现行版本歧义拒绝，废版保留来源不采信',()=>{
 const a=fixture(),b=fixture('a','瓶装');assert.throws(()=>run(a,b));b.source.version='2';assert.throws(()=>run(a,b));a.source.status='superseded';const r=run(a,b);assert.equal(r.suggestions[0].value,'瓶装');assert.equal(r.k0.reference[0].reason,'historical');
});
for(const kind of ['manual','template','plan','record'] as const)test(kind+' 不冒充企业声明',()=>{
 const a=fixture();a.source.kind=kind;const r=run(a);assert.deepEqual(r.suggestions,[]);assert.equal(r.k0.facts.length,['manual','template'].includes(kind)?0:1);
});
test('占位、示例、条件和问句不转事实',()=>{
 for(const value of ['示例：袋装','袋装？','可选袋装','如采用袋装','Example: bags'])assert.equal(run(fixture('a',value)).k0.facts.length,0);
 for(const intent of ['option','question','example','requirement'] as const){const a=fixture();a.claims[0].intent=intent;assert.equal(run(a).k0.facts.length,0);}
});
test('不跨企业、租户、计划、场地、产品、场景、规格、工序与线体',()=>{
 for(const k of ['enterprise','tenant'] as const){const a=fixture();a.source[k]='other';assert.equal(run(a).k0.facts.length,0);}
 for(const k of ['product','site','line','step','scenario','plan','variant'] as const){const a=fixture();a.claims[0].range[k]='other';assert.equal(run(a).k0.facts.length,0);assert.equal(resolveK0({...ctx,[k]:'other'},[a]).facts.length,1);}
});
test('适用性未知不扩散，空范围未显式授权不生效',()=>{
 const a=fixture();a.claims[0].range={};assert.throws(()=>run(a));a.claims[0].applies='unknown';assert.equal(run(a).k0.questions.length,1);a.claims[0].applies='enterprise';assert.equal(run(a).suggestions.length,0);
});
test('多源同值保留双锚点，单值冲突不自动择优，多值并存',()=>{
 const a=fixture(),b=fixture('b','瓶装');assert.equal(run(a,fixture('c')).suggestions[0].anchors.length,2);
 for(const r of [run(a,b),run(b,a)]){assert.equal(r.k0.facts[0].state,'conflict');assert.equal(r.suggestions.length,0);assert.equal(r.k0.questions.length,1);}
 a.claims[0].mode=b.claims[0].mode='multiple';assert.equal(run(a,b).k0.facts[0].values.length,2);
});
test('反向声明阻断建议，登记不被修改',()=>{
 const a=fixture(),b=fixture('b');b.claims[0].polarity='negative';assert.equal(run(a,b).k0.facts[0].state,'conflict');assert.deepEqual(run(b).suggestions,[]);
 const r=projectWithEvidence({...p,packagingType:'瓶装'},ctx,'1',[a]);assert.deepEqual(r.registration.packaging,['瓶装']);assert.equal(r.k0.questions.length,1);assert.deepEqual(r.suggestions,[]);
});
test('V-FIX 来源、前处理、形态可组合，不以名称确认功能',()=>{
 for(const [name,family,state] of [['燕麦饮','粮谷类','饮'],['冻干榴莲','果实制品','冻干'],['食用菌粉','食用菌原料','粉'],['海藻凝胶','藻类物料','凝胶'],['青稞浆','粮谷类','浆'],['速冻黄桃块','果实制品','块'],['干燥竹荪片','食用菌原料','片'],['螺旋藻粉末','藻类物料','粉末']]){
  const r=project({...p,ingredients:[{id:'m',name}]},ctx,'1');assert.equal(r.materials[0].identity,family);assert.equal(r.materials[0].role,'原料');assert.ok(r.facts.some(f=>f.subject==='m'&&f.value===state&&f.state==='inferred'));assert.equal(r.allergens.length,0);
 }
});
test('V-FIX 未知来源、示例、否定、风味名与代号不得仅靠后缀推断',()=>{
 for(const name of ['ZX-917','复配物 QX','内部代号 A17','样品 X-1','QX凝胶','试验粉','可选海带粉','示例：燕麦饮','食用菌粉（未添加）','榴莲味饮料','海藻香精','并未使用青稞浆']){
  const r=project({...p,ingredients:[{id:'m',name}]},ctx,'1');assert.equal(r.materials[0].role,'待辨识',name);assert.ok(r.questions.some(q=>q.includes('来源类别')));
 }
});
test('V-FIX 登记角色优先且矛盾来源保留疑点',()=>{
 const r=project({...p,ingredients:[{id:'m',name:'冻干榴莲',functionalRole:'辅料',evidence:{category:'cereal'}}]},ctx,'1');assert.equal(r.materials[0].role,'辅料');assert.ok(r.facts.some(f=>f.predicate==='来源分类矛盾'));
});
test('包装语义负对照及正对照',()=>{
 for(const packagingType of ['未采用真空包装','取消真空包装','本产品并未使用真空包装','不排除使用真空包装','示例：真空包装','如采用真空包装，请说明','可选真空包装','是否使用真空包装？'])assert.deepEqual(project({...p,packagingType},ctx,'1').packaging,[]);
 assert.deepEqual(project({...p,packagingType:'真空包装'},ctx,'1').packaging,['真空']);
});
