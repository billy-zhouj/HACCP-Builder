import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import reference from '../benchmark/m1-reference.json';
import manifest from '../benchmark/samples/manifest.json';
import historical from '../benchmark/m0/generated/annotations.json';
import {resolveLocator} from '../benchmark/m0/annotations';
import {parseStudyFile} from '../src/lib/studyParsers';
import {projectGraph,suggest,evidence} from '../src/lib/studyGraphModel';

const read=(id:string,name:string)=>readFileSync(`benchmark/samples/${id}/${name}`);
const sha=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
const cache=new Map<string,ReturnType<typeof parseStudyFile>>();
async function anchor(id:string,at:string,token:string){
  const s=manifest.samples.find(x=>x.id===id)!;
  const name=s.original.endsWith('.doc')?'converted.docx':s.original;
  if(!cache.has(id))cache.set(id,parseStudyFile(name,read(id,name)));
  const parsed=await cache.get(id)!;
  const matches=parsed.anchors.filter(a=>a.at===at);
  assert.equal(matches.length,1,`${id}:${at}`);
  const a=matches[0];assert.ok(a.raw.includes(token),`${id}:${at} ${token}`);
  return {...a,anchorId:`${id}:${at}`,fileVersionId:id,batchId:'batch'};
}
for(const row of historical.relations)test(`M0 evidence only ${row.id} ${row.source} ${row.step}`,()=>{
  assert.ok(row.anchors.length);
  for(const key of row.anchors){
    const a=historical.anchors[key as keyof typeof historical.anchors];
    assert.equal(a.source,row.source);assert.equal(sha(read(a.source,a.original)),row.revision);
    const text=read(a.source,a.text).toString('utf8').replace(/\r\n/g,'\n');
    assert.equal(sha(text),a.textHash);
    assert.equal(resolveLocator(a,text.split('\n')),a.cellHash);
  }
});

type Fact=ReturnType<typeof evidence.parse>;
function predict(facts:Fact[],kinds:string[]){
  const events=facts.map((f,i)=>({actor:'probe',at:'2026-01-01T00:00:00Z',reason:'development',command:{action:'OBJECT',kind:kinds[i],key:f.id,label:f.value.slice(0,80),factIds:[f.id]}}));
  const graph=projectGraph(events,facts);
  const result=suggest(graph,facts,0,1000);assert.equal(result.truncated,false);
  return result.items;
}
const fact=(id:string,s:Fact['sources'][number]):Fact=>({id,scope:'common',status:'CONFIRMED',value:s.raw,field:id,sources:[s]});
// Fixed document cues; no role classifier or candidate output used to choose negatives.
const negatives:Record<string,[string,string,string?,string?]>={
 MY03:['P1L22','One HACCP study','P1L24','One HACCP study'],FSA01:['T26R7C1','monitoring procedures','T26R5C1','CCPs'],
 FSA02:['P147L23','Control point identification'],FSIS01:['P17L10','CCP 1'],FSIS02:['P13L17','Verification'],FSIS03:['P52L2','Monitoring Procedures'],FSIS04:['P46L4','纠正措施'],FSIS05:['P41L12','MonitoringFrequency'],
 AFDO01:['T7R5C1','Testing','T7R5C4','pH of finished product'],AFDO02:['T7R4C1','Assembling','T7R4C4','Weight'],AFDO03:['T7R5C1','Cooling','T7R5C4','Proper rate'],AFDO04:['T7R4C1','Smoke / Cook','T7R4C4','Temperature'],AFDO05:['T17R8C1','HACCP plan','T17R9C1','HACCP plan'],AFDO06:['T7R4C1','Labeling','T7R4C4','Label contents'],AFDO07:['T1R1C3','Corrective Action','T1R1C4','Intervention'],CN01:['P25L13','过筛']
};
for(const [id,[at,token,other,otherToken]] of Object.entries(negatives))test(`negative ${id} ${at}`,async()=>{
  const a=await anchor(id,at,token),b=await anchor(id,other??at,otherToken??token);
  if(id.startsWith('AFDO')&&id!=='AFDO07')assert.equal(a.contentRole,'TEMPLATE');
  if(id==='FSA01')assert.equal(a.contentRole,'EXAMPLE');
  assert.deepEqual(predict([fact('left',a),fact('right',b)],['POINT','MONITOR']),[]);
});

