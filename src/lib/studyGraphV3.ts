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
  z.object({action:z.literal("OBJECT"),key,kind,label:z.string().trim().min(1).max(300),factIds:ids}).strict(),
  z.object({action:z.literal("PROPOSE"),...edge}).strict(),
  z.object({action:z.literal("WITHDRAW"),...edge}).strict(),
  z.object({action:z.literal("REVIEW"),...edge,decision:z.enum(["CONFIRM","REJECT"])}).strict(),
  z.object({action:z.literal("RESOLVE"),factIds:ids,selectedId:key.nullable()}).strict(),
]);
export const request = z.object({command,reason:z.string().trim().min(1).max(2000)}).strict();
const event = request.extend({actor:key,at:z.string().datetime()}).strict();
type Event = z.infer<typeof event>;
type Node = Extract<Event["command"],{action:"OBJECT"}>;
type Link = Pick<Extract<Event["command"],{action:"PROPOSE"}>,"from"|"to"|"type">;
export const evidence = z.object({id:key,field:z.string(),scope:z.string(),value:z.string(),status:z.string(),
  sources:z.array(z.object({anchorId:key,at:z.string(),raw:z.string(),fileVersionId:z.string().nullable()})).min(1)});
type Fact = z.infer<typeof evidence>;
const edgeKey = (e:Link) => JSON.stringify([e.type,e.from,e.to]);
function check(ok:unknown,code:string,message:string): asserts ok {
  if (!ok) throw new StudySetupError(409,code,message);
}

// Project append-only events in transaction order; only confirmed facts can support a node.
export function projectGraph(input:unknown, rows:Fact[], freeze=false) {
  const parsed = z.array(event).safeParse(input);
  check(parsed.success,"GRAPH_INVALID","关系事件结构异常");
  const events = parsed.data;
  const facts = rows.filter(f=>f.status === "CONFIRMED");
  const byId = new Map(facts.map(f=>[f.id,f]));
  const groups = new Map<string,string[]>();
  for (const f of facts) {
    const k = JSON.stringify([f.scope,f.field]);
    const list = groups.get(k) ?? [];
    list.push(f.id); groups.set(k,list);
  }
  const differences = [...groups.keys()].sort().map(k=>groups.get(k)!).filter(g=>new Set(g.map(id=>byId.get(id)!.value)).size>1)
    .map(g=>({factIds:g.sort(),resolution:null as null | {selectedId:string|null,eventIndex:number}}));
  const objects = new Map<string,Node>();
  const links = new Map<string,Link & {status:"PENDING"|"CONFIRMED"|"REJECTED",proposedBy:string}>();
  const inactive = new Set<string>();
  const bound = new Set<string>();
  for (const [index,e] of events.entries()) {
    const c = e.command;
    if (c.action === "RESOLVE") {
      const sorted = [...c.factIds].sort();
      const group = differences.find(g=>sorted.every(id=>g.factIds.includes(id)));
      check(group && (c.selectedId===null || sorted.includes(c.selectedId)),"GRAPH_GROUP_INVALID","请核对差异组和采信记录");
      // Newly confirmed evidence reopens a group without erasing its prior decision.
      if (sorted.length !== group.factIds.length) continue;
      check(!group.resolution,"GRAPH_GROUP_RESOLVED","差异组已经裁决");
      group.resolution={selectedId:c.selectedId,eventIndex:index};
      // A later interpretation of endpoint evidence requires a fresh review.
      for (const link of links.values()) {
        if (link.status === "CONFIRMED" && [link.from,link.to].some(k=>objects.get(k)!.factIds.some(id=>sorted.includes(id)))) link.status="PENDING";
      }
      for (const id of sorted) if (c.selectedId && id!==c.selectedId) inactive.add(id);
    } else if (c.action === "OBJECT") {
      check(!objects.has(c.key),"GRAPH_DUPLICATE_KEY","该业务标识已存在");
      check(c.factIds.every(id=>byId.has(id)),"GRAPH_FACT_INVALID","对象只能引用本修订已确认的事实");
      check(new Set(c.factIds.map(id=>byId.get(id)!.scope)).size===1,"GRAPH_SCOPE_INVALID","同一对象的事实范围必须一致");
      objects.set(c.key,c); c.factIds.forEach(id=>bound.add(id));
    } else {
      const id=edgeKey(c), link=links.get(id);
      if (c.action === "PROPOSE") {
        const [a,b]=routes[c.type];
        check(!link && c.from!==c.to && objects.get(c.from)?.kind===a && objects.get(c.to)?.kind===b,"GRAPH_EDGE_INVALID","关系重复、端点缺失或方向不符");
        links.set(id,{type:c.type,from:c.from,to:c.to,status:"PENDING",proposedBy:e.actor});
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
  const active = (n:Node)=>n.factIds.filter(id=>!inactive.has(id));
  const nodes=[...objects.values()].map(n=>({...n,activeFactIds:active(n)}));
  const relations=[...links.values()];
  const valid=(k:string)=>active(objects.get(k)!).length>0;
  if (freeze) {
    check(differences.every(g=>g.resolution),"GRAPH_UNRESOLVED","同范围同字段存在差异，请说明并存理由或选择采信记录");
    check(relations.every(l=>l.status==="REJECTED" || (valid(l.from)&&valid(l.to))),"GRAPH_INACTIVE","关系缺少有效证据，请撤回或否决");
    check(relations.every(l=>l.status!=="PENDING"),"GRAPH_PENDING","存在待复核关系");
  }
  return {events,nodes,relations,differences,unbound: facts.filter(f=>!bound.has(f.id)&&!inactive.has(f.id)).map(f=>f.id).sort()};
}

export type Graph = ReturnType<typeof projectGraph>;
export function suggest(graph:Graph, facts:Fact[]) {
  const index=new Map(facts.map(f=>[f.id,f]));
  const existing=new Set(graph.relations.map(edgeKey));
  const result: (Link & {basis:string})[]=[];
  const nodes=graph.nodes.filter(n=>n.activeFactIds.length).map(n=>({ ...n,
    scope:index.get(n.activeFactIds[0])!.scope,
    anchors:new Set(n.activeFactIds.flatMap(id=>index.get(id)!.sources.map(s=>s.anchorId))),
  }));
  for (const type of Object.keys(routes) as Link["type"][]) {
    const [a,b]=routes[type];
    const targets=nodes.filter(n=>n.kind===b);
    for (const left of nodes.filter(n=>n.kind===a)) for (const right of targets) {
      const pair={type,from:left.key,to:right.key};
      if (left.key===right.key || existing.has(edgeKey(pair))) continue;
      const shared=[...left.anchors].some(id=>right.anchors.has(id));
      if (!shared && (left.scope!==right.scope || type==="NEXT")) continue;
      if (result.length===200) return {items:result,truncated:true};
      result.push({...pair,basis:shared?"SHARED_ANCHOR":"SAME_SCOPE_ONLY"});
    }
  }
  return {items:result,truncated:false};
}
