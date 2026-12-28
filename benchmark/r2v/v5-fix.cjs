// node -r tsx/cjs benchmark/r2v/v5-fix.cjs
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto');
const {eventSchema,analyzeEvent}=require('../../src/modules/reanalysis/reanalysis.ts'),cases=require('./v5-cases.cjs'),base=require('./v4-fix-output/results.json');
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,f))).digest('hex');
const fingerprints=Object.fromEntries(['v4-fix-output/results.json','v5-cases.cjs','v5-fix.cjs','../../src/modules/reanalysis/eventImpact.ts','../../src/modules/screening/routeScreen.ts','../../src/modules/reanalysis/reanalysis.ts','../../src/modules/screening/qKnowledge.ts','../../src/modules/screening/qualityContext.ts','../../src/domain/screening/planControls.ts'].map(f=>[f,hash(f)]));
const rows=[];
for(const {id,plan} of base){const p=plan.products[0],steps=p.processSteps;assert.equal(steps.length,7);
 cases[id].forEach(([type,a,b,expected,negative,goal],i)=>{
 const kind=i<2?'change':type,details=kind==='change'?{before:a,after:b}:kind==='information'?{information:b,source:'模拟通报，非真实事件'}:kind==='incident'?{incident:a,lots:b}:{control:a,failure:b,lots:'模拟批次，尚未出货'};
 const e=eventSchema.parse({kinds:[kind],date:'',summary:a+'：'+b,productId:p.id,stepId:'',hazardId:'',details,...(kind==='change'?{area:type,stage:'拟变更'}:kind==='information'?{term:a}:{cause:'尚未确定'})});
 const run=input=>{const copy=structuredClone(plan);const r=analyzeEvent(eventSchema.parse(input),copy.products);assert(r);assert.deepEqual(copy,plan);assert.equal(r.urgent,['incident','failure'].includes(kind));return r};
 const auto=run(e),manualInput={...e,stepId:steps[expected[0]-1].id},manual=run(manualInput);
 const evidence=auto.advice.filter(x=>x.includes('原计划候选：')||x.includes('名称或词典别名候选'));
 const found=steps.flatMap((s,j)=>evidence.some(x=>x.split('。建议：')[0].split(/[：；]/).some(v=>v.startsWith(s.name+' / ')||v===p.name+' / '+s.name||v.startsWith(p.name+' / '+s.name+' / ')))?[j+1]:[]);
 const hit=expected.filter(n=>found.includes(n)),added=manual.advice.filter(x=>!auto.advice.includes(x));
 rows.push({key:id+(i+1),product:p.name,steps:steps.map(s=>s.name),expected,negative,goal,e,auto,manualInput,manual,added,found,hit,unchanged:true});
 console.log(id+(i+1),expected.join(),found.join()||'-',auto.advice.filter(x=>x.includes('候选')||x.includes('建议：')||/新增|未匹配|旧原料|物料|差异|原有|未识别/.test(x)&&!x.startsWith('对照变化')).map(x=>x.slice(0,105)).join('|'));
 });}
const baseline=require('./v5-results.json');
for(const k of ['v4-fix-output/results.json','v5-cases.cjs'])assert.equal(fingerprints[k],baseline.fingerprints[k]);
for(const [i,r] of rows.entries()){
 assert.deepEqual(r.e,baseline.rows[i].e);assert.deepEqual(r.manual.impacts,r.auto.impacts);
 const structured=r.steps.flatMap((_,j)=>r.auto.impacts.some(x=>x.stepId===base.find(b=>b.id===r.e.productId).plan.products[0].processSteps[j].id)?[j+1]:[]);
 assert.deepEqual(structured,r.expected,r.key);assert.deepEqual(r.found,r.expected,r.key+' 文本范围');
 if(r.e.term)assert(r.auto.advice.some(a=>a.includes('名称或词典别名候选')&&a.includes(r.steps[r.expected[0]-1]+' / ')));
 if(r.auto.urgent)assert(r.auto.advice.some(a=>a.startsWith(r.key==='D3'?'涉及已出货':'涉及未出货')));
}
assert.equal(rows.length,24);console.log('targets',rows.reduce((n,r)=>n+r.expected.length,0),'hits',rows.reduce((n,r)=>n+r.hit.length,0),'added',new Set(rows.flatMap(r=>r.added.map(x=>x.split('：')[0]))));
fs.writeFileSync(path.join(__dirname,'v5-fix-results.json'),JSON.stringify({fingerprints,rows},null,2));