import {fragments} from '../src/lib/studyFragments';
for(const [id,at,token,kinds] of [
 ['CN03','T7R4C9','校准',['MONITORING','CORRECTION','CALIBRATION']],
 ['CN02','T9R4C10','证书',['MONITORING','EXTERNAL','CORRECTION']],
 ['CN04','T11R4C9','金探',['UNRESOLVED']],
 ['CN04','T12R4C9','设备',['MONITORING','MAINTENANCE']],
 ['CN04','T12R3C4','农残',['REPORT_REVIEW','RAPID_SCREEN']],
 ['CN04','T12R4C4','蒸汽',['PARAMETER','PARAMETER']]
] as const)test(`fragment ${id} ${at}`,async()=>{
 const a=await anchor(id,at,token);
 const parts=a.locator.reviewParts as {text:string,start:number,end:number,kind:string,methodAt?:string,reviewRequired:boolean}[];
 assert.deepEqual(parts.map(x=>x.kind),kinds);
 for(const p of parts){assert.equal(a.raw.slice(p.start,p.end),p.text);assert.ok(p.reviewRequired);}
 if(kinds[0]==='REPORT_REVIEW')assert.equal(parts[0].methodAt,'T12R3C5');
});
test('explicit activity and record distinctions',()=>{
 assert.deepEqual(fragments('a','检测报告审核；现场检测；温度监视','MONITOR').map(p=>p.kind),['REPORT_REVIEW','ON_SITE_TEST','PARAMETER']);
 assert.deepEqual(fragments('b','体系验证记录、校准记录、监控记录','FORM').map(p=>p.kind),['VERIFICATION','CALIBRATION','MONITORING']);
});
for(const [row,point,measure] of [['T12R4','OPRP2','控制蒸汽'],['T12R5','OPRP3','控制烘干']])test(`local chain ${row}`,async()=>{
 const load=async(key:string,at:string,t:string)=>fact(key,await anchor('CN04',at,t));
 const h=await load('hazard',row+'C2','生物危害'),c=await load('measure',row+'C3',measure),p=await load('point',row+'C1',point);
 const edges=predict([h,c,p],['HAZARD','CONTROL','POINT']);
 assert.deepEqual(edges,[],'action criterion cannot be substituted for a measure');
 const wrong=await load('other',row==='T12R4'?'T12R5C3':'T12R4C3','控制');
 assert.deepEqual(predict([h,wrong,p],['HAZARD','CONTROL','POINT']),[]);
});
test('downstream R10: explicit target, not same-name filtration elsewhere',async()=>{
 const origin=await anchor('CN03','T6R6C6','后道配液工序（过滤）');
 const target=await anchor('CN03','T9R5C1','称量/配液');
 const other=await anchor('CN03','T9R4C1','溶胶');
 await anchor('CN03','T9R5C3','滤布完好');
 const r=historical.relations.find(x=>x.id==='R10')!;
 assert.equal(r.mode,'downstream');assert.equal(r.at,target.raw.trim());assert.notEqual(r.at,other.raw.trim());
 assert.deepEqual(predict([fact('origin',origin),fact('point',target)],['CONTROL','POINT']),[]);
});
test('joint R04-R06: preserve three candidates without inferring mandatory AND or NEXT',async()=>{
 const group=await anchor('CN04','T10R4C8','后续蒸青、烘干、杀菌');
 const rows=historical.relations.filter(x=>['R04','R05','R06'].includes(x.id));
 assert.deepEqual(rows.map(x=>[x.mode,x.point]),['OPRP2','OPRP3','CCP1'].map(k=>['joint-candidate',k]));
 const targets=await Promise.all(['T12R4C1','T12R5C1','T11R3C1'].map((at,i)=>anchor('CN04',at,rows[i].point)));
 const wrong=await anchor('CN04','T11R4C1','CCP2');
 assert.ok(!rows.some(x=>wrong.raw.includes(x.point)));
 assert.deepEqual(predict([fact('origin',group),...[...targets,wrong].map((x,i)=>fact('point'+i,x))],['CONTROL','POINT','POINT','POINT','POINT']),[]);
});
// Rebuilt development set, not a recovered historical adjudication.
for(const [type,pairs] of Object.entries(reference.edges)){
  const objects:Record<string,string[]>=reference.objects;
  const roles=type==='MONITORED_BY'?['POINT','MONITOR']:['MONITOR','FORM'];
  for(const [from,to] of pairs)test(`recheck ${type} ${from}->${to}`,async()=>{
    const load=async(key:string)=>{
      const [id,at,,token]=objects[key];
      const src=await anchor(id,at,token);
      assert.equal(src.hold,null);
      assert.equal(src.contentRole,null);
      return fact(key,src);
    };
    const left=await load(from),right=await load(to);
    assert.deepEqual([objects[from][2],objects[to][2]],roles);
    const [x,y]=[left.sources[0],right.sources[0]];
    assert.equal(x.fileVersionId,y.fileVersionId);
    assert.equal(x.at.split('C')[0],y.at.split('C')[0]);
    const candidates=predict([left,right],roles);
    assert.equal(candidates.length,1);
    const edge=candidates[0];
    assert.deepEqual([edge.type,edge.from,edge.to,edge.basis,edge.roles,edge.proof],
      [type,from,to,'BUSINESS_ROW',roles,[x.anchorId,y.anchorId]]);
    // Swap in every same-kind target from a different row of the same document.
    const alternatives=Object.keys(objects).filter(k=>objects[k][0]===x.fileVersionId && objects[k][2]===roles[1] && objects[k][1].split('C')[0]!==x.at.split('C')[0]);
    assert.ok(alternatives.length>0);
    for(const k of alternatives)assert.deepEqual(predict([left,await load(k)],roles),[],`${from}->${k}`);
  });
}

