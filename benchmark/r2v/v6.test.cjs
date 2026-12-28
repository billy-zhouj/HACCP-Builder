// Run with tsx --test benchmark/r2v/v6.test.cjs. Simulations, not a release approval.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
const {buildPlanDocx}=require('../../src/modules/export/legacyDocx.ts');
const {parseEnterpriseFile}=require('../../src/lib/enterpriseParse.ts');
const {importAdvice}=require('../../src/modules/imports/importAdvice.ts');
const {analyzeEvent,compareRecord,eventSchema}=require('../../src/modules/reanalysis/reanalysis.ts');
const base=require('./v4-fix-output/results.json'),events=require('./v5-results.json').rows;
// One-based step positions with relevant existing rows. Other targets require step-only review.
const relevant={A1:[2],A2:[1,2,7],A3:[1],A4:[5],B1:[5,6],B2:[1],B3:[5,6],B4:[4],C1:[3,4,5],C2:[1],C3:[1],C4:[4],D1:[3,4],D2:[1],D3:[2],D4:[7],E1:[5,6],E2:[1],E3:[1],E4:[2],F1:[5,6],F2:[1],F3:[1],F4:[6]};
async function review(plan){
 const source=await parseEnterpriseFile('企业草稿.docx',new Uint8Array(await buildPlanDocx(plan)));
 const report=importAdvice({...source,sourceFile:source});assert(!report.blocked);
 return source.anchors.map((a,i)=>({...a,status:report.statuses[i]}));
}
for(const {id,plan,blank,check} of base){
 test(id+' 编制、回传、定点缺陷、企业修订与再导出',async()=>{
  const original=structuredClone(plan),steps=screenPlan([structuredClone(blank)])[0].steps;
  assert.equal(steps.length,7);steps.forEach((s,i)=>assert(s.candidates.some(c=>new RegExp(check[i].pattern).test(c.description))));
  // The enterprise supplies the original rows; uploaded evidence must not overwrite them.
  const draft=structuredClone(plan),row=draft.products[0].processSteps[0].hazards[0];
  row.monitoringTasks[0].frequency='偶尔';const cells=await review(draft);
  const defects=cells.filter(a=>a.field==='monitor.frequency'&&a.raw==='偶尔');assert.equal(defects.length,1);assert.equal(defects[0].status,'建议修订');
  const e=eventSchema.parse(events.find(r=>r.key===id+'2').e),saved=JSON.parse(JSON.stringify(analyzeEvent(e,draft.products)));
  assert.deepEqual(compareRecord(saved,e,draft.products),[]);
  row.monitoringTasks[0].frequency=original.products[0].processSteps[0].hazards[0].monitoringTasks[0].frequency;
  const changes=compareRecord(saved,e,draft.products);assert.equal(changes.length,1);assert.match(changes[0],/监控.*偶尔/);
  const fixed=await review(draft);assert.equal(fixed.find(a=>a.at===defects[0].at)?.raw,row.monitoringTasks[0].frequency);
  assert.equal(fixed.filter(a=>a.field==='monitor.frequency'&&a.status==='已查未命中').length,7);
  assert.equal(fixed.filter(a=>a.raw==='管理方式待判定'&&a.status==='待核实').length,7);
  assert.deepEqual(plan,original);assert.deepEqual(draft,original);
 });
 for(const {key,e,expected} of events.filter(r=>r.e.productId===id))test(key+' 复核范围及危害证据隔离',()=>{
  const p=structuredClone(plan.products[0]),steps=p.processSteps;
  for(const s of steps)for(const description of ['清洗剂残留','已排除'+s.hazards[0].description])s.hazards.push({...s.hazards[0],id:s.id+description,description});
  const old=structuredClone(p),run=input=>analyzeEvent(eventSchema.parse(input),[p]).impacts;
  const hits=run(e);assert.deepEqual(hits,run({...e,stepId:steps[expected[0]-1].id}));assert.deepEqual(p,old);
  assert.deepEqual(hits.map(x=>x.stepId).sort(),expected.map(i=>steps[i-1].id).sort());
  for(const hit of hits){const i=steps.findIndex(s=>s.id===hit.stepId);assert.deepEqual(hit.hazards.map(h=>h.id),relevant[key].includes(i+1)?[steps[i].hazards[0].id]:[],hit.step);}
 });
}
