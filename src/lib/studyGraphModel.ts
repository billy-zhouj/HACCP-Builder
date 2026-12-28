import { cell, matchPair } from "@/lib/studyRow";
import { z } from "zod";
import { StudySetupError } from "@/lib/studySetup";

const key = z.string().trim().min(1).max(120);
const ids = z.array(key).min(1).refine(xs => new Set(xs).size === xs.length);
const kind = z.enum(["PRODUCT","MATERIAL","STEP","HAZARD","CONTROL","POINT","MONITOR","FORM","DOCUMENT"]);
const routes = {
  INPUT: ["MATERIAL","STEP"], NEXT: ["STEP","STEP"], PROCESS: ["PRODUCT","STEP"],
  AT_STEP: ["STEP","HAZARD"], ADDRESSED_BY: ["HAZARD","CONTROL"],
  APPLIED_AT: ["CONTROL","POINT"], CHECKED_BY: ["CONTROL","MONITOR"],
  MONITORED_BY: ["POINT","MONITOR"], RECORDED_IN: ["MONITOR","FORM"], REFERENCES: ["FORM","DOCUMENT"],
} as const;
const route = z.enum(["INPUT","NEXT","PROCESS","AT_STEP","ADDRESSED_BY","APPLIED_AT","CHECKED_BY","MONITORED_BY","RECORDED_IN","REFERENCES"]);
const edge = {from:key,to:key,type:route};
const command = z.discriminatedUnion("action", [
  z.object({action:z.literal("OBJECT"),key,kind,label:z.string().trim().min(1).max(300),factIds:ids,inheritedFrom:key.optional()}).strict(),
  z.object({action:z.literal("REPLACE"),previous:ids,objects:z.array(z.object({key,kind,label:z.string().trim().min(1).max(300),factIds:ids}).strict()).max(100)}).strict(),
  z.object({action:z.literal("PROPOSE"),...edge,proof:ids.optional(),sharing:z.string().trim().min(1).max(1000).optional(),direction:key.optional()}).strict(),
  z.object({action:z.literal("WITHDRAW"),...edge}).strict(),
  z.object({action:z.literal("REVIEW"),...edge,decision:z.enum(["CONFIRM","REJECT"])}).strict(),
  z.object({action:z.literal("RESOLVE"),factIds:ids,selectedId:key.nullable(),excluded:z.array(z.object({id:key,reason:z.string().trim().min(1).max(2000)}).strict()).optional()}).strict(),
]);
export const request = z.object({command,reason:z.string().trim().min(1).max(2000)}).strict();
const event = request.extend({actor:key,at:z.string().datetime()}).strict();
type Event = z.infer<typeof event>;
type Node = Extract<Event["command"],{action:"OBJECT"}>;
type Link = Pick<Extract<Event["command"],{action:"PROPOSE"}>,"from"|"to"|"type">;
export const factContext=z.object({objectKey:key.optional(),condition:key.optional(),period:key.optional(),unit:key.optional(),operator:key.optional()}).strict();
export function proposition(f:{scope:string,field:string,context?:z.infer<typeof factContext>}) {
  const c=f.context;
  return JSON.stringify([f.scope,f.field,c?.objectKey,c?.condition,c?.period]);
}
export function reading(f:{value:string,context?:z.infer<typeof factContext>}) {
  return JSON.stringify([f.value,f.context?.unit,f.context?.operator]);
}
export const evidence = z.object({id:key,context:factContext.optional(),reviews:z.array(z.object({decision:z.string(),reason:z.string(),reviewerId:z.string(),value:z.string().nullish()})).optional(),field:z.string(),scope:z.string(),value:z.string(),status:z.string(),
  sources:z.array(z.object({anchorId:key,at:z.string(),raw:z.string(),heading:z.string().nullish(),hold:z.string().nullish(),contentRole:z.string().nullish(),locator:z.unknown().optional(),batchId:key.optional(),fileVersionId:z.string().nullable()})).min(1)});
type Fact = z.infer<typeof evidence>;
const edgeKey = (e:Link) => JSON.stringify([e.type,e.from,e.to]);
function check(ok:unknown,code:string,message:string): asserts ok {
  if (!ok) throw new StudySetupError(409,code,message);
}