test('mixed graph: fixed development labels, no expert or blind claim',async()=>{
  const objects=Object.entries(reference.objects);
  const facts=await Promise.all(objects.map(async([key,[id,at,,text]])=>fact(key,await anchor(id,at,text))));
  assert.deepEqual([...new Set([...Object.keys(negatives),...objects.map(([,v])=>v[0])])].sort(),manifest.samples.map(x=>x.id).sort());
  const actual=predict(facts,objects.map(([,v])=>v[2]));
  const predicted=new Set(actual.map(e=>`${e.type}:${e.from}:${e.to}`));
  assert.equal(predicted.size,actual.length);
  const truth=new Set(Object.entries(reference.edges).flatMap(([type,pairs])=>pairs.map(([a,b])=>`${type}:${a}:${b}`)));
  const universe=new Set<string>();
  for(const [a,x] of objects)for(const [b,y] of objects){
    if(x[2]==='POINT'&&y[2]==='MONITOR')universe.add(`MONITORED_BY:${a}:${b}`);
    if(x[2]==='MONITOR'&&y[2]==='FORM')universe.add(`RECORDED_IN:${a}:${b}`);
  }
  for(const k of [...truth,...predicted])assert.ok(universe.has(k),k);
  for(const e of actual)assert.deepEqual(e.proof,[e.from,e.to].map(id=>facts.find(f=>f.id===id)!.sources[0].anchorId));
  const missed=[...truth].filter(k=>!predicted.has(k)),extra=[...predicted].filter(k=>!truth.has(k));
  const fn=missed.length,fp=extra.length,tp=truth.size-fn,tn=universe.size-truth.size-fp;
  const ratio=(x:number,n:number)=>n?x/n:null;
  console.log('DEVELOPMENT ONLY',{tp,tn,fp,fn,accuracy:ratio(tp+tn,universe.size),precision:ratio(tp,tp+fp),recall:ratio(tp,tp+fn),falsePositiveRate:ratio(fp,fp+tn),falseDiscoveryRate:ratio(fp,tp+fp),missed,extra});
  assert.equal(truth.size,19);assert.equal(universe.size,190);assert.deepEqual(extra,[]);assert.deepEqual(missed,[]);
});

test('cross-file reference: explicit destination key only, never across product scopes or conditions',()=>{
  const x=fact('producer',{anchorId:'x',fileVersionId:'x',at:'段落1',raw:'step-key'});
  const y=fact('step-key',{anchorId:'y',fileVersionId:'y',at:'段落1',raw:'step-key'});
  const run=(target:Fact)=>predict([x,target],['PRODUCT','STEP']);
  assert.equal(run(y)[0]?.basis,'EXACT_KEY_REFERENCE');
  assert.deepEqual(run({...y,id:'unrelated'}),[]);
  assert.deepEqual(run({...y,scope:'different product'}),[]);
  assert.deepEqual(run({...y,context:{condition:'special'}}),[]);
  assert.deepEqual(run({...y,context:{period:'different'}}),[]);
});

test('controlled isolation: same row, independent file, batch, product scope, condition and period switches',async()=>{
  const a=fact('a',await anchor('CN04','T12R4C4','蒸汽温度'));
  const b=fact('b',await anchor('CN04','T12R4C9','蒸汽杀青工序记录表'));
  const run=(x:Fact,y:Fact)=>predict([x,y],['MONITOR','FORM']);
  assert.equal(run(a,b).length,1);
  for(const change of [{fileVersionId:'different'},{batchId:'different'}])assert.deepEqual(run(a,{...b,sources:[{...b.sources[0],...change}]}),[]);
  assert.deepEqual(run({...a,scope:'产品A'},{...b,scope:'产品B'}),[]);
  for(const k of ['condition','period']){
    const x={...a,context:{[k]:'A'}};
    assert.equal(run(x,{...b,context:{[k]:'A'}}).length,1);
    assert.deepEqual(run(x,b),[]);assert.deepEqual(run(x,{...b,context:{[k]:'B'}}),[]);
  }
});
