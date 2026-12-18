import {verifiedIso} from './isoIndex';
import {prpProfiles,prpVersion,reviewPolicy,pathwayHints} from '../../src/lib/prpDictionary';
const within=(value:string,key:string)=>value===key||value.startsWith(key+'.');
const checks:Record<string,string[]>={
 '1:12.5:139':['器具用途专用','器具标识'], '1:13.4:153':['参数定义','监测执行'],
 '100:6.2:97':['按用途制定准则','按准则监测'], '100:6.3:105':['制定接触空气要求','按要求监测'],
 '100:6.4:108':['必要时制定规格','监测为建议，不判缺陷'],
 '100:7.6.1:162':['实施处置','验证有效性','及时记录结果'],
 '100:8.1:178':['清运能力','维护状况'],'100:14.3:316':['存放','指定区域食用','丢弃'],
 '100:14.4.3:333':['手套状态及适用性','防止成为污染源'], '100:14.5:339':['伤病程序文件化','纳入适用法规'],
 '1:17.3:192':['移除并隔离包装','防止异物污染产品']
};
export function prpCatalog(){
 const {docs,relations}=verifiedIso();
 const units=prpProfiles.flatMap(({key,scope,evidenceExamples,names})=>{
  const d=docs.find(x=>key.startsWith(x.summary.part+':'))!;
  const rows=d.rows.filter(r=>r.kind==='SHALL'&&within(`${d.summary.part}:${r.clause}`,key));
  if(rows.length!==names.length)throw Error(`${key}: ${rows.length} vs ${names.length}`);
  return rows.map((r,i)=>{
   const items=d.rows.filter(x=>x.lead===r.id&&x.kind==='ITEM');
   const relation=r.id==='1:12.3:112'||r.id==='1:6.6:49'?'ANY_OF':r.id==='1:12.2:95'?'CONSIDER':items.length?'READ_WITH_LEAD':'NONE';
   const context=d.rows.filter(x=>x.id===r.lead||x.lead===r.id&&x.kind==='SHALL');
   return {id:`PRP-2025:${r.id}`,object:names[i],scope,evidenceExamples,source:d.source,requirement:r,items,relation,context,
    checks:checks[r.id]||[],pathways:pathwayHints[r.id]||[],
    references:relations.filter(x=>d.summary.part===100?within(r.clause,x.target):within(r.clause,x.id.split(':')[1])),
    ...reviewPolicy};
  });
 });
 if(new Set(units.map(u=>u.id)).size!==196||units.length!==196)throw Error('PRP coverage');
 const linked=new Set(units.flatMap(u=>u.items.map(i=>i.id)));
 const pendingItems=docs.flatMap(d=>d.rows.filter(r=>r.kind==='ITEM'&&!linked.has(r.id)));
 const dispositions=pendingItems.map(item=>{
  if(item.lead==='100:4.2:48'&&docs.some(d=>d.rows.some(r=>r.id===item.lead&&r.kind==='SHOULD')))return {item,decision:'ADVISORY_EXAMPLE',score:false};
  if(item.id==='100:14.4.3:336'&&item.lead==='100:14.4.3:329')return {item,decision:'MANUAL_SUBJECT',score:false};
  throw Error('Unclassified list entry '+item.id);
 });
 return {version:prpVersion,units,pendingItems,dispositions};
}
import {atomLabels,atomVersion} from '../../src/lib/prpAtoms';
export function atomicCatalog(){
 const {units,pendingItems}=prpCatalog();
 const atoms=units.flatMap(u=>{
  const r=u.requirement,[part,,row]=r.id.split(':');
  if(r.id==='100:8.2:184')return []; // prerequisites inherited by a) and b)
  const grouped=['1:6.6:49','1:12.3:112','1:13.3:148','100:16.1:378'].includes(r.id);
  const rows=grouped?[r]:[r,...u.items];
  return rows.flatMap(s=>{
   const n=Number(s.id.split(':')[2]);
   const labels=atomLabels(part,n)??(s===r&&u.items.length?[]:[u.object]);
   if(s!==r&&!atomLabels(part,n))throw Error('unmapped '+s.id);
   const mode=u.relation==='ANY_OF'||r.id==='1:13.3:148'?'ANY_OF':s!==r&&part==='1'&&['95','121'].includes(row)?'CONSIDER':part==='100'&&row==='370'?'AS_APPLICABLE':'REQUIREMENT';
   return labels.map((label,i)=>({id:`${u.id}:${n}.${i+1}`,parent:u.id,object:u.object,label,mode,anchor:s,
    lead:r,context:u.context,options:grouped&&mode==='ANY_OF'?u.items:[],examples:r.id==='100:16.1:378'?u.items:[],
    source:u.source,scope:u.scope,evidenceExamples:u.evidenceExamples,references:u.references,previewOnly:true,approval:'PENDING'}));
  });
 });
 const coverage=units.map(u=>({parent:u.id,children:atoms.filter(a=>a.parent===u.id||a.context.some(c=>c.id===u.requirement.id)).map(a=>a.id)}));
 if(coverage.some(x=>!x.children.length)||new Set(atoms.map(a=>a.id)).size!==atoms.length)throw Error('PRP atom coverage');
 return {version:atomVersion,coverage,atoms,pendingItems};
}
import {reviewPlan,reviewVersion} from '../../src/lib/prpReview';
if(/prp\.[tj]s$/.test(process.argv[1]||'')&&process.argv[2]==='--review'){
 const q=process.argv[3];const plans=atomicCatalog().atoms.map(reviewPlan);
 console.log(JSON.stringify(q?plans.filter(p=>p.atom===q||within(p.atom.split(':').slice(1,3).join(':'),q)||p.subject.includes(q)||p.pathways.some(x=>x===q)):{reviewVersion,count:plans.length,batches:[['12','13','17'],['9','10','11'],['4','5','6'],['7','8','14'],['15','16']].map(cs=>plans.filter(p=>p.criterion&&cs.includes(p.atom.split(':')[2].split('.')[0])).length),exceptions:prpCatalog().dispositions.map(d=>[d.item.id,d.decision]),combined:plans.filter(p=>p.required.length>1).length,conditional:plans.filter(p=>p.triggers.length).length,pathways:plans.filter(p=>p.pathways.length).length,hazards:plans.filter(p=>p.hazards.length).length},null,2));
}else if(/prp\.[tj]s$/.test(process.argv[1]||'')&&process.argv[2]==='--atoms'){
 const {version,coverage,atoms}=atomicCatalog();const q=process.argv[3];
 console.log(JSON.stringify(q?atoms.filter(a=>within(a.lead.id.split(':').slice(0,2).join(':'),q)||a.id===q||a.label.includes(q)||a.object.includes(q)):{version,parents:coverage.length,count:atoms.length,manufacturing:atoms.filter(a=>a.lead.id.startsWith('1:')).length,multiple:coverage.filter(c=>c.children.length>1).length},null,2));
}else if(/prp\.[tj]s$/.test(process.argv[1]||'')){
 const {version,units,pendingItems}=prpCatalog();const q=process.argv[2];
 console.log(JSON.stringify(q?units.filter(u=>within(u.requirement.id.split(':').slice(0,2).join(':'),q)||u.id===q||u.object.includes(q)||u.pathways.some(p=>p===q)):
 {version,count:units.length,items:units.reduce((n,u)=>n+u.items.length,0),pendingItems:pendingItems.map(x=>x.id),hints:units.filter(u=>u.pathways.length).length},null,2));
}
