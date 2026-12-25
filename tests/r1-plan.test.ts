import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {buildPlanDocx} from '../src/lib/exportDocx';
import {assessmentLabel,assessmentSchema,manualSlAssessmentPatch,matrixSignificanceOrPending} from '../src/lib/planAssessment';
import {controlWarnings,controlSchema,criterionFor,modeFor,legacyMonitoring} from '../src/lib/planControls';

const base={id:'a',type:'PHYSICAL',description:'测试危害',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null,requiresPreventiveControl:false};
const tasks=['甲','乙'].map(s=>({target:s+'对象',method:s+'方法',frequency:s+'频率',owner:s+'岗位',record:s+'表单'}));
const control={...base,managementMode:'OPRP',significance:'YES',controlMethod:'独立措施',actionCriterion:'准则值',criticalLimit:'非当前限值',monitoringTasks:tasks};
async function rows(...hazards: (import('../src/lib/planControls').ControlFields & Record<string,unknown>)[]){
  const plan={name:'测试',products:[{name:'产品',ingredients:[],processSteps:[{name:'分选',order:1,hazards}]}],vendors:[],sops:[],haccpTeamMembers:[],recallContacts:[],mockRecallRecords:[]};
  const zip=await JSZip.loadAsync(await buildPlanDocx(plan as unknown as Parameters<typeof buildPlanDocx>[0]));
  const xml=await zip.file('word/document.xml')!.async('string');
  return [...xml.matchAll(/<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g)].map(r=>[...r[1].matchAll(/<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/g)].map(c=>c[1].replace(/<[^>]+>/g,'')));
}
test('R1 初始与历史默认值不产生否定结论',async()=>{
 for(const significance of ['PENDING','INSUFFICIENT','LEGACY',undefined])assert.doesNotMatch(assessmentLabel({...base,significance}),/否/);
 assert.match(assessmentLabel({...base,significance:'NO'}),/否/);
 const table=await rows({...base,significance:'PENDING'});
 assert.ok(table.some(r=>r.length===5 && r[2].includes('待评价')));
});
test('R1 禁止伪造历史状态、无效等级或破坏活动结构',()=>{
 assert.ok(assessmentSchema.safeParse({severity:'PENDING',likelihood:'PENDING'}).success);
 for(const p of [{significance:'LEGACY'},{severity:'INVALID'},{likelihood:false}])assert.equal(assessmentSchema.safeParse(p).success,false);
 for(const p of [{managementMode:'BAD'},{monitoringTasks:[{method:'x'}]},{monitoringTasks:Array(31).fill(tasks[0])}])assert.equal(controlSchema.safeParse(p).success,false);
});
test('R1 不以监控或限值代替控制措施，逐行核对五项',async()=>{
 const data=await rows(control);
 const matrix=data.filter(r=>r.length===10 && r[0].includes('OPRP-1'));
 assert.equal(matrix.length,2);
 matrix.forEach((r,i)=>{
  assert.equal(r[2],'行动准则：准则值');
  assert.deepEqual([...r.slice(3,7),r[9]],Object.values(tasks[i]));
 });
 assert.ok(data.some(r=>r.length===5 && r[4].includes('独立措施')&&!r[4].includes('方法')));
 assert.doesNotMatch(JSON.stringify(data),/非当前限值/);
});
test('R1 历史监控原文保留，不捏造方法',async()=>{
 const old={...base,managementMode:'CCP',monitoringProcedure:'旧程序',criticalLimit:'原限值'};
 const data=await rows(old);
 const row=data.find(r=>r.length===10&&r[0].includes('CCP-1'))!;
 assert.match(row[1],/旧程序/);assert.equal(row[2],'关键限值：原限值');assert.equal(row[4],'待补充');
 assert.equal(legacyMonitoring({...old,monitoringTasks:tasks}),'');
 assert.ok(data.some(r=>r.length===5&&r[4].includes('措施待补充')&&!r[4].includes('旧程序')));
});
test('R1 企业分类与判断树并存，冲突提示不阻断导出',async()=>{
 const conflict={...control,ccpQ1CanBeControlledByPrp:true,significance:'NO'};
 assert.equal(modeFor({...conflict,managementMode:'AUTO'}),'PRP');
 assert.equal(modeFor(conflict),'OPRP');
 assert.ok(controlWarnings(conflict).length>=2);
 const data=JSON.stringify(await rows(conflict));assert.match(data,/OPRP-1/);assert.match(data,/与判断树 PRP 不同/);
});
test('R1 其他控制不套用 CCP 限值或 OPRP 准则',()=>{
 for(const managementMode of ['PRP','PRW','OTHER','PENDING'])assert.doesNotMatch(criterionFor({...control,managementMode}),/准则值|非当前限值/);
 assert.equal(modeFor({...base,ccpQ1CanBeControlledByPrp:false,ccpQ2HasSpecificControlMeasures:false}),'PENDING');
});
test('人工改 S/L 或点重算只按矩阵重算显著性，不覆盖所选 S/L',()=>{
 const owned={severity:'HIGH',likelihood:'POSSIBLE',justification:'原有理由\n旧行'};
 const a=manualSlAssessmentPatch(owned,{likelihood:'RARE'})!;
 assert.equal(a.significance,'NO');
 assert.equal(a.requiresPreventiveControl,false);
 assert.equal(a.isLikelyToOccur,false);
 assert.equal('severity' in a,false); // 不回写覆盖用户 S
 assert.equal('likelihood' in a,false);
 assert.ok(a.justification!.startsWith('原有理由\n旧行'));
 // 第二次修改替换复核标签行，不重复堆叠
 const b=manualSlAssessmentPatch({...owned,justification:a.justification},{severity:'SEVERE',likelihood:'RARE'})!;
 assert.equal(b.significance,'YES');
 assert.equal(b.requiresPreventiveControl,true);
 assert.equal(b.justification!.match(/人工 S\/L 矩阵复核/g)!.length,1);
 // 仅手动改显著性下拉（不带 S/L 或 recalc）不触发矩阵覆盖
 assert.equal(manualSlAssessmentPatch(owned,{}),null);
 // 显式 recalcSignificance 从当前已存 S/L 重算（例如修正历史不同步记录）
 const recalc=manualSlAssessmentPatch({severity:'LOW',likelihood:'RARE'}, {recalcSignificance:true})!;
 assert.equal(recalc.significance,'NO');
 // PENDING 视为待评价，矩阵边界核对
 assert.equal(manualSlAssessmentPatch(owned,{severity:'PENDING'})!.significance,'PENDING');
 assert.equal(manualSlAssessmentPatch(owned,{severity:'PENDING'})!.requiresPreventiveControl,false);
 assert.equal(manualSlAssessmentPatch(owned,{severity:'PENDING'})!.isLikelyToOccur,undefined);
 assert.equal(matrixSignificanceOrPending('MODERATE','ALMOST_CERTAIN'),'YES');
 assert.equal(matrixSignificanceOrPending('MODERATE','LIKELY'),'NO');
 assert.equal(matrixSignificanceOrPending('HIGH','RARE'),'NO');
 assert.equal(matrixSignificanceOrPending('LOW','ALMOST_CERTAIN'),'NO');
});
