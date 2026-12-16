import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {assess} from './gate';
import {expand,impact} from './scope';
import {asOf,scenarios} from './cases';
import catalog from './catalog.json';
import {summary,fields,mappingIndex} from './labels';
import {runVariants} from './variants';
import {buildAnnotations,exposedHashes} from './annotations';
import {reviewQueue,verifyLock} from './workflow';

export function engineering(){
  const stats=summary();
  const index=mappingIndex();
  const annotation=buildAnnotations();
  const variantSet=runVariants();
  const queue=reviewQueue();
  const mapped=new Set(index.flatMap(r=>r.targets));
  const positioned=new Set(index.filter(r=>r.anchor).flatMap(r=>r.targets));
  const gaps=fields.filter(f=>!mapped.has(f.key)).map(f=>f.key);
  const unlocated=fields.filter(f=>!positioned.has(f.key)).map(f=>f.key);
  assert.equal(new Set(catalog.references.map(x=>x[0])).size,19);
  assert.equal(new Set(queue.map(t=>t.task)).size,queue.length);
  const scope=scenarios.map(s=>{
    const rows=expand(s.input,asOf);
    assert.deepEqual(rows.map(r=>r.status),s.expected);
    const alerts=[...rows.filter(r=>r.rule),...(s.id==='A33'?impact(s.input,asOf,'m1'):[])];
    assert.deepEqual([...new Set(alerts.map(r=>r.rule))],s.hit);
    assert(!alerts.some(a=>s.forbid.includes(a.rule!)));
    assert.deepEqual(alerts.map(a=>a.product),s.blocked);
    return {id:s.id,affected:s.blocked};
  });
  return {stats,index,annotation,variantSet,queue,gaps,unlocated,scope};
}

// The old array format remains available for checking; it cannot bypass the locked workflow.
export function baseline(input:unknown=[],trustedHash?:string){
  let locked=false;
  let raw:unknown=input;
  if(!Array.isArray(input)){
    if(!trustedHash)throw Error('核验快照须提供独立保存的 --sha256=...');
    verifyLock(input,trustedHash);
    raw=(input as {review:{assembled:unknown}}).review.assembled;
    locked=true;
  }
  const rows=assess(raw);
  for(const s of raw as {split:string;sha256:string}[]){
    if(s.split==='blind'&&exposedHashes.has(s.sha256))throw Error('已公开摘要不得转入盲测');
  }
  const items=rows.flatMap(r=>r.items);
  const times=rows.map(r=>r.manualMinutes);
  const blockers:string[]=[];
  if(!locked) blockers.push('缺少经独立摘要核对的候选快照');
  if(!rows.some(r=>r.split==='dev'))blockers.push('无开发基准');
  if(!rows.some(r=>r.split==='blind'))blockers.push('无独立盲测分组');
  if(!items.length||rows.some(r=>!r.items.length||r.items.some(i=>!i.candidate)))blockers.push('缺原位双人核定或仍有未决项');
  const minutes=times.length&&times.every(Boolean)?times.reduce<number>((n,t)=>n+t!,0):null;
  if(!minutes)blockers.push('无完整五段人工工时');
  return {登记:rows.length,盲测登记:rows.filter(r=>r.split==='blind').length,共识候选:items.filter(i=>i.candidate).length,
    未决:items.filter(i=>!i.candidate).length,人工总人分钟:minutes,blockers,ready:!blockers.length};
}

if(require.main===module){
  const args=process.argv.slice(2);
  const flag=(name:string)=>args.find(a=>a.startsWith(name+'='))?.slice(name.length+1);
  const [file,...unexpected]=args.filter(a=>!a.startsWith('--'));
  if(unexpected.length)throw Error('只能接收一个审核文件');
  const {stats,index,annotation,variantSet,queue,gaps,unlocated,scope}=engineering();
  assert.equal(gaps.length,0);
  assert.equal(stats.业务字段,88);
  assert.equal(variantSet.variants.length,37);
  assert.equal(annotation.counts.edges,17);
  console.log('M0-A 数据检查通过；M1 可开发。M0-B 规则须独立核准，以下完整基线用于 M0-C，不代表批准。');
  console.log(stats);
  console.log('文件摘要核对',annotation.files,annotation.counts);
  console.log('匿名变体通过',variantSet.variants.length,'| 复核任务',queue.length,'| 范围验证',scope);
  if(args.includes('--gaps')){
    console.log('未映射字段',gaps);
    console.log('只有历史待办、尚无位置线索',unlocated);
    console.log('本批需补证',annotation.fields.filter(m=>m.kind==='BOUNDED').map(m=>m.key));
  }
  const selected=flag('--source')?.toUpperCase();
  if(selected!==undefined){
    const labels=index.filter(r=>r.source===selected);
    assert(labels.length,'未知参考编号');
    for(const r of labels)console.log({...r,fields:fields.filter(f=>r.targets.includes(f.key))});
    console.log('关联候选',annotation.relations.filter(r=>r.source===selected).map(r=>r.id));
  }
  const state=baseline(file?JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')):[],flag('--sha256'));
  console.log({设计参考:catalog.references.length,基础键:Object.keys(catalog.fields).length,...state});
  console.log('仅结构检查；签署真实性、授权范围、重大缺陷清单及试点准入须另行人工批准。');
  if(args.includes('--require-baseline')&&!state.ready)process.exitCode=1;
}
