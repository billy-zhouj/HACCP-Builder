// Repository root: node -r tsx/cjs benchmark/r2v/v4-run.cjs
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
const {qualitySchema,validLinks}=require('../../src/modules/screening/qualityContext.ts');
const {buildPlanDocx}=require('../../src/modules/export/legacyDocx.ts');
const {parseEnterpriseFile}=require('../../src/lib/enterpriseParse.ts');
const {controlWarnings,controlSchema}=require('../../src/domain/screening/planControls.ts');
const {assessmentSchema}=require('../../src/domain/screening/planAssessment.ts');
const dir=path.join(__dirname,process.argv.includes('--fix')?'v4-fix-output':'v4-output');fs.mkdirSync(dir,{recursive:true});
const screen=p=>screenPlan([p])[0].steps;
const labels=s=>s.candidates.map(c=>c.description);
const scope={market:'中国境内',activity:'生产加工',asOf:'2026-12-22'};
const results=[];
(async()=>{
for(const [id,name,category,recipe,use,storage,pack,variant,txt] of require('./v4-cases.cjs')){
 const rows=txt.split('\n').map(x=>x.split('|'));assert.ok(rows.every(x=>x.length===8));
 const ingredients=recipe.split(' ').map((a,i)=>({id:id+'m'+i,order:i+1,name:a.replace('*',''),isAllergen:a.endsWith('*')}));
 const steps=rows.map(([name],i)=>({name,id:id+'s'+i,order:i+1,hazards:[]}));
 const routes=steps.map((s,i)=>({step:s.id,inputs:i===0?[ingredients[0].id]:[],previous:i?[steps[i-1].id]:[],rework:[],line:id+'线',equipment:rows[i][1]}));
 const p={id,name,foodCategory:category,foodSubcategory:null,ingredients,processSteps:steps,productDescription:'模拟企业'+id+'，仅供内部软件验证，禁止用于生产放行。每步只抽核一个主题；措施为企业拟议，非软件结论。其他辅料验收、分支、判据与现场确认待补。',intendedUse:use==='非即食'?'非即食，须充分加热后食用':'即食',intendedConsumer:'普通消费者，相关过敏人群除外',shelfLifeAndStorage:storage+'，保质期待验证',packagingType:pack,qualityContext:qualitySchema.parse({scope,use,routes,evidence:[]})};
 assert.ok(validLinks(p.qualityContext,p));const blank=structuredClone(p),first=screen(p);assert.deepEqual(p,blank);
 const alt=structuredClone(p);
 if('ACF'.includes(id)){
  const [before,after]=({A:['花生仁','南瓜籽'],C:['鲭鱼','鳕鱼'],F:['苹果浓缩汁','梨浓缩汁']})[id];
  alt.ingredients[0].name=after;alt.processSteps[0].name=after+'验收';alt.name=alt.name.replace(before.replace(/仁|浓缩汁/,''),after.replace('浓缩汁',''));if(id==='A')alt.ingredients[0].isAllergen=false;
 }else alt.intendedUse=alt.qualityContext.use=use==='即食'?'非即食':'即食';
 const second=screen(alt);
 const check=rows.map(([step,equipment,type,topic,pattern,measure,method,frequency],i)=>{
 const c=labels(first[i]);const base={id:id+'h'+i,type:({B:'BIOLOGICAL',C:'CHEMICAL',P:'PHYSICAL'})[type],description:topic,ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null};
 const controls=controlSchema.parse({managementMode:'PENDING',controlMethod:measure,monitoringTasks:[{target:equipment+' · '+topic,method,frequency,owner:i===0?'来料检验员':'本工序操作员',record:id+'-'+(i+1)+' '+step+'核查表'}]});
 const h={...base,...controls,...assessmentSchema.parse({severity:'PENDING',likelihood:'PENDING',significance:'INSUFFICIENT'}),justification:`${equipment}：需结合${topic}的发生历史、后续控制及措施有效性资料评估。`,correctionAction:`暂停${step}相关放行，追溯并隔离受影响批次，查因纠正后由品控评估处置并记录。`,verificationProcedure:`品控主管每批放行前复核${step}核查表和异常处置记录，留存复核结论。`};
 steps[i].hazards.push(h);
 const probe=i%2?'OPRP':'CCP';const warnings=controlWarnings({...h,managementMode:probe,significance:'YES',monitoringTasks:[]});
 return {step,topic,pattern,candidates:c,match:c.filter(x=>new RegExp(pattern).test(x)),questions:first[i].questions,variantCandidates:labels(second[i]),variantQuestions:second[i].questions,probe,warnings,detected:warnings.includes(probe==='CCP'?'关键限值待补充':'行动准则待补充')&&warnings.includes('监控要素待补充')};
 });
 const final=screen(p);const plan={name:`模拟${id}企业 · ${name} · 仅内部验证，非生产版`,products:[p],vendors:[],sops:[],haccpTeamMembers:[],recallContacts:[],mockRecallRecords:[]};
 const doc=await buildPlanDocx(plan),file=id+'-'+name+'-模拟草案.docx';fs.writeFileSync(path.join(dir,file),doc);
 const parsed=await parseEnterpriseFile(file,new Uint8Array(doc));const text=parsed.anchors.map(a=>a.raw).join('\n');
 const missing=[name,pack,p.intendedUse,...ingredients.map(m=>m.name),...steps.flatMap(s=>{const h=s.hazards[0];return [s.name,h.description,h.controlMethod,...Object.values(h.monitoringTasks[0]),h.correctionAction,h.verificationProcedure]})].filter(t=>!text.includes(t));
 results.push({id,name,variant,blank,plan,check,finalReviews:final.map(s=>s.reviews),file,readback:{missing,issues:parsed.issues,anchors:parsed.anchors.length}});
 console.log(id,'missing',missing.length,missing.slice(0,2),'issues',parsed.issues.length);for(const r of check)console.log(r.step,r.match.length?'+':'-',r.candidates.join(';').slice(0,140));
}
fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(results,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
