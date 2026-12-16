import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { mappings, refs, links, resolveLocator, verifyCorpus, buildAnnotations, digest, exposedHashes } from '../benchmark/m0/annotations';
import { engineering, baseline } from '../benchmark/m0/check';
import { runVariants, inspect } from '../benchmark/m0/variants';
import { sheets, compare, freeze, verifyLock, reviewQueue } from '../benchmark/m0/workflow';
import { fields, prepare } from '../benchmark/m0/labels';

const corpus=verifyCorpus();
const design=readFileSync('docs/'+readdirSync('docs').find(p=>p.endsWith('-V2.1.md'))!,'utf8');
const sample={id:'d1',enterprise:'x1',family:'f1',sha256:'1'.repeat(64),split:'dev',exposed:true,
  permit:'TEST-permit',redactionSignoff:'TEST-only',anchors:['a1','a2'],minutes:[2,3,0,1,1]};
const blind={...sample,id:'b1',enterprise:'x2',family:'f2',sha256:'2'.repeat(64),split:'blind',exposed:false};
const meta={revision:'test',rulesHash:digest('TEST'),samples:[sample,blind]};
function submissions(input:unknown=meta){
  return sheets(input).map(s=>({...s,reviewer:'TEST-'+s.slot,votes:s.votes.map((v,i)=>({...v,
    sourceChecked:true,signature:`TEST-${s.slot}-${i}`,reason:'TEST-source',answer:{relation:'R',criterion:'C',decision:'PASS',category:'control',severity:'unrated'}
  }))}));
}
function dispute(){
  const [a,b]=submissions();
  b.votes[0].answer.decision='FAIL'; b.votes[0].answer.severity='major';
  const diff=compare(meta,a,b);
  const t={...diff.arbitrationTemplate,reviewer:'TEST-C',rulings:[{...b.votes[0],reason:'TEST-adjudicate',signature:'TEST-C-0'}]};
  return {a,b,t,diff};
}

