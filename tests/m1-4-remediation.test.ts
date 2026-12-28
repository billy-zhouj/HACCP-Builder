import test from "node:test";
import assert from "node:assert/strict";
import { projectGraph as project,suggest,request,reading,proposition } from "../src/lib/studyGraphModel";
import { cell,columnRole,matchPair } from "../src/lib/studyRow";
import { projectGraph as v3 } from "../src/lib/studyGraphV3";
import { graphDiff,replayGraph } from "../src/lib/studyGraph";
import { snapshotDigest,snapshotIntegrity } from "../src/lib/snapshotDigest";
const fact=(id:string,value=id,scope="A",field=id)=>({id,value,scope,field,status:"CONFIRMED",sources:[{anchorId:"ref",fileVersionId:"doc",at:"1",raw:"excerpt"}]});
const e=(command:unknown,actor="author")=>({command,actor,reason:"verified",at:new Date(0).toISOString()});
const node=(key:string,kind="STEP",id=key)=>({key,label:key,kind,factIds:[id]});
const obj=(key:string,kind="STEP",id=key)=>e({action:"OBJECT",...node(key,kind,id)});
const facts=[fact("a"),fact("b")], nodes=[obj("a"),obj("b")];
const view=(rows:typeof facts)=>({graph:project([],rows,true),facts:rows});
const replace=(previous:string[],objects:ReturnType<typeof node>[])=>e({action:"REPLACE",previous,objects});
const next={type:"NEXT",from:"a",to:"b"};
 const proposal=e({action:"PROPOSE",...next,proof:["ref"],direction:"step 1 then 2"});
 const draftProposal=e({action:"PROPOSE",...next,direction:"step 1 then 2"});
 const review=e({action:"REVIEW",...next,decision:"CONFIRM"},"reviewer");