// Project append-only events in transaction order; only confirmed facts can support a node.
export function projectGraph(input:unknown, rows:Fact[], freeze=false,appending=true,legacy=false) {
  const parsed = z.array(event).safeParse(input);
  check(parsed.success,"GRAPH_INVALID","关系事件结构异常");
  return replayEvents(parsed.data,rows,freeze,appending,legacy);
}

// Read-only compatibility for signed historical projections, never for draft writes.
export function replayV4(input:unknown,rows:Fact[]) {
  return replayEvents(z.array(event).parse(input),rows,true,false,true);
}
export function replayUnverified(input:unknown,rows:Fact[]) {
  return replayEvents(z.array(event).parse(input),rows,false,false,true);
}
function replayEvents(events:Event[],rows:Fact[],freeze:boolean,appending:boolean,legacy:boolean) {
  const facts = rows.filter(f=>f.status === "CONFIRMED");
  const byId = new Map(facts.map(f=>[f.id,f]));
  const groups = new Map<string,string[]>();
  for (const f of facts) {
    const k = proposition(f);
    const list = groups.get(k) ?? [];
    list.push(f.id); groups.set(k,list);
  }
  const differences = [...groups.keys()].sort().map(k=>groups.get(k)!).filter(g=>new Set(g.map(id=>reading(byId.get(id)!))).size>1)
    .map(g=>({groupKey:proposition(byId.get(g[0])!),factIds:g.sort(),versions:[] as number[],resolution:null as null | {selectedId:string|null,eventIndex:number}}));
  const groupOf=new Map(differences.flatMap(g=>g.factIds.map(id=>[id,g] as const)));
  const objects = new Map<string,Node>();
  const links = new Map<string,Link & {status:"PENDING"|"CONFIRMED"|"REJECTED",proposedBy:string,proposal:number}>();
  const anchors=new Set(facts.flatMap(f=>f.sources.map(s=>s.anchorId)));
  const inactive = new Set<string>();
  const retired=new Set<string>();
  function install(c:Node) {
    check(!objects.has(c.key)&&!retired.has(c.key),"GRAPH_DUPLICATE_KEY","业务标识已占用或撤销");
    check(c.factIds.every(id=>byId.has(id)),"GRAPH_FACT_INVALID","对象只能引用本修订已确认的事实");
    check(new Set(c.factIds.map(id=>byId.get(id)!.scope)).size===1,"GRAPH_SCOPE_INVALID","同一对象的事实范围必须一致");
    objects.set(c.key,c);
  }
  for (const [index,e] of events.entries()) {
    const c = e.command;
    if (c.action === "RESOLVE") {
      const sorted = [...c.factIds].sort();
      const group=groupOf.get(sorted[0]);
      const members=new Set(sorted), excluded=new Set(c.excluded?.map(x=>x.id));
      check(group && sorted.every(id=>groupOf.get(id)===group) && new Set(sorted.map(id=>reading(byId.get(id)!))).size>1 && (c.selectedId===null || members.has(c.selectedId)),"GRAPH_GROUP_INVALID","请核对差异组和采信记录");
      check(excluded.size===(c.excluded?.length??0) && [...excluded].every(id=>members.has(id)&&id!==c.selectedId) && excluded.size<sorted.length,"GRAPH_EXCLUSION","排除依据无效");
      // Replay side effects even for superseded decisions. Only the complete version determines active evidence.
      check(!group.resolution,"GRAPH_GROUP_RESOLVED","差异组已经裁决");
      group.versions.push(index);
      if(sorted.length===group.factIds.length) {
        group.resolution={selectedId:c.selectedId,eventIndex:index};
        for(const id of sorted) if(excluded.has(id)||(c.selectedId && reading(byId.get(id)!)!==reading(byId.get(c.selectedId)!))) inactive.add(id);
      }
      // A later interpretation of endpoint evidence requires a fresh review.
      const touched=new Set(sorted.flatMap(id=>byId.get(id)!.sources.map(s=>s.anchorId)));
      for (const link of links.values()) {
        if(link.status!=="CONFIRMED") continue;
        const proposal=events[link.proposal].command;
        const proofChanged=proposal.action==="PROPOSE" && proposal.proof?.some(id=>touched.has(id));
        if (proofChanged || [link.from,link.to].some(k=>objects.get(k)!.factIds.some(id=>members.has(id)))) link.status="PENDING";
      }
      // A later group version will re-evaluate all supporting records.
    } else if (c.action === "OBJECT") {
      install(c);
    } else if(c.action==="REPLACE") {
      const old=new Set(c.previous);
      check(c.previous.every(k=>objects.has(k)),"GRAPH_OBJECT_UNKNOWN","原对象不存在");
      check([...links.values()].every(l=>!old.has(l.from)&&!old.has(l.to)),"GRAPH_LINKED","请先独立撤回相关关系");
      for(const k of old) {
        const same=c.objects.find(n=>n.key===k);
        if(same) check(same.kind===objects.get(k)!.kind,"GRAPH_KIND","原键不能改为不同对象类型");
        else retired.add(k);
        objects.delete(k);
      }
      for(const n of c.objects) install({...n,action:"OBJECT"});
    } else {
      const id=edgeKey(c), link=links.get(id);
      if (c.action === "PROPOSE") {
        const [a,b]=routes[c.type];
        check(!link && c.from!==c.to && objects.get(c.from)?.kind===a && objects.get(c.to)?.kind===b,"GRAPH_EDGE_INVALID","关系重复、端点缺失或方向不符");
        check(legacy || !!c.proof?.length || !appending,"GRAPH_PROOF","新关系必须逐项提供原文证明");
      const endpointAnchors=new Set([...objects.get(c.from)!.factIds,...objects.get(c.to)!.factIds].flatMap(id=>byId.get(id)!.sources.map(s=>s.anchorId)));
      check(!c.proof || (c.proof.every(x=>anchors.has(x)) && (legacy || c.proof.every(x=>endpointAnchors.has(x)) || !appending)),"GRAPH_PROOF","关系证明须来自关系端点事实的原文锚点");
        links.set(id,{type:c.type,from:c.from,to:c.to,status:"PENDING",proposedBy:e.actor,proposal:index});
      } else if (c.action === "WITHDRAW") {
        check(link && link.proposedBy!==e.actor,"GRAPH_WITHDRAW_INVALID","须由独立复核人撤回已有关系");
        links.delete(id);
      } else {
        check(link?.status === "PENDING","GRAPH_NOT_PENDING","关系不存在或已裁决");
        check(link.proposedBy!==e.actor,"GRAPH_SELF_REVIEW","关系须由另一人复核");
        link.status=c.decision==="CONFIRM"?"CONFIRMED":"REJECTED";
      }
    }
  }
  return finalizeGraph({events,facts,byId,objects,links,inactive,differences,groupOf,freeze,appending,legacy});
}

