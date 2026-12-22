import test from "node:test";
import assert from "node:assert/strict";
import { cell, columnRole, matchPair, tableFamily } from "../src/lib/studyRow";
import { parseStudyFile } from "../src/lib/studyParsers";
import fs from "node:fs";

const src=(overrides:Record<string,unknown>={})=>({anchorId:"a",fileVersionId:"f",batchId:"b",at:"T1R3C1",raw:"value",heading:"Control plan / Monitoring / (4) What",locator:{sheet:"Plan",row:3,col:1,headerRows:[1,2],headerPath:["Control plan","Monitoring","(4) What"]},...overrides});

test("multilevel English and Chinese header paths classify roles",()=>{
 assert.equal(columnRole("Control plan / Monitoring / (4) What"),"MONITOR");
 assert.equal(columnRole("Control plan / Monitoring / (5) How"),"METHOD");
 assert.equal(columnRole("Control plan / Monitoring / (6) Frequency"),"FREQUENCY");
 assert.equal(columnRole("Control plan / Monitoring / (7) Who"),"OWNER");
 assert.equal(columnRole("Corrective Action"),"CORRECTION");
 assert.equal(columnRole("Verification Activities"),"VERIFY");
 assert.equal(columnRole("Record Keeping"),"FORM");
 assert.equal(columnRole("监控计划 / 监控 / 内容"),"MONITOR");
 assert.equal(columnRole("危害分析 / 显著性 / 判断依据"),"ASSESSMENT");
});

test("merged header is allowed, merged data and template prompt blocked",()=>{
 assert.equal(cell(src({at:"T1R2C1",raw:"Monitoring",locator:{headerPath:["Monitoring"]}})).blocked,false);
 assert.equal(cell(src()).blocked,false);
 assert.equal(cell(src({locator:{sheet:"Plan",row:3,col:1,merge:"A3:A4",headerPath:["Monitoring"]}})).key,null);
 assert.equal(cell(src({hold:"模板仅供参考"})).blocked,true);
 assert.equal(cell(src({contentRole:"TEMPLATE"})).blocked,true);
 assert.equal(cell(src({at:"T1R2C1",locator:{sheet:"Plan",row:2,col:1,headerRows:[1,2],headerPath:["Monitoring"]}})).blocked,true);
});

test("monitoring, method, frequency, owner, correction, verification and records do not cross-link",()=>{
 const left=[{value:"steam temperature",sources:[src()]}];
 for(const [toKind,heading,raw] of [
  ["MONITOR","Control plan / Monitoring / (6) Frequency","each batch"],
  ["MONITOR","Control plan / Monitoring / (7) Who","operator"],
  ["MONITOR","Corrective Action","adjust equipment"],
  ["MONITOR","Verification Activities","review record"],
  ["MONITOR","Record Keeping","batch log"],
  ["MONITOR","Control plan / Monitoring / (5) How","observe display"],
 ] as const) {
  const right=[{value:raw,sources:[src({anchorId:raw,fileVersionId:"other",batchId:"other",at:"T2R3C1",raw,heading,locator:{sheet:"Plan",row:3,col:1,headerPath:[heading]}})]}];
  assert.equal(matchPair(left,right,"CONTROL",toKind,raw),undefined,heading);
 }
});

test("same business row yields auditable candidate with roles and evidence",()=>{
 const l=src({anchorId:"control",at:"T1R4C3",raw:"hazard control",heading:"Control plan / Control measures",locator:{sheet:"Plan",row:4,col:3,headerPath:["Control plan","Control measures"]}});
 const r=src({anchorId:"monitor",at:"T1R4C4",raw:"temperature check",heading:"Control plan / Monitoring / (4) What",locator:{sheet:"Plan",row:4,col:4,headerPath:["Control plan","Monitoring","(4) What"]}});
 const pair=matchPair([{value:"hazard control",sources:[l]}],[{value:"temperature check",sources:[r]}],"CONTROL","MONITOR","monitor");
 assert.equal(pair?.basis,"BUSINESS_ROW");
 assert.deepEqual(pair?.proof,["control","monitor"]);
 assert.equal(pair?.family,"CONTROL_PLAN");
 assert.deepEqual(pair?.roles,["CONTROL","MONITOR"]);
 assert.equal(tableFamily(["HAZARD"]),"HAZARD_ANALYSIS");
});

test("CN04 real OPRP row separates monitoring, frequency, correction, form and verification",async()=>{
 const bytes=fs.readFileSync("benchmark/samples/CN04/CN04_matcha_hazard_control_plan.docx");
 const parsed=await parseStudyFile("CN04_matcha_hazard_control_plan.docx",bytes);
 const expected=new Map([["T12R4C3","ACTION_CRITERION"],["T12R4C4","MONITOR"],["T12R4C5","METHOD"],["T12R4C6","FREQUENCY"],["T12R4C8","CORRECTION"],["T12R4C9","FORM"],["T12R4C10","VERIFY"]]);
 for(const [at,role] of expected) { const a=parsed.anchors.find(x=>x.at===at)!; const s={anchorId:at,fileVersionId:"cn04",batchId:"batch",at:a.at,raw:a.raw,heading:a.heading,locator:a.locator,hold:a.hold,contentRole:a.contentRole}; assert.equal(cell(s).role,role,at); assert.equal(cell(s).blocked,false,at); }
 const control=parsed.anchors.find(x=>x.at==="T12R4C3")!,record=parsed.anchors.find(x=>x.at==="T12R4C9")!;
 assert.equal(matchPair([{value:control.raw,sources:[{anchorId:"c",fileVersionId:"cn04",batchId:"batch",at:control.at,raw:control.raw,heading:control.heading,locator:control.locator}]}],[{value:record.raw,sources:[{anchorId:"r",fileVersionId:"cn04",batchId:"batch",at:record.at,raw:record.raw,heading:record.heading,locator:record.locator}]}],"CONTROL","MONITOR","r"),undefined);
});

test("shared PDF line and unrelated evidence are not relationship proof",()=>{
 const a={value:"cleaning",sources:[src({at:"P25L13",raw:"cleaning and sieve inspection"})]};
 const b={value:"inspection",sources:[src({at:"P25L13",raw:"cleaning and sieve inspection"})]};
 assert.equal(matchPair([a],[b],"CONTROL","MONITOR","b"),undefined);
});
