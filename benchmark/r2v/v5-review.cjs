const {rows}=require('./v5-results.json'),base=require('./v4-fix-output/results.json'),{eventSchema,analyzeEvent}=require('../../src/modules/reanalysis/reanalysis.ts'),assert=require('assert/strict');
const diagnostic=[],metrics=[];
for(let i=1;i<=4;i++){
 const d=rows.filter(r=>r.key.endsWith(i));assert.equal(d.length,6);
 metrics.push({group:i,expected:d.flatMap(r=>r.expected).length,found:d.flatMap(r=>r.found).length,hits:d.flatMap(r=>r.hit).length,complete:d.filter(r=>r.hit.length===r.expected.length).length});
 for(const r of d){const p=base.find(x=>x.id===r.key[0]).plan.products[0];assert.equal(r.added.length,2);assert(p.processSteps.every(s=>s.id===r.manualInput.stepId||r.added.join('').includes(s.name)));
 if(r.auto.urgent)assert(r.auto.advice.some(x=>x.startsWith(i===3?'涉及已出货':'涉及未出货')));
 if(r.e.term){const s=p.processSteps[r.expected[0]-1],term=s.hazards[0].description;const a=analyzeEvent(eventSchema.parse({...r.e,term}),[structuredClone(p)]);const ok=x=>x.advice.some(v=>v.includes('名称或词典别名候选')&&v.includes(s.name+' / '));diagnostic.push({key:r.key,original:r.e.term,term,before:ok(r.auto),after:ok(a),evidence:a.advice.filter(v=>v.includes('名称或词典别名候选'))})}
 }}
const report={metrics,diagnostic,scope:'仅评估建议中的明确定位；人工选中、范围快照、原文回显和全流程枚举均不算。预设为最低复核工序，额外位置不自动算误报。第三组含5项信息和1项投诉。',review:{A2:'有坚果过敏原差异与标签建议，无工序定位',A3:'额外列出的漏标与毒素预警没有直接对应依据',A4:'剔除专项与上次成功测试追溯有效',C1:'缺少罐型变化与装量、卷封、杀菌依据的关联',D2:'有虾过敏原线索，无工序定位',D3:'命中斩拌，未覆盖包制排查；未确认有金检设备，不宜直接套用剔除建议',D4:'提示记录核实但误指速冻，漏掉冷冻运输',manual:'24组均增加其余六道工序和通用核查，未增加针对性排序',limits:'模拟草案，非现场盲评；未运行数据库及浏览器，不评价持久化和实际处置。'}};
console.log(metrics,diagnostic.map(x=>[x.key,x.before,x.after]));require('fs').writeFileSync(require('path').join(__dirname,'v5-review.json'),JSON.stringify(report,null,2));
