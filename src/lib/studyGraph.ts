import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { listActiveMemberships } from "@/modules/auth/access";
import { getStudyRevision, StudySetupError } from "@/lib/studySetup";
import { snapshotDigest, snapshotIntegrity, writableRevision } from "@/lib/studyFacts";
import { projectGraph as legacyGraph } from "@/lib/studyGraphV3";
import { evidence, replayV4, replayUnverified, projectGraph, request, suggest, proposition, reading } from "@/lib/studyGraphModel";

async function loadFacts(tx:Prisma.TransactionClient, revisionId:string) {
  const rows=await tx.studyFact.findMany({where:{studyRevisionId:revisionId,status:"CONFIRMED"},orderBy:{id:"asc"},
    select:{id:true,field:true,context:true,value:true,scope:true,status:true,sources:{select:{anchor:{select:{id:true,at:true,raw:true,heading:true,locator:true,hold:true,batchId:true,contentRole:true,
      batch:{select:{studyRevisionId:true,sourceFileVersionId:true}}}}}}}});
  return evidence.array().parse(rows.map(row=>({...row,sources:row.sources.map(({anchor})=>{
    if(anchor.batch.studyRevisionId!==revisionId) throw new StudySetupError(409,"GRAPH_SOURCE_INVALID","来源不属于本修订");
    return {anchorId:anchor.id,at:anchor.at,raw:anchor.raw,heading:anchor.heading,locator:anchor.locator,hold:anchor.hold,batchId:anchor.batchId,contentRole:anchor.contentRole,fileVersionId:anchor.batch.sourceFileVersionId};
  })})));
}

export async function recordGraph(db:PrismaClient,user:string,study:string,id:string,input:unknown) {
  const parsed=request.safeParse(input);
  if(!parsed.success) throw new StudySetupError(422,"INVALID_GRAPH_ACTION","核对操作或理由不完整");
  const c=parsed.data.command;
  return db.$transaction(async tx=>{
    const {study:scope}=await writableRevision(tx,user,study,id);
    const roles=await listActiveMemberships(tx,user,scope.organizationId);
    const reviewer=c.action==="REVIEW" || c.action==="WITHDRAW" || c.action==="RESOLVE";
    if(!roles.some(r=>(r.siteId===null || r.siteId===scope.siteId) && (r.role==="ORG_ADMIN" || r.role===(reviewer?"REVIEWER":"AUTHOR")))) {
      throw new StudySetupError(403,"GRAPH_ROLE_REQUIRED","请由对应场所的编制人或复核人操作");
    }
    const row=await tx.studyRevision.findUniqueOrThrow({where:{id},select:{graphEvents:true}});
    const facts=await loadFacts(tx,id);
    if(c.action==="OBJECT" && c.inheritedFrom) {
      const prior=await tx.studyRevision.findFirst({where:{id:c.inheritedFrom,studyId:study,status:"FROZEN"},select:{revision:true,snapshot:true}});
      const target=await tx.studyRevision.findUniqueOrThrow({where:{id},select:{revision:true}});
      if(!prior || prior.revision>=target.revision || !replayGraph(prior.snapshot,study,c.inheritedFrom).graph.nodes.some(n=>n.key===c.key&&n.kind===c.kind&&n.activeFactIds.length)) throw new StudySetupError(409,"GRAPH_INHERIT","仅允许继承同研究早期冻结修订的有效同类标识");
    }
    if(!Array.isArray(row.graphEvents)) throw new StudySetupError(409,"GRAPH_INVALID","事件格式异常");
    if(c.action==="RESOLVE" || (c.action==="REVIEW" && c.decision==="CONFIRM")) {
      const current=projectGraph(row.graphEvents,facts,false,false);
      if(c.action==="REVIEW" && current.nodes.some(n=>(n.key===c.from||n.key===c.to)&&n.status!=="ACTIVE")) throw new StudySetupError(409,"GRAPH_INACTIVE","请先处理端点差异");
      if(c.action==="RESOLVE") {
        const requested=JSON.stringify([...c.factIds].sort());
        if(!current.differences.some(g=>JSON.stringify(g.factIds)===requested)) throw new StudySetupError(409,"GRAPH_GROUP_CHANGED","差异组已变化，请重新核对全部证据");
      }
    }
    const graph=projectGraph([...row.graphEvents,{...parsed.data,actor:user,at:new Date().toISOString()}],facts);
    await tx.studyRevision.update({where:{id},data:{graphEvents:graph.events}});
    return graph;
  });
}

