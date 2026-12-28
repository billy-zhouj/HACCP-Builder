// node -r tsx/cjs benchmark/r2v/v4-review.cjs
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
const runs=require('./v4-output/results.json');
const summary=runs.map(r=>{
 const copy=structuredClone(r.blank);copy.processSteps[0].name='收货（原料接收）';
 const canonical=screenPlan([copy])[0].steps[0].candidates.map(c=>c.description);
 const a=r.check;assert.equal(a.length,7);assert.ok(!r.readback.missing.length);assert.ok(r.blank.processSteps.every(s=>!s.hazards.length));
 const stats={id:r.id,product:r.name,withCandidates:a.filter(x=>x.candidates.length).length,patternHits:a.filter(x=>x.match.length).length,unknown:a.filter(x=>x.questions.some(q=>q.includes('工序名称未明确匹配'))).length,probeHits:a.filter(x=>x.detected).length,changed:a.filter(x=>x.candidates.join()!=x.variantCandidates.join()).length,changedQuestions:a.filter(x=>x.questions.join()!=x.variantQuestions.join()).length,canonical,canonicalHits:canonical.filter(c=>new RegExp(a[0].pattern).test(c))};
 console.log(r.id,stats.unknown,stats.canonicalHits,canonical.length,canonical.slice(0,2));return stats;
});
const notes={scope:'六个模拟产品，单线简化路线。每步一个预设主题，不代表完整危害标注。只计同工序候选文字，不计追问。空表为blank，模拟企业补充后为plan，不能混计。对照为敏感性测试，不是再分析。',manualReview:'A标签核对、D包装的过敏原声明，B包装、E内包装、F灌装的加工后污染，均有相关提示而未命中原匹配式。仅作人工备注，不改原始分数。',limits:'非生产草案，不用于放行。显著性、判据、分级、现场确认、工艺依据和其他分支未定。每份回读均提示特殊内容须核对原件。',summary};
fs.writeFileSync(path.join(__dirname,'v4-output','summary.json'),JSON.stringify(notes,null,2));