test('公开材料核验：19份原件、19份提取文本、2份转换件及锚点',()=>{
  assert.equal(corpus.docs.size,19);assert.equal(corpus.files,40);
  const set=buildAnnotations(links,corpus);
  for(const a of Object.values(set.anchors)){
    assert.equal(a.cellHash.length,64);assert.equal(a.sha256.length,64);
    assert.equal(!!a.convertedHash,['CN02','CN03'].includes(a.source));
  }
});
test('错表、错列、文本漂移或错页不得静默通过',()=>{
  const doc=corpus.docs.get('CN04')!;
  for(const patch of [{at:'T9R118'},{column:3},{line:389},{token:'not-this'}])assert.throws(()=>resolveLocator({...refs.risk,...patch},doc));
  assert.throws(()=>resolveLocator({...refs.method,at:'P1'},corpus.docs.get('FSIS03')!));
});
test('新增12项与原先缺口完全相等，线索与核定分母分列',()=>{
  const old=new Set(prepare().flatMap(r=>r.targets));
  assert.deepEqual(new Set(mappings.map(m=>m.key)),new Set(fields.filter(f=>!old.has(f.key)).map(f=>f.key)));
  const r=engineering();assert.deepEqual(r.gaps,[]);assert.equal(r.stats.已有线索字段,88);
  assert.equal(r.stats.新增直接线索,9); assert.equal(r.stats.新增限定线索,3);assert.equal(r.unlocated.length,11);
  assert.equal(mappings.find(m=>m.key==='method.version')!.value,null);
  for(const m of mappings){assert.ok(design.includes(`| ${m.rule} |`));assert.ok(m.refs.length>0);}
});
test('同点多危害、独立活动、跨样本同号和联合候选分开计数',()=>{
  const r=buildAnnotations(links,corpus);
  assert.deepEqual([r.counts.sources,r.counts.edges,r.counts.points,r.counts.activities],[7,17,12,13]);
  const at=(id:string)=>r.relations.find(e=>e.id===id)!;
  assert.equal(at('R12').pointKey,at('R13').pointKey);assert.notEqual(at('R12').hazard,at('R13').hazard);
  assert.equal(at('R08').pointKey,at('R09').pointKey);assert.notEqual(at('R08').activityKey,at('R09').activityKey);
  assert.notEqual(at('R11').pointKey,at('R07').pointKey);
  assert.equal(at('R10').mode,'downstream');assert.equal(r.groups[0].necessary,null);assert.equal(r.groups[0].logic,null);
  assert(r.relations.every(v=>!v.verified&&v.decision===null));
});
test('拒绝跨文件悬挂引用、重复边、伪终点、活动定义冲突',()=>{
  for(const patch of [{anchors:['acid1'] as Array<'acid1'>},{at:'wrong'},{measure:''}]){
    const copy=structuredClone(links);Object.assign(copy[0],patch);assert.throws(()=>buildAnnotations(copy,corpus));
  }
  assert.throws(()=>buildAnnotations([...links,{...links[0],id:'clone'}],corpus));
  const copy=structuredClone(links);copy[12].owner='changed';assert.throws(()=>buildAnnotations(copy,corpus));
});
test('37个变体可从基线重建；命中、禁止命中及阻断均独立验证',()=>{
  const r=runVariants();assert.equal(r.variants.length,37);assert.equal(new Set(r.variants.map(v=>v.inputSha256)).size,37);
  for(const v of r.variants){const x={...r.baseline,...v.patch};assert.equal(digest(JSON.stringify(x)),v.inputSha256);
    assert.deepEqual(inspect(x),v.expected);assert.equal(v.signature,null);assert(!v.blindEligible);
    for(const rule of [...v.expected.hit,...v.forbid])assert.ok(design.includes(`| ${rule} |`),rule);
    assert(!v.forbid.some(id=>v.actual.hit.includes(id)));
  }
  assert.equal(inspect(r.baseline).state,'PASS');
});
test('同一缺口随证据范围改变；解析异常不能当作企业失败',()=>{
  const {baseline:x}=runVariants();
  assert.equal(inspect({...x,terminals:[],complete:false}).state,'UNKNOWN');
  assert.equal(inspect({...x,terminals:[]}).state,'FAIL');
  assert.equal(inspect({...x,parsed:false,terminals:[]}).state,'TECHNICAL');
  assert.equal(inspect({...x,applicable:false}).state,'NOT_APPLICABLE');
});
test('空白答卷无预置答案，双人无共用可变对象；复核队列不送标准答案',()=>{
  const [a,b]=sheets(meta);assert.equal(a.batch,b.batch);a.votes[0].answer.relation='answer';
  assert.equal(b.votes[0].answer.relation,'');assert.throws(()=>compare(meta,a,b));
  assert.equal(reviewQueue().length,29);assert(reviewQueue().every(x=>Object.keys(x).length===2));
});
test('盲测集阻止改名原件、转换件和提取文本摘要，亦拒绝同族穿透',()=>{
  for(const sha256 of exposedHashes)assert.throws(()=>sheets({...meta,samples:[{...blind,sha256}]}));
  assert.throws(()=>sheets({...meta,samples:[sample,{...blind,family:sample.family}]}));
  assert.throws(()=>sheets({...meta,samples:[{...sample,permit:''}]}));
});
test('答卷禁止重复、漏项、伪造批次、同人或复用签署引用',()=>{
  const [a,b]=submissions();
  for(const change of [{reviewer:a.reviewer.toLowerCase()},{batch:'f'.repeat(64)},{votes:b.votes.slice(1)},
    {votes:[...b.votes,b.votes[0]]},{votes:[a.votes[0],...b.votes.slice(1)]}])assert.throws(()=>compare(meta,a,{...b,...change}));
  assert.throws(()=>compare({...meta,revision:'new'},a,b));
});
test('分歧逐字段显示，第三人只裁决争议，不能修改非争议项',()=>{
  const {a,b,t,diff}=dispute();assert.deepEqual(diff.conflicts[0].fields,['decision','severity']);
  assert.throws(()=>freeze(meta,a,b));assert.throws(()=>freeze(meta,a,b,{...t,reviewer:b.reviewer}));
  assert.throws(()=>freeze(meta,a,b,{...t,rulings:[{...t.rulings[0],anchor:'a2'}]}));
  const lock=freeze(meta,a,b,t);assert.equal(lock.major.length,1);assert.equal(lock.approval,false);
  a.votes[1].reason='changed';assert.throws(()=>compare(meta,a,b,t));
});
test('延期、未原位核对或未完成定级不允许锁定',()=>{
  const {a,b,t}=dispute();const delayed={...t,rulings:[{sample:'D1',anchor:'a1',signature:'test',defer:'待原件'}]};
  const diff=compare(meta,a,b,delayed);assert.equal(diff.rows[0].items[0].state,'disputed');assert.throws(()=>freeze(meta,a,b,delayed));
  t.rulings[0].answer.severity='unrated';assert.throws(()=>freeze(meta,a,b,t));
  const [x,y]=submissions();y.votes[0].sourceChecked=false;assert.throws(()=>freeze(meta,x,y));
});
test('锁定快照可复验，修改裁定、摘要或规则版必须失败',()=>{
  const {a,b,t}=dispute();const locked=freeze(meta,a,b,t);const serialized=JSON.parse(JSON.stringify(locked));
  assert(verifyLock(serialized,locked.sha256));assert.throws(()=>verifyLock(serialized,'a'.repeat(64)));
  serialized.review.rows[0].items[0].candidate.decision='PASS';assert.throws(()=>verifyLock(serialized,locked.sha256));
  assert.throws(()=>verifyLock({...locked,approval:true},locked.sha256));
});
test('专业门槛：工时、分组、全项闭合和外部摘要不可缺；合成演练不写入真实登记',()=>{
  assert(!baseline().ready);const [a,b]=submissions();const lock=freeze(meta,a,b);
  assert(!baseline(lock.review.assembled).ready);assert.throws(()=>baseline(lock));assert(baseline(lock,lock.sha256).ready);
  const dev={...meta,samples:[sample]};const [x,y]=submissions(dev);const d=freeze(dev,x,y);assert(!baseline(d,d.sha256).ready);
  const incomplete={...meta,samples:[{...sample,minutes:undefined},blind]};const [p,q]=submissions(incomplete);assert.throws(()=>freeze(incomplete,p,q));
  assert.equal(baseline().登记,0);
});