const done=[...nodes,proposal,review];
for(const [type,a,b] of [["INPUT","MATERIAL","STEP"],["NEXT","STEP","STEP"],["PROCESS","PRODUCT","STEP"],["AT_STEP","STEP","HAZARD"],["ADDRESSED_BY","HAZARD","CONTROL"],["APPLIED_AT","CONTROL","POINT"],["CHECKED_BY","CONTROL","MONITOR"],["MONITORED_BY","POINT","MONITOR"],["RECORDED_IN","MONITOR","FORM"],["REFERENCES","FORM","DOCUMENT"]]) {
 const pair={type,from:"a",to:"b"};
 const objects=[obj("a",a),obj("b",b)];
 const propose=(proof:string[],sharing?:string)=>e({action:"PROPOSE",...pair,proof,sharing,direction:"forward"});
 const confirm=e({action:"REVIEW",...pair,decision:"CONFIRM"},"reviewer");
 const other=[facts[0],fact("b","b","B")];
 test(`${type} 不得跨范围自动推荐`,()=>assert.deepEqual(suggest(project(objects,other),other).items,[]));
 test(`${type} 跨范围未说明不得冻结`,()=>assert.throws(()=>project([...objects,propose(["ref"]),confirm],other,true),{code:"GRAPH_SCOPE_INVALID"}));
 test(`${type} 明确共享依据及独立复核`,()=>assert.equal(project([...objects,propose(["ref"],"A B shared"),confirm],other,true).relations[0].status,"CONFIRMED"));
 test(`${type} 无效证据锚点`,()=>assert.throws(()=>project([...objects,propose(["missing"])],facts),{code:"GRAPH_PROOF"}));
 test(`${type} 共现候选方向约束`,()=>assert.deepEqual(suggest(project(objects,facts),facts).items.map(x=>x.type),type==="NEXT"?[]:[type]));
}
test("关系独立证据裁决也必须重新核对",()=>{
 const rows=[...facts.map(f=>({...f,sources:[{...f.sources[0],anchorId:f.id}]})),fact("c"),fact("d","new","A","c")];
 const resolved=e({action:"RESOLVE",factIds:["c","d"],selectedId:"c"},"reviewer");
 const endpoints=[{...facts[0],sources:[{...facts[0].sources[0],anchorId:"ref"}]},{...facts[1],sources:[{...facts[1].sources[0],anchorId:"ref"}]}];
 assert.throws(()=>project([...done,resolved],[...endpoints,...rows.slice(2)],true),{code:"GRAPH_PENDING"});
 assert.equal(project([...done,resolved,review],[...endpoints,...rows.slice(2)],true).relations[0].status,"CONFIRMED");
});
test("禁止无方向说明的工序边",()=>assert.throws(()=>project([...nodes,e({...next,action:"PROPOSE",proof:["ref"]})],facts),{code:"GRAPH_DIRECTION"}));
test("无证据旧草稿可读、不可冻结且可撤回",()=>{
 const events=[...nodes,draftProposal,review];
 assert.equal(project(events,facts,false,false).relations.length,1);
 assert.throws(()=>project(events,facts,true),{code:"GRAPH_PROOF"});
 assert.equal(project([...events,e({...next,action:"WITHDRAW"},"reviewer")],facts,true,false).relations.length,0);
});
test("共享锚点超过200项分页无遗漏",()=>{
 const g=project([obj("a","PRODUCT"),...Array.from({length:251},(_,i)=>obj(`s${i}`,"STEP","b"))],facts);
 const first=suggest(g,facts,0,200);assert.equal(first.nextOffset,200);
 const last=suggest(g,facts,200,200);assert.equal(last.nextOffset,null);
 assert.equal(new Set([...first.items,...last.items].map(x=>x.to)).size,251);
});
test("中英文字段角色分离纠偏、验证、频次、责任与记录",()=>{
 assert.equal(columnRole("监控计划/监控 / 内容"),"MONITOR");
 assert.equal(columnRole("Critical Control Point"),"POINT");
 assert.equal(columnRole("(9) Verification Activities"),"VERIFY");
 assert.equal(columnRole("Corrective Action"),"CORRECTION");
 assert.equal(columnRole("(10) Record Keeping"),"FORM");
 assert.equal(columnRole("监控 / 频率"),"FREQUENCY");
 assert.equal(columnRole("监控 / 监控者"),"OWNER");
 assert.equal(columnRole("Monitoring / (4) What"),"MONITOR");
 assert.equal(columnRole("Monitoring / (5) How"),"METHOD");
 assert.equal(columnRole("Monitoring / (6) Frequency"),"FREQUENCY");
 assert.equal(columnRole("Monitoring / (7) Who"),"OWNER");
 assert.equal(columnRole("(8) Corrective Action"),"CORRECTION");
 assert.equal(columnRole("(9) Verification Activities"),"VERIFY");
 assert.equal(columnRole("(10) Record Keeping"),"FORM");
});
test("合并标题可用列路径，合并数据值不可传播",()=>{
 const header={anchorId:"h",fileVersionId:"f",at:"T1R2C1",raw:"监控",heading:"监控计划 / 监控"};
 const data={anchorId:"a",fileVersionId:"f",batchId:"b",at:"T1R3C1",raw:"蒸汽温度",heading:"监控计划 / 监控",locator:{table:1,row:3,col:1,headerRows:[1,2],headerPath:["监控计划","监控"]}};
 assert.equal(cell(header).blocked,false);
 assert.equal(cell(data).role,"MONITOR");
 assert.ok(cell(data).key);
 const merged={...data,anchorId:"m",at:"T1R3C1",locator:{table:1,row:3,col:1,merge:"A3:A4",headerRows:[1,2],headerPath:["监控计划","监控"]}};
 assert.equal(cell(merged).key,null);
 assert.equal(matchPair([{value:"m",sources:[merged]}],[{value:"m",sources:[{...data,anchorId:"v",at:"T1R4C2",locator:{...data.locator,col:2}}]}],"CONTROL","MONITOR","v"),undefined);
});
test("关系证据须精确关联两端，防止同锚点共现误报",()=>{
 const a={value:"清洁",sources:[{anchorId:"x",fileVersionId:"f",at:"P1L1",raw:"清洁与筛网检查",heading:"步骤"}]};
 const b={value:"筛网检查",sources:[{anchorId:"x",fileVersionId:"f",at:"P1L1",raw:"清洁与筛网检查",heading:"步骤"}]};
 assert.equal(matchPair([a],[b],"CONTROL","MONITOR","b"),undefined);
 const cross={...b,sources:[{...b.sources[0],anchorId:"y",fileVersionId:"g",at:"T2R3C4",raw:"其他关系",locator:{sheet:"Sheet1",row:3,col:4,headerPath:["记录"]}}]};
 assert.equal(matchPair([a],[cross],"CONTROL","MONITOR","b"),undefined);
});
test("不同文件可按明确业务键匹配",()=>{
 const rows=[fact("a","b"),{...facts[1],sources:[{...facts[1].sources[0],anchorId:"other",fileVersionId:"other"}]}];
 assert.equal(suggest(project([obj("a","PRODUCT"),obj("b")],rows),rows).items[0].basis,"EXACT_KEY_REFERENCE");
});
test("纠错保留稳定键",()=>assert.equal(project([...nodes,replace(["a"],[{...node("a"),label:"correct"}])],facts,true).nodes.find(n=>n.key==="a")?.label,"correct"));
test("撤销释放事实",()=>assert.deepEqual(project([...nodes,replace(["a"],[])],facts,true).unbound,["a"]));
test("禁止复用已撤销身份",()=>assert.throws(()=>project([...nodes,replace(["a"],[]),obj("a")],facts),{code:"GRAPH_DUPLICATE_KEY"}));
test("原键不能换类型",()=>assert.throws(()=>project([...nodes,replace(["a"],[node("a","PRODUCT")])],facts),{code:"GRAPH_KIND"}));
test("合并对象",()=>assert.equal(project([...nodes,replace(["a","b"],[{...node("c"),factIds:["a","b"]}])],facts,true).nodes.length,1));
test("拆分对象",()=>assert.equal(project([obj("a"),replace(["a"],[node("x","STEP","a"),node("y","STEP","b")])],facts,true).nodes.length,2));
test("关联对象不得静默替换",()=>assert.throws(()=>project([...done,replace(["b"],[])],facts),{code:"GRAPH_LINKED"}));
test("禁止替代不存在的对象",()=>assert.throws(()=>project([replace(["x"],[])],facts),{code:"GRAPH_OBJECT_UNKNOWN"}));
for(const key of ["objectKey","condition","period"]) test(`命题范围隔离 ${key}`,()=>{
 const rows=[{...facts[0],context:{[key]:"alpha"}},{...fact("b","2","A","a"),context:{[key]:"beta"}}];
 assert.notEqual(proposition(rows[0]),proposition(rows[1]));assert.equal(project([],rows,true).differences.length,0);
});
for(const key of ["unit","operator"]) test(`同文本不同 ${key} 要求核对`,()=>{
 const rows=[{...facts[0],context:{[key]:"X"}},{...fact("b","a","A","a"),context:{[key]:"Y"}}];
 assert.notEqual(reading(rows[0]),reading(rows[1]));assert.throws(()=>project([],rows,true),{code:"GRAPH_UNRESOLVED"});
});
for(const key of ["value","scope","field","status"]) test(`未绑定事实 ${key} 变化`,()=>assert.ok(graphDiff(view(facts),view([{...facts[0],[key]:"changed"},facts[1]])).some(c=>c.key[0]==="FACT")));
for(const key of ["fileVersionId","at","raw"]) test(`来源变化 ${key}`,()=>assert.deepEqual(graphDiff(view(facts),view([{...facts[0],sources:[{...facts[0].sources[0],[key]:"new"}]},facts[1]])).map(c=>c.key[0]),["EVIDENCE"]));
test("范围层",()=>assert.equal(graphDiff(view(facts),{...view(facts),scopes:[{productionLineId:"new"}]})[0].key[0],"SCOPE"));
test("文件层",()=>assert.equal(graphDiff(view(facts),{...view(facts),files:[{fileVersionId:"new"}]})[0].key[0],"FILE"));
test("复核理由变化",()=>assert.equal(graphDiff({graph:project(done,facts),facts},{graph:project([...nodes,proposal,{...review,reason:"new"}],facts),facts})[0].key[0],"DECISION"));
test("仅技术主键替换不造差异",()=>assert.deepEqual(graphDiff(view(facts),view(facts.map(f=>({...f,id:`new${f.id}`})))),[]));
test("V2 保留摘要但不虚构关系图",()=>{
 const payload={schemaVersion:2,studyId:"s",revisionId:"r",facts};const snap={payload,sha256:snapshotDigest(payload)};
 assert.equal(snapshotIntegrity(snap),"VERIFIED");assert.throws(()=>replayGraph(snap,"s","r"),{code:"GRAPH_UNAVAILABLE"});
});
test("V3 用原规则重放",()=>{
 const graph=v3([...nodes,e({...next,action:"PROPOSE"}),review],facts,true);
 const payload={schemaVersion:3,studyId:"s",revisionId:"r",facts,graph};
 assert.deepEqual(replayGraph({payload,sha256:snapshotDigest(payload)},"s","r").graph,graph);
});
test("排除同值来源必须有理由",()=>assert.equal(request.safeParse({reason:"r",command:{action:"RESOLVE",selectedId:"a",factIds:["a","b"],excluded:[{id:"b",reason:" "}]}}).success,false));
test("独立排除同值来源时保留审计",()=>{
 const rows=[facts[0],fact("b","a","A","a"),fact("c","other","A","a")];
 const g=project([e({action:"RESOLVE",factIds:["a","b","c"],selectedId:"a",excluded:[{id:"b",reason:"obsolete"}]})],rows,true);
 assert.deepEqual(g.unbound,["a"]);assert.deepEqual(g.differences[0].versions,[0]);
});
