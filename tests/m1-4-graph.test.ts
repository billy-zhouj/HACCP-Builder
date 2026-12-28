import test from "node:test";
import assert from "node:assert/strict";
import { projectGraph, suggest, request } from "../src/lib/studyGraphModel";
import { graphDiff, replayGraph } from "../src/lib/studyGraph";
import { snapshotDigest } from "../src/lib/snapshotDigest";
const facts=["过敏原","标签复核"].map((value,i)=>({id:String(i),value,field:String(i),scope:"产品A",status:"CONFIRMED",sources:[{anchorId:String(i),fileVersionId:String(i),at:"1",raw:value}]}));
const event=(command:unknown,actor="author")=>({command,actor,reason:"核对原件",at:new Date(0).toISOString()});
const objects=["HAZARD","CONTROL"].map((kind,i)=>event({action:"OBJECT",key:String(i),kind,label:facts[i].value,factIds:[String(i)]}));
const link={type:"ADDRESSED_BY",from:"0",to:"1"};
const proposal=event({...link,action:"PROPOSE",proof:["0","1"]});
const decision={...link,action:"REVIEW",decision:"CONFIRM"};
const pending=[...objects,proposal];
const done=[...pending,event(decision,"reviewer")];
test("跨文件同范围仅提示候选，不推定 CCP 或控制有效",()=>{
 const g=projectGraph(objects,facts);
 assert.deepEqual(suggest(g,facts).items,[]);
 assert.equal(g.relations.length,0);
 assert.equal(projectGraph(done,facts,true).relations[0].status,"CONFIRMED");
});
test("跨范围共享须明确依据，且不能据共现猜测方向",()=>{
 const rows=[facts[0],{...facts[1],scope:"B",sources:[facts[1].sources[0]]}];
 assert.equal(suggest(projectGraph(objects,rows),rows).items.length,0);
 assert.throws(()=>projectGraph(done,rows,true),{code:"GRAPH_SCOPE_INVALID"});
 const shared=event({...link,action:"PROPOSE",proof:["0","1"],sharing:"A和B共用程序"});
 assert.equal(projectGraph([...objects,shared,event(decision,"reviewer")],rows,true).relations[0].status,"CONFIRMED");
 assert.throws(()=>projectGraph([...objects,event({...link,action:"PROPOSE"})],facts),{code:"GRAPH_PROOF"});
});
test("禁止自审、逆向关系和未核对关系冻结",()=>{
 assert.throws(()=>projectGraph([...pending,event(decision)],facts),{code:"GRAPH_SELF_REVIEW"});
 assert.throws(()=>projectGraph([...objects,event({...link,action:"PROPOSE",from:"1",to:"0"})],facts),{code:"GRAPH_EDGE_INVALID"});
 assert.throws(()=>projectGraph(pending,facts,true),{code:"GRAPH_PENDING"});
});
test("撤回和否决保留各自审计记录",()=>{
 const g=projectGraph([...done,event({...link,action:"WITHDRAW"},"reviewer"),proposal,event({...decision,decision:"REJECT"},"reviewer")],facts,true);
 assert.equal(g.events.length,7);assert.equal(g.relations[0].status,"REJECTED");
});
test("差异按完整组采信，新增证据重新打开，失去依据不能冻结",()=>{
 const rows=[...facts,{...facts[0],id:"2",value:"新文本"}];
 const events=[...done,event({action:"RESOLVE",factIds:["0","2"],selectedId:"2"},"reviewer")];
 assert.throws(()=>projectGraph(events,rows,true),{code:"GRAPH_INACTIVE"});
 assert.throws(()=>projectGraph(events,[...rows,{...facts[0],id:"3"}],true),{code:"GRAPH_UNRESOLVED"});
});
test("补证后即使两值并存，旧关系也须重新复核",()=>{
 const rows=[...facts,{...facts[0],id:"2",value:"补充"}];
 const events=[...done,event({action:"RESOLVE",factIds:["0","2"],selectedId:null},"reviewer")];
 assert.throws(()=>projectGraph(events,rows,true),{code:"GRAPH_PENDING"});
 assert.equal(projectGraph([...events,event(decision,"reviewer")],rows,true).relations[0].status,"CONFIRMED");
});
test("三轮补证、裁决和复核保持可重放",()=>{
 const rows=[...facts], events:ReturnType<typeof event>[]=[...done];
 for(const id of ["2","3","4"]) {
   rows.push({...facts[0],id,value:id});
   assert.equal(projectGraph(events,rows).relations[0].status,"PENDING");
   events.push(event({action:"RESOLVE",factIds:rows.filter(f=>f.field==="0").map(f=>f.id),selectedId:"0"},"reviewer"),event(decision,"reviewer"));
   assert.equal(projectGraph(events,rows,true).relations[0].status,"CONFIRMED");
 }
});
test("同值证据保留，无依据孤立对象阻止冻结",()=>{
 const rows=[...facts,{...facts[0],id:"2"},{...facts[0],id:"3",value:"other"}];
 const resolve=(selectedId:string)=>event({action:"RESOLVE",factIds:["0","2","3"],selectedId},"reviewer");
 assert.deepEqual(projectGraph([...objects,resolve("2")],rows,true).nodes[0].activeFactIds,["0"]);
 assert.throws(()=>projectGraph([...objects,resolve("3")],rows,true),{code:"GRAPH_INACTIVE"});
});
test("拒绝客户端伪造操作者、跨范围混合或未确认事实",()=>{
 assert.equal(request.safeParse(proposal).success,false);
 assert.throws(()=>projectGraph(objects,[{...facts[0],status:"PENDING"},facts[1]]),{code:"GRAPH_FACT_INVALID"});
 assert.throws(()=>projectGraph([event({action:"OBJECT",key:"x",kind:"PRODUCT",label:"x",factIds:["0","1"]})],[facts[0],{...facts[1],scope:"B"}]),{code:"GRAPH_SCOPE_INVALID"});
});
test("快照校验、归属和事件重放均不可跳过",()=>{
 const graph=projectGraph(done,facts,true);
 const payload={schemaVersion:4,studyId:"s",revisionId:"r",graph,facts};
 const snap={payload,sha256:snapshotDigest(payload)};
 assert.deepEqual(replayGraph(snap,"s","r").graph,graph);
 assert.throws(()=>replayGraph(snap,"s","x"),{code:"GRAPH_UNAVAILABLE"});
 graph.relations.length=0;
 assert.throws(()=>replayGraph(snap,"s","r"),{code:"GRAPH_UNVERIFIED"});
 assert.throws(()=>replayGraph({payload,sha256:snapshotDigest(payload)},"s","r"),{code:"GRAPH_INCONSISTENT"});
});
test("稳定键比较对象值与关系新增，不以时间戳制造差异",()=>{
 const base={graph:projectGraph(objects,facts),facts};
 const changed={graph:projectGraph(done,facts),facts:[facts[0],{...facts[1],value:"修订"}]};
 assert.deepEqual(graphDiff(base,changed).filter(x=>["OBJECT","ADDRESSED_BY"].includes(x.key[0])).map(x=>x.change).sort(),["ADDED","CHANGED"]);
 assert.deepEqual(graphDiff(base,base),[]);
});
