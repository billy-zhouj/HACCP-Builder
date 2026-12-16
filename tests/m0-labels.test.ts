import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {prepare,summary,triage} from '../benchmark/m0/labels';
import tasks from '../benchmark/m0/prelabels.json';
import {assess} from '../benchmark/m0/gate';
import * as p from '../benchmark/m0/probes';
test('候选与 V2.1 规则、场景、字段和来源关联',()=>{
  const file=readdirSync('docs').find(n=>n.endsWith('-V2.1.md'))!;
  const doc=readFileSync('docs/'+file,'utf8');
  assert.equal(summary().参考材料,19);
  for(const r of prepare()){
    assert(doc.includes(`| ${r.rule} |`),r.rule);
    if(r.scenario)assert(doc.includes(`| ${r.scenario} |`),r.scenario);
    assert.equal(r.decision,null);assert(!r.blindEligible);
    if(r.family==='CN'){assert.equal(r.anchor,null);assert.equal(r.state,'AUTH_REQUIRED');}
  }
  assert.throws(()=>assess(prepare()));
});
test('字段引用、重复和受限锚点异常均拒绝',()=>{
  const a=tasks.rows[0];assert.throws(()=>prepare([a,a]));
  assert.throws(()=>prepare([[...a.slice(0,3),['missing'],...a.slice(4)]]));
  assert.throws(()=>prepare([['CN01',...a.slice(1)]]));
});
test('缺证、技术异常和影响未知不得自动定重大',()=>{
  assert.equal(triage('UNKNOWN','confirmed','critical'),'证据不足');
  assert.equal(triage('TECHNICAL','confirmed','critical'),'技术隔离');
  assert.equal(triage('FAIL','confirmed','undetermined'),'待定级');
  assert.equal(triage('FAIL','confirmed','critical'),'重大候选');
  assert.equal(triage('FAIL','confirmed','limited'),'普通候选');
});
test('A36–38 符号、身份和引用冲突暂停采纳，不认定企业失败',()=>{
  for(const [key,rule] of [['symbol','IM-04'],['title','IM-05'],['reference','XC-03']] as const){
    assert.deepEqual(p.discrepancy(key,true),{rule,autoAdopt:false,enterpriseFailure:false});assert.equal(p.discrepancy(key,false),null);
  }
});
test('A39–40 方法缺项、无适配器、合法重评及不可达出口',()=>{
  assert.equal(p.route(false,true),'DM-01');assert.equal(p.route(true,false),'MANUAL');
  assert(p.methodTerminates({q:['revise','end'],revise:['q'],end:[]},'q'));
  assert(!p.methodTerminates({q:['q']},'q'));assert(!p.methodTerminates({q:['missing']},'q'));
});
test('A41–42 仅可达重叠及空档触发；保留企业原判',()=>{
  assert.deepEqual(p.bands([1,2,4],[[1,2],[2,2],[4,4]]).conflicts,[2]);
  assert.deepEqual(p.bands([1,2,4],[[1,1],[4,4]]).conflicts,[2]);
  assert.equal(p.bands([1,4],[[1,1],[4,4]]).rule,null);
  assert.deepEqual(p.significance(false,true,false),{original:false,rule:'RS-02'});
  assert.equal(p.significance(false,true,true).rule,null);
});
test('A45–46 阶段缺项与定性要求、越界引用分开',()=>{
  assert.equal(p.checkRequirement('staged','','',false),'UNKNOWN');assert.equal(p.checkRequirement('staged','','',true),'FAIL');
  assert.equal(p.checkRequirement('label','','标签声明',true),'PRESENT');
  assert.deepEqual(p.evidence(false,'unknown'),{use:null,claim:'UNKNOWN'});
  assert.deepEqual(p.evidence(true,'outside'),{use:'EV-02',claim:'UNKNOWN'});
});
test('A47–48 不借用责任人，不直接比较不同对象',()=>{
  assert.deepEqual(p.missingOwners([{activity:'a',owner:'role'},{activity:'b',owner:''}]),['b']);
  assert.equal(p.compareObjects('x','y',false),'UNKNOWN');assert.equal(p.compareObjects('x','y',true),'REVIEW_LINK');
});
test('A49 不跨范围补栏、组合证明、设计失败不外推执行',()=>{
  const need=['start','end'];const f=[{binding:'a',fields:['end']},{binding:'b',fields:['start']}];
  assert.equal(p.formCoverage(need,f,'a',false).state,'UNKNOWN');
  assert.deepEqual(p.formCoverage(need,f,'a',true),{state:'FAIL',missing:['start'],execution:null});
  assert.equal(p.formCoverage(need,[...f,{binding:'a',fields:['start']}],'a',true).state,'PASS');
});
test('A50 校准和设定值不能替代实测，原始值保留',()=>{
  for(const role of ['calibration','setpoint'] as const)assert.deepEqual(p.readRole(role,'raw'),{original:'raw',accepted:false,rule:'RF-02'});
  assert(p.readRole('product','raw').accepted);
});
