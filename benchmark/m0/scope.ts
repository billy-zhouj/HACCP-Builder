// M0 reference model only. The caller selects a single study snapshot.
import { z } from 'zod';
const id=z.string().trim().min(1);
const date=z.string().date();
const binding=z.object({product:id,slot:id,version:id,from:date,until:date.optional(),
  action:z.enum(['share','exclude','replace']),replacement:id.optional(),reason:z.string(),
  evidence:z.enum(['confirmed','pending','contradicted'])}).strict();
export const study=z.object({site:id,study:id,revision:id,products:z.array(id).nonempty(),
  modules:z.array(z.object({version:id,process:id,steps:z.array(id).nonempty()}).strict()).nonempty(),
  slots:z.array(id).nonempty(),bindings:z.array(binding)}).strict();
export type Study=z.input<typeof study>;
export function expand(input:Study, asOf:string){
  const s=study.parse(input);date.parse(asOf);
  const versions=new Map(s.modules.map(m=>[m.version,m]));
  if(versions.size!==s.modules.length||new Set(s.products).size!==s.products.length||new Set(s.slots).size!==s.slots.length) throw Error('duplicate identity');
  for(const b of s.bindings){
    if(!s.products.includes(b.product)||!s.slots.includes(b.slot)||!versions.has(b.version)||
       (b.until && b.from>=b.until)|| (b.action==='replace' ? !b.replacement||!versions.has(b.replacement)||b.replacement===b.version : !!b.replacement)) throw Error('invalid binding');
  }
  return s.products.flatMap(product=>s.slots.map(slot=>{
    const rows=s.bindings.filter(b=>b.slot===slot&&b.product===product&&b.from<=asOf&&(!b.until||asOf<b.until));
    const overrides=rows.filter(b=>b.action!=='share');
    const b=overrides[0]??rows[0];
    const conflict=overrides.length>1||rows.length-overrides.length>1||new Set(rows.map(r=>r.version)).size>1;
    const status=!b||conflict?'UNKNOWN':b.evidence==='contradicted'?'FAIL':
      b.evidence!=='confirmed'||!b.reason.trim()?'UNKNOWN':b.action==='exclude'?'NOT_APPLICABLE':'PASS';
    const version=status==='PASS'?(b.replacement??b.version):null;
    return {site:s.site,study:s.study,revision:s.revision,product,slot,status,version,
      steps:version?[...versions.get(version)!.steps]:[],rule:['UNKNOWN','FAIL'].includes(status)?'HA-02':null,
      reason:conflict?'冲突暂停继承':!b?'未指定适用范围':b.reason.trim()||'理由待补'};
  }));
}
export function impact(input:Study,asOf:string,oldVersion:string){
  return expand(input,asOf).filter(r=>r.version===oldVersion).map(r=>({...r,rule:'RV-01',status:'待复评'}));
}
export function points(rows:Array<{site:string;study:string;revision:string;product:string;step:string;point:string;hazard:string;activity:string;anchor:string;confirmed:boolean}>){
  const groups=new Map<string,{links:Set<string>;activities:Set<string>;anchors:Set<string>}>();
  for(const r of rows){
    if(!r.confirmed) throw Error('unverified identity');
    const key=JSON.stringify([r.site,r.study,r.revision,r.product,r.step,r.point].map(x=>id.parse(x)));
    const group=groups.get(key)??{links:new Set<string>(),activities:new Set<string>(),anchors:new Set<string>()};
    group.links.add(id.parse(r.hazard));group.activities.add(id.parse(r.activity));group.anchors.add(id.parse(r.anchor));groups.set(key,group);
  }
  return [...groups.values()];
}
export function usable(kind:string,value:string,confirmed:boolean){
  return confirmed&&kind==='enterprise'&&!!value.trim()&&!/^[*＊xX×\s]+$/.test(value);
}