export function replayGraph(snapshot:{payload:unknown;sha256:string}|null,study:string,id:string) {
  if(!snapshot || snapshotIntegrity(snapshot)!=="VERIFIED") throw new StudySetupError(409,"GRAPH_UNVERIFIED","快照不可验证");
  const p=z.object({studyId:z.literal(study),revisionId:z.literal(id),schemaVersion:z.union([z.literal(2),z.literal(3),z.literal(4),z.literal(5)]),
    scopes:z.array(z.object({productId:z.string().nullish(),productGroupId:z.string().nullish(),productionLineId:z.string().nullish(),note:z.string().nullish()})).default([]),
    files:z.array(z.object({fileVersionId:z.string(),role:z.string().nullish()})).default([]),
    facts:evidence.array(),graph:z.object({events:z.array(z.unknown())}).passthrough()}).safeParse(snapshot.payload);
  if(!p.success) throw new StudySetupError(409,"GRAPH_UNAVAILABLE","快照不含可回放的本修订关系图");
  const project=p.data.schemaVersion===3?legacyGraph:p.data.schemaVersion===4?replayV4:p.data.schemaVersion===5?projectGraph:replayUnverified;
  const graph=p.data.schemaVersion===5?projectGraph(p.data.graph.events,p.data.facts,true,false):project(p.data.graph.events,p.data.facts,true);
  if(snapshotDigest(graph)!==snapshotDigest(p.data.graph)) throw new StudySetupError(409,"GRAPH_INCONSISTENT","快照事件与关系图不一致");
  return {graph,facts:p.data.facts.filter(f=>f.status==="CONFIRMED"),allFacts:p.data.facts,scopes:p.data.scopes,files:p.data.files};
}

type Replay=ReturnType<typeof replayGraph>;
type View=Pick<Replay,"facts"|"graph"> & Partial<Replay>;
function entries({graph,facts,allFacts=facts,scopes=[],files=[]}:View) {
  const rows=new Map<string,string>();
  const lookup=new Map(facts.map(f=>[f.id,f]));
  const layers=new Map<string,string[]>();
  function add(key:string[],value:unknown) {
    const k=JSON.stringify(key),values=layers.get(k)??[];
    values.push(JSON.stringify(value));layers.set(k,values);
  }
  for(const s of scopes) add(["SCOPE"],[s.productId,s.productGroupId,s.productionLineId,s.note]);
  for(const f of files) add(["FILE"],[f.fileVersionId,f.role]);
  const anchors=new Map<string,string>();
  const identify=(id:string)=>{const f=lookup.get(id);return f?[proposition(f),reading(f)]:null;};
  const unbound=new Set(graph.unbound);
  for(const f of allFacts) {
    const k=proposition(f);
    add(["FACT",k],[reading(f),f.status,unbound.has(f.id)]);
    for(const s of f.sources) {
      const ref=JSON.stringify([s.fileVersionId,s.at,s.raw]);
      anchors.set(s.anchorId,ref);add(["EVIDENCE",k],[reading(f),ref]);
    }
    for(const r of f.reviews??[]) add(["DECISION",k],[reading(f),r.decision,r.reason,r.reviewerId,r.value]);
  }
  for(const e of graph.events) {
    const c=e.command;
    if(c.action==="RESOLVE") add(["DECISION","RESOLVE"],[c.factIds.map(identify).sort(),c.selectedId&&identify(c.selectedId),"excluded" in c?c.excluded?.map(x=>[identify(x.id),x.reason]):null,e.actor,e.reason]);
    if("from" in c) add(["DECISION",c.type,c.from,c.to],[c.action,"decision" in c?c.decision:null,e.actor,e.reason,"proof" in c?c.proof?.map(id=>anchors.get(id)).sort():null,"sharing" in c?c.sharing:null,"direction" in c?c.direction:null]);
  }
  for(const [k,v] of layers) rows.set(k,JSON.stringify(v.sort()));
  for(const n of graph.nodes) {
    const fields=n.activeFactIds.map(id=>{
      const f=lookup.get(id)!;
      return JSON.stringify([proposition(f),reading(f)]);
    }).sort();
    rows.set(JSON.stringify(["OBJECT",n.key]),JSON.stringify([n.kind,n.label,fields]));
  }
  for(const l of graph.relations) rows.set(JSON.stringify([l.type,l.from,l.to]),l.status);
  return rows;
}
export function graphDiff(before:View,after:View) {
  const a=entries(before),b=entries(after);
  return [...new Set([...a.keys(),...b.keys()])].sort().filter(k=>a.get(k)!==b.get(k)).map(k=>({
    key:JSON.parse(k),change:!a.has(k)?"ADDED":!b.has(k)?"REMOVED":"CHANGED",before:a.get(k),after:b.get(k),
  }));
}

export async function readGraph(db:PrismaClient,user:string,study:string,ref:string,base?:string,offset=0,limit=100) {
  const {id}=await getStudyRevision(db,user,study,ref);
  const previous=base?await getStudyRevision(db,user,study,base):null;
  return db.$transaction(async tx=>{
    const row=await tx.studyRevision.findUniqueOrThrow({where:{id,studyId:study},select:{status:true,graphEvents:true,snapshot:true}});
    if(row.status==="DRAFT" && !row.snapshot) {
      if(previous) throw new StudySetupError(409,"GRAPH_DRAFT","版本比较仅支持冻结修订");
      const facts=await loadFacts(tx,id);
      const graph=projectGraph(row.graphEvents,facts,false,false);
      return {mode:"DRAFT",id,graph,facts,suggestions:suggest(graph,facts,offset,limit)};
    }
    const view=replayGraph(row.snapshot,study,id);
    if(!previous) return {mode:"SNAPSHOT",id,...view};
    const snapshot=await tx.reviewSnapshot.findUnique({where:{studyRevisionId:previous.id}});
    return {mode:"DIFF",id,base:previous.id,changes:graphDiff(replayGraph(snapshot,study,previous.id),view)};
  },{isolationLevel:"RepeatableRead"});
}
