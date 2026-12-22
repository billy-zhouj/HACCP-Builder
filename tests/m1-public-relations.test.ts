import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import manifest from '../benchmark/samples/manifest.json';
import {parseStudyFile} from '../src/lib/studyParsers';
import {projectGraph,suggest} from '../src/lib/studyGraphModel';

// Development labels only. Endpoints supplied, not an extraction or blind qualification test.
const bytes=(id:string,name:string)=>readFileSync(`benchmark/samples/${id}/${name}`);
test('public corpus: original/conversion bytes and LF-normalized text match manifest',()=>{
  assert.equal(new Set(manifest.samples.map(s=>s.id)).size,19);
  for(const s of manifest.samples){
    const hashes:Record<string,string|undefined>=s.sha256;
    assert.ok(hashes[s.original] && (hashes['text.md']||hashes['text.txt']));
    if(s.original.endsWith('.doc')) assert.ok(hashes['converted.docx']);
    for(const [file,hash] of Object.entries(hashes)){
      const b=bytes(s.id,file);
      const input=/\.(md|txt)$/.test(file)?b.toString('utf8').replace(/\r\n/g,'\n'):b;
      assert.equal(createHash('sha256').update(input).digest('hex'),hash,`${s.id}/${file}`);
    }
  }
});

// Row, monitoring subject, record column, explicit point (never propagate merged cells).
const rows:Record<string,[string,string,number,boolean][]>={
  CN02:[['T9R4','重金属',10,true],['T9R5','密封性',10,false],['T9R6','温度、时间',10,false]],
  CN03:[['T7R3','原辅料合格证明',9,true],['T7R4','溶胶温度时间',9,true],['T7R5','添加比例',9,false],['T7R6','添加比例',9,true],['T9R3','内包材合格证明',9,true],['T9R4','滤布目数',9,true],['T9R5','滤布目数',9,true]],
  CN04:[['T11R3','灭菌时间',9,true],['T11R4','金探剔除有效性',9,true],['T12R4','蒸汽温度',9,true],['T12R5','烘干温度',9,true]],
  CN01:[],AFDO01:[],AFDO06:[]
};
const routes={MONITORED_BY:['POINT','MONITOR'],RECORDED_IN:['MONITOR','FORM'],CHECKED_BY:['CONTROL','MONITOR'],ADDRESSED_BY:['HAZARD','CONTROL'],APPLIED_AT:['CONTROL','POINT']} as const;
for(const [id,labels] of Object.entries(rows)) test(`public pairs: ${id}`,async()=>{
  const s=manifest.samples.find(x=>x.id===id)!;
  const name=s.original.endsWith('.doc')?'converted.docx':s.original;
  const {anchors}=await parseStudyFile(name,bytes(id,name));
  const lookup=new Map(anchors.map(a=>[a.at,a]));
  const errors:string[]=[];
  let tp=0,tn=0,fp=0,fn=0;
  function check(type:keyof typeof routes,left:string,right:string,expected:boolean,variant=''){
    const facts=[left,right].map((at,i)=>{
      const a=lookup.get(at);assert.ok(a,at);assert.ok(a.raw.trim(),at);
      return {id:`f${i}`,field:`field${i}`,value:a.raw,scope:i && variant==='scope'?'other':id,status:'CONFIRMED',context:i && variant==='condition'?{condition:'other'}:undefined,
        sources:[{...a,anchorId:at,fileVersionId:id,batchId:'import'}]};
    });
    const events=facts.map((f,i)=>({actor:'fixture',at:'2026-01-01T00:00:00Z',reason:'development probe',command:{action:'OBJECT',kind:routes[type][i],key:f.id,label:f.value.slice(0,80),factIds:[f.id]}}));
    const {items}=suggest(projectGraph(events,facts),facts);
    const key=`${type} ${left}->${right} ${variant}`;
    if(items.length){
      assert.equal(items.length,1,key);const edge=items[0];
      assert.deepEqual([edge.type,edge.from,edge.to],[type,'f0','f1'],key);
      if(expected){assert.equal(edge.basis,'BUSINESS_ROW');assert.deepEqual(edge.proof,[left,right]);tp++;}
      else {fp++;errors.push('FP '+key);}
    }else if(expected){fn++;errors.push('FN '+key);}else tn++;
  }
  for(const [row,text,record,point] of labels){
    const m=record-5,mon=`${row}C${m}`;
    assert.ok(lookup.get(mon)?.raw.includes(text),mon);
    if(point) check('MONITORED_BY',row+'C1',mon,true);
    check('RECORDED_IN',mon,row+'C'+record,true);
    // Wrong endpoint kind: method, frequency, owner, corrective action and verification are not logs.
    for(const n of [m+1,m+2,m+3,m+4,record+1])check('RECORDED_IN',mon,row+'C'+n,false);
    check('RECORDED_IN',mon,row+'C'+record,false,'scope');
    check('RECORDED_IN',mon,row+'C'+record,false,'condition');
    for(const [other] of labels)if(other!==row)check('RECORDED_IN',mon,other+'C'+record,false);
  }
  if(id==='CN04')for(const r of ['T12R4','T12R5']){
    // A criterion is not proof of a distinct measure.
    check('ADDRESSED_BY',r+'C2',r+'C3',false);
    check('APPLIED_AT',r+'C3',r+'C1',false);
    check('CHECKED_BY',r+'C3',r+'C4',false);
    for(const c of [5,6,7,8,9,10])check('CHECKED_BY',r+'C3',r+'C'+c,false);
  }
  if(id==='CN01')check('CHECKED_BY','P25L13','P25L13',false);
  if(id.startsWith('AFDO')){
    check('MONITORED_BY','T7R4C1','T7R4C4',false);
    check('ADDRESSED_BY','T7R4C2','T7R4C3',false);
  }
  console.log(id,{tp,tn,fp,fn});assert.deepEqual(errors,[]);
});