type Difference={groupKey:string;factIds:string[];versions:number[];resolution:null|{selectedId:string|null;eventIndex:number}};
type Relation=Link & {status:"PENDING"|"CONFIRMED"|"REJECTED";proposedBy:string;proposal:number};
function finalizeGraph({events,facts,byId,objects,links,inactive,differences,groupOf,freeze,appending,legacy}:{
  events:Event[];facts:Fact[];byId:Map<string,Fact>;objects:Map<string,Node>;links:Map<string,Relation>;
  inactive:Set<string>;differences:Difference[];groupOf:Map<string,Difference>;freeze:boolean;appending:boolean;legacy:boolean;
}) {
  const active = (n:Node)=>n.factIds.filter(id=>!inactive.has(id));
  const nodes=[...objects.values()].map(n=>{
    const activeFactIds=active(n);
    if(!legacy && n.kind==='CONTROL' && appending && freeze){
      check(!activeFactIds.some(id=>byId.get(id)!.sources.some(s=>['CRITICAL_LIMIT','ACTION_CRITERION'].includes(cell(s).role))), 'CRITERION_NOT_CONTROL','限值和行动准则不能直接作为控制措施');
    }
    const status=!activeFactIds.length?"UNSUPPORTED":n.factIds.some(id=>groupOf.get(id)?.resolution===null)?"NEEDS_REVIEW":"ACTIVE";
    return {...n,activeFactIds,status};
  });
  const unsettled=new Set(nodes.filter(n=>n.status!=="ACTIVE").map(n=>n.key));
  const relations=[...links.values()].map(l=>l.status==="CONFIRMED" && (unsettled.has(l.from)||unsettled.has(l.to))?{...l,status:"PENDING" as const}:l);
  if(freeze && nodes.some(n=>n.status==="UNSUPPORTED")) throw new StudySetupError(409,"GRAPH_INACTIVE","存在无有效事实的对象，请修正或撤销");
  const valid=(k:string)=>active(objects.get(k)!).length>0;
  const liveAnchors=new Set(facts.filter(f=>!inactive.has(f.id)).flatMap(f=>f.sources.map(s=>s.anchorId)));
  for(const l of relations) {
    const p=events[l.proposal].command;
    if(p.action!=="PROPOSE" || l.status==="REJECTED") continue;
    const scope=(k:string)=>byId.get(objects.get(k)!.factIds[0])!.scope;
    const latest=events[events.length-1]?.command;
    if(freeze || (appending && latest && (latest.action==="PROPOSE" || (latest.action==="REVIEW" && latest.decision==="CONFIRM")) && edgeKey(latest)===edgeKey(l))) {
      check(scope(l.from)===scope(l.to)||p.sharing,"GRAPH_SCOPE_INVALID","跨范围关系必须说明共享范围与依据并独立复核");
      const endpointAnchors=new Set([...objects.get(l.from)!.factIds,...objects.get(l.to)!.factIds].flatMap(id=>byId.get(id)!.sources.map(s=>s.anchorId)));
      check(legacy || (!!p.proof?.length && p.proof.every(id=>liveAnchors.has(id)&&endpointAnchors.has(id))) || !freeze,"GRAPH_PROOF","请补充仍有效且属于关系端点事实的原文依据，旧关系需撤回重提");
      check(l.type!=="NEXT" || p.direction,"GRAPH_DIRECTION","工序方向须说明顺序或返工依据");
    }
  }
  if (freeze) {
    check(differences.every(g=>g.resolution),"GRAPH_UNRESOLVED","同范围同字段存在差异，请说明并存理由或选择采信记录");
    check(relations.every(l=>l.status==="REJECTED" || (valid(l.from)&&valid(l.to))),"GRAPH_INACTIVE","关系缺少有效证据，请撤回或否决");
    check(relations.every(l=>l.status!=="PENDING"),"GRAPH_PENDING","存在待复核关系");
  }
  const bound=new Set(nodes.flatMap(n=>n.factIds));
  return {events,nodes,relations,differences,unbound: facts.filter(f=>!bound.has(f.id)&&!inactive.has(f.id)).map(f=>f.id).sort()};
}

