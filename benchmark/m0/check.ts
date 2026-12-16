import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {assess} from './gate';
import {expand,impact} from './scope';
import {asOf,scenarios} from './cases';
import catalog from './catalog.json';
import {summary,prepare,fields} from './labels';
console.log(summary());
if(process.argv.includes('--gaps')){
  const mapped=new Set(prepare().flatMap(r=>r.targets));
  console.log('未映射字段',fields.filter(f=>!mapped.has(f.key)).map(f=>f.key));
}
const selected=process.argv.find(arg=>arg.startsWith('--source='))?.slice(9).toUpperCase();
if(selected!==undefined){
  const labels=prepare().filter(r=>r.source===selected);
  assert(labels.length,'未知参考编号');
  for(const r of labels)console.log({...r,fields:fields.filter(f=>r.targets.includes(f.key))});
}
const path=process.argv.slice(2).find(arg=>!arg.startsWith('--'));
assert.equal(new Set(catalog.references.map(x=>x[0])).size,19);
for(const s of scenarios){
  const rows=expand(s.input,asOf);
  assert.deepEqual(rows.map(r=>r.status),s.expected);
  const alerts=[...rows.filter(r=>r.rule),...(s.id==='A33'?impact(s.input,asOf,'m1'):[])];
  assert.deepEqual([...new Set(alerts.map(r=>r.rule))],s.hit);
  assert(!alerts.some(a=>s.forbid.includes(a.rule!)));
  assert.deepEqual(alerts.map(a=>a.product),s.blocked);
  console.log(s.id,'合成验证通过',s.blocked);
}
const rows=assess(path?JSON.parse(readFileSync(path,'utf8')):[]);
const items=rows.flatMap(r=>r.items);
const times=rows.map(r=>r.manualMinutes);
console.log({设计参考:catalog.references.length,基础键:Object.keys(catalog.fields).length,登记:rows.length,盲测登记:rows.filter(r=>r.split==='blind').length,共识候选:items.filter(i=>i.candidate).length,未决:items.filter(i=>!i.candidate).length,人工总人分钟:times.length&&times.every(Boolean)?times.reduce<number>((n,t)=>n+t!,0):null});
console.log('仅结构检查；签署真实性、授权范围、重大缺陷清单及试点准入须另行人工批准。');
if(process.argv.includes('--require-baseline')&&(!rows.length||rows.some(r=>!r.manualMinutes||!r.items.some(i=>i.candidate))))process.exitCode=1;
