import {z} from 'zod';
import {cell, type Source} from '@/lib/studyRow';
import type {Prisma} from '@prisma/client';
const id=z.string().trim().min(1).max(200);
const scope=z.object({product:id,route:id,condition:id,period:id}).strict();
const ref=z.object({key:id,version:z.number().int().positive()}).strict();
const part=z.object({kind:z.literal('PART'),scope,stage:id,anchor:id,start:z.number().int().nonnegative(),end:z.number().int().positive(),text:z.string().min(1),role:z.enum(['MONITOR','FORM','OWNER','FREQUENCY','METHOD','CONTROL','HAZARD','POINT','CRITICAL_LIMIT','ACTION_CRITERION']),purpose:z.enum(['MONITORING','CORRECTION','CALIBRATION','VERIFICATION','EXTERNAL','MAINTENANCE','UNRESOLVED']).optional(),activity:z.enum(['REPORT_REVIEW','ON_SITE_TEST','RAPID_SCREEN','PARAMETER','RESULT_REVIEW','INSPECTION','UNRESOLVED']).optional()}).strict();
const binding=z.object({kind:z.literal('BIND'),scope,subject:ref,method:ref,frequency:ref,owner:ref,record:ref}).strict();
const chain=z.object({kind:z.literal('CHAIN'),scope,hazard:ref,origin:id,stages:z.array(id).min(1),routeProof:id,mode:z.enum(['LOCAL','DOWNSTREAM','ALL','ALTERNATIVES','UNDETERMINED']),necessityProof:id.optional(),members:z.array(z.object({stage:id,measure:ref,point:ref,criterion:ref.optional(),classification:z.enum(['CCP','OPRP','OTHER'])}).strict()).min(1),effectiveness:z.object({evidence:id,applicability:id,conclusion:z.enum(['SUPPORTED','INSUFFICIENT','REFUTED'])}).strict().optional()}).strict();
const value=z.discriminatedUnion('kind',[part,binding,chain]);
const base={key:id,version:z.number().int().positive(),reason:id};
export const semanticCommand=z.discriminatedUnion('action',[z.object({...base,action:z.literal('PROPOSE'),value}).strict(),z.object({...base,action:z.literal('REVIEW'),approve:z.boolean()}).strict(),z.object({...base,action:z.literal('FREEZE')}).strict()]);
type Item={version:number,value:z.infer<typeof value>,author:string,reviewer?:string,status:'PENDING'|'APPROVED'|'REJECTED'|'FROZEN'};
import {StudySetupError} from '@/lib/studySetup';
function requireThat(ok:unknown,msg:string):asserts ok {if(!ok)throw new StudySetupError(409,'SEMANTIC_CONFLICT',msg);}
export function semanticView(events:{actor:string,body:unknown}[],sources:Map<string,Source>,final=false){
 const items=new Map<string,Item>();
 const source=(key:string)=>{const s=sources.get(key);requireThat(s&&s.fileVersionId&&!cell(s).blocked,'invalid evidence');return s;};
 for(const {actor,body} of events){
  const c=semanticCommand.parse(body),old=items.get(c.key);
  if(c.action==='PROPOSE'){
   requireThat(c.version===(old?.version??0)+1&&old?.status!=='FROZEN','stale or frozen');
   const v=c.value;
   requireThat(!old||old.value.kind===v.kind,'object kind changed');
   const resolve=(r:z.infer<typeof ref>,role:string)=>{
    const target=items.get(r.key);
    requireThat(target?.status==='FROZEN'&&target.version===r.version&&target.value.kind==='PART'&&target.value.role===role,'unfrozen or wrong role');
    requireThat(JSON.stringify(target.value.scope)===JSON.stringify(v.scope),'different scope');return target.value;
   };
   if(v.kind==='PART'){
    const s=source(v.anchor),col=cell(s);
    requireThat(col.key&&col.role===v.role&&v.end<=s.raw.length&&v.start<v.end&&s.raw.slice(v.start,v.end)===v.text&&v.text.trim(),'invalid span or column');
    if(v.role==='FORM'||v.role==='MONITOR'){
     requireThat(!/[；;\r\n，,]/.test(v.text)&&(!v.text.includes('、')||v.role==='MONITOR'&&/报告/.test(v.text)),'split compound field first');
     for(const [key,item] of items){const p=item.value;
      if(key!==c.key&&item.status!=='REJECTED'&&p.kind==='PART'&&p.anchor===v.anchor&&JSON.stringify(p.scope)===JSON.stringify(v.scope))requireThat(p.end<=v.start||v.end<=p.start,'overlapping fragment');
     }
    }
    requireThat((v.role==='FORM')===!!v.purpose&&(v.role==='MONITOR')===!!v.activity,'missing or misplaced interpretation');
   }else if(v.kind==='BIND'){
    const subject=resolve(v.subject,'MONITOR'),record=resolve(v.record,'FORM');
    const parts=[subject,resolve(v.method,'METHOD'),resolve(v.frequency,'FREQUENCY'),resolve(v.owner,'OWNER'),record];
    requireThat(parts.every(p=>p.stage===subject.stage)&&new Set(parts.map(p=>cell(source(p.anchor)).key)).size===1,'different row or stage');
    requireThat(subject.activity!=='UNRESOLVED'&&(record.purpose==='MONITORING'||(subject.activity==='REPORT_REVIEW'&&record.purpose==='EXTERNAL')),'incompatible purpose');
   }else{
    requireThat(resolve(v.hazard,'HAZARD').stage===v.origin,'wrong origin');source(v.routeProof);
    const origin=v.stages.indexOf(v.origin);
    requireThat(origin>=0&&new Set(v.stages).size===v.stages.length,'invalid route');
    const combo=['ALL','ALTERNATIVES','UNDETERMINED'].includes(v.mode);
    requireThat(combo===(v.members.length>1)&&new Set(v.members.map(m=>m.measure.key)).size===v.members.length,'invalid combination');
    if(v.mode==='ALL'||v.mode==='ALTERNATIVES'){requireThat(v.necessityProof,'missing necessity proof');source(v.necessityProof);}
    for(const m of v.members){
     const i=v.stages.indexOf(m.stage);
     requireThat(v.mode==='LOCAL'?i===origin:v.mode==='DOWNSTREAM'?i>origin:i>=origin,'invalid stage');
     const measure=resolve(m.measure,'CONTROL'),point=resolve(m.point,'POINT');
     requireThat(measure.stage===m.stage&&point.stage===m.stage,'wrong control stage');
     if(m.classification==='OTHER')requireThat(!m.criterion,'unexpected criterion');
     else {requireThat(m.criterion,'missing criterion');const criterion=resolve(m.criterion,m.classification==='CCP'?'CRITICAL_LIMIT':'ACTION_CRITERION');
      requireThat(criterion.stage===m.stage&&cell(source(criterion.anchor)).key===cell(source(point.anchor)).key,'criterion outside point row');}
    }
    if(v.effectiveness){requireThat(v.effectiveness.evidence!==v.routeProof&&v.effectiveness.evidence!==v.necessityProof,'separate effectiveness evidence required');source(v.effectiveness.evidence);requireThat(v.effectiveness.conclusion!=='SUPPORTED'||v.mode!=='UNDETERMINED','unresolved combination');}
   }
   items.set(c.key,{value:v,version:c.version,status:'PENDING',author:actor});
  }else{
   requireThat(old&&old.version===c.version&&old.author!==actor,'stale or self review');
   if(c.action==='REVIEW'){
    requireThat(old.status==='PENDING','already reviewed');old.reviewer=actor;old.status=c.approve?'APPROVED':'REJECTED';
   }else{
    requireThat(old.status==='APPROVED'&&old.reviewer!==actor,'independent approval required');old.status='FROZEN';
   }
  }
 }
 if(final)for(const x of items.values())requireThat(['FROZEN','REJECTED'].includes(x.status),'pending semantic review');
 return Object.fromEntries(items);
}
export async function loadSemantic(tx:Prisma.TransactionClient,revision:string,final=false){
 const rows=await tx.semanticEvent.findMany({where:{revision},orderBy:{seq:'asc'}});
 const events=rows.map(({actor,body,at})=>({actor,body,at:at.toISOString()}));
 const ids=new Set<string>();
 for(const e of events){const c=semanticCommand.parse(e.body);if(c.action!=='PROPOSE')continue;
  const v=c.value;if(v.kind==='PART')ids.add(v.anchor);
  if(v.kind==='CHAIN'){ids.add(v.routeProof);if(v.necessityProof)ids.add(v.necessityProof);if(v.effectiveness)ids.add(v.effectiveness.evidence);}
 }
 const anchors=ids.size?await tx.sourceAnchor.findMany({where:{id:{in:[...ids]},batch:{studyRevisionId:revision}},include:{batch:{select:{sourceFileVersionId:true}}},orderBy:{id:'asc'}}):[];
 const sources=anchors.map(({batch,...a})=>({...a,anchorId:a.id,fileVersionId:batch.sourceFileVersionId}));
 return {events,sources,items:semanticView(events,new Map(sources.map(s=>[s.anchorId,s])),final)};
}