export type Graph = ReturnType<typeof projectGraph>;
export function suggest(graph:Graph,facts:Fact[],offset=0,limit=100) {
  const index=new Map(facts.map(f=>[f.id,f]));
  const existing=new Set(graph.relations.map(edgeKey));
  const items:(Link & NonNullable<ReturnType<typeof matchPair>>)[]=[];
  const buckets=new Map<string,Set<string>>();
  const nodes=graph.nodes.filter(n=>n.status==="ACTIVE").sort((a,b)=>a.key<b.key?-1:1).map(n=>{
    const rows=n.activeFactIds.map(id=>index.get(id)!);
    const refs=[...new Set(rows.flatMap(f=>f.sources.flatMap(s=>{
      const c=cell(s);
      return c.blocked?[]:c.key?[`row:${c.key}`]:c.table?[]:[`anchor:${s.anchorId}`];
    })))].sort();
    const scope=rows[0].scope;
    for(const ref of [...refs,null]) {
      const k=JSON.stringify([scope,n.kind,ref]);
      const keys=buckets.get(k)??new Set<string>();keys.add(n.key);buckets.set(k,keys);
    }
    return {...n,refs,scope,rows,text:rows.map(f=>f.value)};
  });
  const byKey=new Map(nodes.map(n=>[n.key,n]));
  let skipped=0;
  for(const type of Object.keys(routes) as Link["type"][]) {
    if(type==="NEXT") continue;
    const [a,b]=routes[type];
    for(const left of nodes) if(left.kind===a) {
      const seen=new Set<string>();
      for(const ref of [...left.refs,null]) {
        const targets=buckets.get(JSON.stringify([left.scope,b,ref]));
        if(!targets) continue;
        for(const to of ref?targets:left.text.filter(v=>targets.has(v))) {
          const pair={type,from:left.key,to};
          if(seen.has(to)||existing.has(edgeKey(pair))) continue;
          const match=matchPair(left.rows,byKey.get(to)!.rows,a,b,to);
          if(!match) continue;
          seen.add(to);
          if(skipped++<offset) continue;
          if(items.length===limit) return {items,truncated:true,nextOffset:offset+limit};
          items.push({...pair,...match});
        }
      }
    }
  }
  return {items,truncated:false,nextOffset:null};
}
