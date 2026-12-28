import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {buildPlanDocx} from '../src/modules/export/legacyDocx';
import {buildHaccpPlanDocx} from '../src/modules/export/planDocx';
import {buildSupportTemplatesDocx} from '../src/modules/export/supportDocx';
import {riskLevelGrade,readHaccpPlanDocExtras,mergeHaccpPlanDocExtras} from '../src/domain/plan/haccpPlanExtras';
import {assessmentLabel,assessmentSchema,manualSlAssessmentPatch,matrixSignificanceOrPending} from '../src/domain/screening/planAssessment';
import {controlWarnings,controlSchema,criterionFor,modeFor,legacyMonitoring} from '../src/domain/screening/planControls';

const base={id:'a',type:'PHYSICAL',description:'测试危害',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null,requiresPreventiveControl:false};
const tasks=['甲','乙'].map(s=>({target:s+'对象',method:s+'方法',frequency:s+'频率',owner:s+'岗位',record:s+'表单'}));
const control={...base,managementMode:'OPRP',significance:'YES',controlMethod:'独立措施',actionCriterion:'准则值',criticalLimit:'非当前限值',monitoringTasks:tasks};
async function rows(...hazards: (import('../src/domain/screening/planControls').ControlFields & Record<string,unknown>)[]){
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

// --- 独立 HACCP 计划书（按参考蓝本 13 章）与配套模板汇编分离导出 ------------

function decodeXml(s:string){return s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');}
function parseDocTables(xml:string){
 return [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(t=>{
  const rows=[...t[0].matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map(r=>{
   const cells=[...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c=>{
    const gs=c[0].match(/<w:gridSpan w:val="(\d+)"/);
    return {span:gs?Number(gs[1]):1,text:decodeXml([...c[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(x=>x[1]).join(''))};
   });
   return {cells,gridSpan:cells.reduce((a,c)=>a+c.span,0)};
  });
  return {xml:t[0],rows};
 });
}
function mockHaccpSource(){
 const task={target:'温度/时间',method:'现场查看仪表',frequency:'每批',owner:'操作员',record:'灭菌记录表'};
 const plan={
  name:'抹茶危害控制计划',
  facilityProfile:JSON.stringify({facilityName:'示例茶业有限公司',haccpPlanDoc:{docNo:'SC-MC-HACCP-2026',clBasis:{h_ccp:'依据企业杀菌验证报告 RPT-01（测试数据）'},excludedPrpKeys:['special_food_defense']}}),
  products:[{id:'p1',name:'抹茶粉',order:1,productDescription:'蒸青、烘干、灭菌后粉碎',intendedUse:'食品配料',intendedConsumer:'一般公众',packagingType:'复合膜袋',shelfLifeAndStorage:'12 个月',
   ingredients:[{id:'i1',name:'茶鲜叶',order:1,countryOfOrigin:'云南'},{id:'i2',name:'复合膜袋',order:2}],
   processSteps:[
    {id:'s1',name:'原料验收',order:1,description:'查验供方报告',hazards:[{...base,id:'h_op',type:'CHEMICAL',description:'农药残留超标',severity:'HIGH',likelihood:'POSSIBLE',significance:'YES',managementMode:'OPRP',ccpStatus:'PRW',controlMethod:'供方审核+快检',actionCriterion:'快检阴性',monitoringTasks:[{target:'农残快检卡',method:'胶体金法',frequency:'每批',owner:'检验员',record:'快检记录'}],correctionAction:'拒收',verificationProcedure:'报告复核',justification:'种植环节用药风险',ccpQ1CanBeControlledByPrp:false,ccpQ2HasSpecificControlMeasures:true}]},
    {id:'s2',name:'气流灭菌',order:2,description:'高温气流灭菌',hazards:[{...base,id:'h_ccp',type:'BIOLOGICAL',description:'致病菌残留',severity:'SEVERE',likelihood:'POSSIBLE',significance:'YES',managementMode:'CCP',ccpStatus:'CCP',controlMethod:'气流灭菌',criticalLimit:'125–140℃ / 3–5 s',monitoringTasks:[task,{...task,target:'灭菌温度',record:'温度记录'}],correctionAction:'隔离并重新灭菌',verificationProcedure:'每日复核记录',justification:'鲜叶带菌风险高',ccpQ1CanBeControlledByPrp:false,ccpQ2HasSpecificControlMeasures:true,ccpQ3WillLaterStepPreventOrEliminate:false,ccpQ4CanStepPreventOrEliminate:true},{...base,id:'h_prp',type:'PHYSICAL',description:'一般粉尘',severity:'PENDING',likelihood:'RARE',significance:'NO',managementMode:'PRP',ccpStatus:'NOT_A_CCP',controlMethod:'清洁制度'}]},
   ]}],
  vendors:[],
  sops:[
   {id:'sp1',templateKey:'ssop_01_water',title:'SSOP 01 — 水（冰）安全',content:'# SSOP 01\n\n特殊正文暗号-不得进入计划书正文'},
   {id:'sp2',templateKey:'special_food_defense',title:'食品防护计划（防蓄意污染）',content:'# 食品防护\n\n被排除项正文暗号'},
  ],
  haccpTeamMembers:[{id:'m1',name:'张三',role:'质量经理',responsibilities:'组长',order:0}],
 };
 return plan;
}

test('独立 HACCP 计划书按参考蓝本编排 13 章，SOP 不混入正文且第 13 章只列勾选清单',async()=>{
 const plan=mockHaccpSource();
 const zip=await JSZip.loadAsync(await buildHaccpPlanDocx(plan as unknown as Parameters<typeof buildHaccpPlanDocx>[0]));
 const xml=await zip.file('word/document.xml')!.async('string');
 const text=decodeXml([...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]).join(''));
 for(const s of ['文件编号：','SC-MC-HACCP-2026','修  改  页','目  录','1. 关于实施危害控制计划','2. 食品安全小组和组长 任 命 书','3. 食品安全小组岗位职责','4. 原辅料、包装材料、添加剂描述','5. 终产品描述','6. 生产工艺流程及描述','7. 危害分析工作单','8. 危害控制计划表','9. OPRP 控制表','10. 关键限值（CL）的制定依据','11. 纠正措施程序','12. CCP 验证程序','13. 前提方案（PRP）与支撑文件清单','依据企业杀菌验证报告 RPT-01（测试数据）'])assert.ok(text.includes(s),`缺少章节或内容：${s}`);
 // 第 13 章清单含已选 SSOP，不含被取消勾选的食品防护，更不含任何 SOP 正文暗号
 const ch13=text.slice(text.indexOf('13. 前提方案（PRP）与支撑文件清单'));
 assert.ok(ch13.includes('SSOP 01 — 水（冰）安全'));
 assert.ok(!ch13.includes('食品防护计划（防蓄意污染）'),'被取消纳入第13章的文件不应列入清单');
 assert.ok(!text.includes('特殊正文暗号-不得进入计划书正文')&&!text.includes('被排除项正文暗号'),'SOP 模板正文不应并入 HACCP 计划书');
 // 纵向—横向—纵向 三节设置
 const pgsz=[...xml.matchAll(/<w:pgSz[^>]*/g)].map(m=>m[0]);
 assert.equal(pgsz.length,3);
 assert.match(pgsz[1]!,/w:w="16838" w:h="11906" w:orient="landscape"/);
 assert.match(pgsz[0]!,/w:orient="portrait"/);
 assert.match(pgsz[2]!,/w:orient="portrait"/);
 // 13 列危害表与 10 列 CCP/OPRP 表网格严格对齐（含跨行合并行）
 const tables=parseDocTables(xml);
 const hz=tables.find(t=>t.xml.includes('判断树分析'))!;
 assert.ok(hz,'未找到危害分析 13 列表');
 assert.equal(hz.rows.length,3+3); // 3 表头 + 3 危害行
 for(const r of hz.rows)assert.equal(r.gridSpan,13,`13列表某行 gridSpan=${r.gridSpan}`);
 // 首行危害（原料验收 OPRP，首行含步骤格）校验 Q2-Q5 映射：Codex Q1(false)->否, Q2(true)->是, Q3/Q4 未答->—
 const firstHzRow=hz.rows[3]!;
 assert.equal(firstHzRow.cells.length,13);
 assert.deepEqual(firstHzRow.cells.slice(8,12).map(c=>c.text),['否','是','—','—']);
 assert.equal(firstHzRow.cells[4]!.text,'B'); // HIGH×POSSIBLE 矩阵 YES 但非 A → B
 const ccpTables=tables.filter(t=>t.xml.includes('关键控制点名称'));
 assert.equal(ccpTables.length,1);
 assert.equal(ccpTables[0]!.rows.length,2+2); // 2 表头 + 2 条监控活动行
 for(const r of ccpTables[0]!.rows)assert.equal(r.gridSpan,10);
 // 未填细项使用待补充占位，不输出 undefined/NaN
 assert.ok(!text.includes('undefined')&&!text.includes('NaN'));
});

test('配套模板汇编封面与每份正文均带参考声明，且严格按所选子集导出',async()=>{
 const plan=mockHaccpSource();
 const all=await buildSupportTemplatesDocx({companyName:'示例茶业有限公司',planName:plan.name,sops:plan.sops});
 const xml=await (await JSZip.loadAsync(all)).file('word/document.xml')!.async('string');
 const text=decodeXml([...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]).join(''));
 const hits=text.match(/仅供食品安全管理体系建设参考/g)??[];
 assert.ok(hits.length>=3,`封面+2 份正文至少 3 处声明，实际 ${hits.length} 处`);
 assert.ok(text.includes('特殊正文暗号-不得进入计划书正文')&&text.includes('被排除项正文暗号'));
 const single=await buildSupportTemplatesDocx({companyName:'示例茶业有限公司',planName:plan.name,sops:[plan.sops[0]]});
 const sxml=await (await JSZip.loadAsync(single)).file('word/document.xml')!.async('string');
 const stext=decodeXml([...sxml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]).join(''));
 assert.ok(stext.includes('特殊正文暗号-不得进入计划书正文'));
 assert.ok(!stext.includes('被排除项正文暗号'));
});

test('文控扩展 JSON 容错合并与风险等级 A–D 严格服从 S×L 显著性矩阵',()=>{
 assert.deepEqual(readHaccpPlanDocExtras('{broken json'),{});
 assert.deepEqual(readHaccpPlanDocExtras(null),{});
 const prev=readHaccpPlanDocExtras({haccpPlanDoc:{docNo:'A-1',clBasis:{h1:'旧依据',h2:'保留依据'},materialSpecs:{i1:{origin:'云南',storage:'阴凉'}}}});
 const merged=mergeHaccpPlanDocExtras(prev,{clBasis:{h1:'新依据'},materialSpecs:{i1:{storage:'冷藏'}}});
 assert.equal(merged.docNo,'A-1');
 assert.deepEqual(merged.clBasis,{h1:'新依据',h2:'保留依据'});
 assert.deepEqual(merged.materialSpecs!.i1,{origin:'云南',storage:'冷藏'});
 for(const S of ['LOW','MODERATE','HIGH','SEVERE'])for(const L of ['RARE','POSSIBLE','LIKELY','ALMOST_CERTAIN']){
  const g=riskLevelGrade(S,L),sig=matrixSignificanceOrPending(S,L);
  if(g==='A'||g==='B')assert.equal(sig,'YES',`${S}/${L} 等级 ${g} 必须与矩阵 YES 一致`);
  else assert.equal(sig,'NO',`${S}/${L} 等级 ${g} 必须与矩阵 NO 一致`);
 }
 assert.equal(riskLevelGrade('PENDING','RARE'),'待评');
 assert.equal(riskLevelGrade('HIGH','PENDING'),'待评');
});
