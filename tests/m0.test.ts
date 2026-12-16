import test from 'node:test';
import assert from 'node:assert/strict';
import {assess} from '../benchmark/m0/gate';
import {expand,impact,points,usable} from '../benchmark/m0/scope';
import {asOf,shared,missing} from '../benchmark/m0/cases';
const sample={id:'d1',family:'t1',enterprise:'e1',sha256:'a'.repeat(64),split:'dev',permit:'ref',redactionSignoff:'ref2',exposed:true,items:[]};
const blind={...sample,id:'b1',sha256:'b'.repeat(64),family:'t2',enterprise:'e2',split:'blind',exposed:false};
const vote=(reviewer:string,relation='R')=>({reviewer,reason:'checked',signature:'sig-'+reviewer,answer:{relation,criterion:'C',decision:'PASS',severity:'unrated',category:'scope'}});
const review=(votes:ReturnType<typeof vote>[],arbitration?:ReturnType<typeof vote>,verified=true)=>assess([{...sample,items:[{anchor:'p1.r2',votes,arbitration,verified}]}])[0].items[0];
test('A01 拒收无授权、无脱敏签核或夹带原文',()=>{
  for(const patch of [{permit:' '},{redactionSignoff:''},{raw:'body'}])assert.throws(()=>assess([{...sample,...patch}]));
});
test('A01 逐维隔离企业、模板、历史参考、重复摘要及已见材料',()=>{
  assert.equal(assess([sample,blind]).length,2);
  for(const patch of [{enterprise:'E1'},{family:'t1'},{family:'fsis'},{id:'cn03'},{exposed:true},{sha256:sample.sha256}])assert.throws(()=>assess([sample,{...blind,...patch}]));
});
test('双人、原位核对、分歧与第三人裁定',()=>{
  const a=vote('A'),b=vote('B','other');
  assert.equal(review([a]).candidate,null);assert.throws(()=>review([a,a]));
  assert.equal(review([a,vote('B')],undefined,false).candidate,null);
  assert.equal(review([a,vote('B')]).state,'agreed');assert.equal(review([a,b]).state,'disputed');
  assert.throws(()=>review([a,b],a));assert.equal(review([a,b],vote('C')).candidate?.relation,'R');
});
test('人工工时缺失不填零，五项计时',()=>{
  assert.equal(assess([sample])[0].manualMinutes,null);
  assert.equal(assess([{...sample,minutes:[1,2,0,3,4]}])[0].manualMinutes,10);
  assert.throws(()=>assess([{...sample,minutes:[1,2,-1,3,4]}]));
});
test('A33 共用、排除、换版影响和原版不变',()=>{
  const old=structuredClone(shared);assert.deepEqual(expand(shared,asOf).map(r=>r.version),['m1','m1',null]);
  assert.deepEqual(impact(shared,asOf,'m1').map(r=>r.product),['P1','P2']);assert.deepEqual(shared,old);
});
test('A34 缺证仅阻断本产品，核实后替代，证伪不外推',()=>{
  const s=structuredClone(missing);assert.deepEqual(expand(s,asOf).map(r=>r.status),['PASS','PASS','UNKNOWN']);
  s.bindings[2].reason='核定';assert.deepEqual(expand(s,asOf)[2].steps,['s3']);
  s.bindings[2].evidence='contradicted';assert.equal(expand(s,asOf)[2].status,'FAIL');
});
test('冲突暂停、失效日不含、悬空引用拒绝',()=>{
  const s=structuredClone(shared);s.bindings.push({...missing.bindings[2],until:'2026-02-01'});
  assert.equal(expand(s,asOf)[2].status,'UNKNOWN');assert.equal(expand(s,'2026-02-01')[2].status,'NOT_APPLICABLE');
  s.bindings[0].version='orphan';assert.throws(()=>expand(s,asOf));
});
test('A43/A44 同点多行、多点独立活动、跨产品隔离、重复导入',()=>{
  const a={site:'F',study:'S',revision:'v',product:'P1',step:'s1',point:'1',hazard:'H',activity:'a',anchor:'r1',confirmed:true};
  const groups=points([a,a,{...a,hazard:'H2',activity:'b',anchor:'r2'},{...a,point:'2',activity:'c'},{...a,product:'P2'}]);
  assert.equal(groups.length,3);assert.equal(groups[0].links.size,2);assert.equal(groups[0].anchors.size,2);
  assert.deepEqual([...groups[0].activities],['a','b']);assert.deepEqual([...groups[1].activities],['c']);assert.throws(()=>points([{...a,confirmed:false}]));
});
test('A35 脱敏、提示、示例和未核定值不转事实',()=>{
  for(const kind of ['masked','example','prompt','footnote'])assert(!usable(kind,'value',true));
  for(const value of ['*','XXXX',''])assert(!usable('enterprise',value,true));
  assert(!usable('enterprise','value',false));assert(usable('enterprise','value',true));
});
