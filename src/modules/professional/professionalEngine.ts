import {scopeHints,processHints,type Procedure} from '@/domain/screening/screenContext';
import {snapshotAt,intact,provenance} from '@/lib/m0bSources';
import { catalog, guideIntact, references, suggest, type Case } from '@/lib/hazardKnowledge';
import { classifyMaterial } from '@/lib/foodMaterials';
import { resolvePathway, pathwayVersion } from '@/lib/hazardPathways';
import { identification, preview, sources, type Context } from '@/lib/m0b';
import { evaluateControls, scopeKey, type ControlInput } from '@/lib/controlReview';
import { controlWarnings, modeFor, type ControlFields } from '@/domain/screening/planControls';
import { refer } from '@/lib/controlReferral';
import {stepClass,materialChecks,allergenReview,specialStep,hazardIdentity} from '@/modules/screening/qKnowledge';
import { suggestAllergenHazardsForStep, suggestHazardsForReceiving, suggestHazardsForStep, type AllergenIngredientLike, type HazardSuggestion } from '@/domain/hazard/hazardLibrary';
import { semanticStep, semanticStepQuestions, type StepOverrideMap } from '@/domain/hazard/stepSemantics';
import { allergenGroupsInText, candidateConceptKey, hazardConceptKey, materialGroupPresent } from '@/modules/screening/hazardConcept';

// Server only. Never promote wizard text or imported labels to verified evidence.
import {quality,walk,proofReview,validLinks} from '@/modules/screening/qualityContext';
import {findFoodCategory,findFoodSubcategory} from '@/domain/hazard/foodCategories';
import {receiptForRecipe} from '@/modules/screening/qKnowledge';
import {receiptHints,routeHints} from '@/modules/screening/routeScreen';
const version = 'R2.V4-FIX';
const knowledge = catalog();
type Product = {
  id:string; name?:string; qualityContext?:unknown; foodCategory:string|null; foodSubcategory:string|null;
  intendedUse?:string|null; intendedConsumer?:string|null; shelfLifeAndStorage?:string|null;
  ingredients:(AllergenIngredientLike & {id:string})[];
  processSteps:{id:string; name:string; hazards:(ControlFields & {id:string;description:string;type:string;originFacts?:unknown})[]}[];
};
export function identifyCandidate(description:string){
  const rule=knowledge.find(k=>`${k.hazard}（${k.pathway}）`===description);
  const name=rule?.hazard??description;
  return {key:hazardIdentity(name),name,pathway:rule?.pathway??''};
}
const paths = new Map<string,string[]>([
  ['收货（原料接收）',['input.raw']], ['包装',['foreign.pack','chemical.migration']],
  ['清洗/漂洗',['process.medium','chemical.cleaner']], ['切割/切片',['cross.tool','foreign.machine']],
  ['加热/热处理',['survival.general']], ['冷却',['growth.general','toxin.formation']],
  ['冷藏储存',['growth.general']], ['混合/调配',['chemical.excess','cross.tool']],
  ['过敏原转产/返工',['process.rework','allergen.contact']]
]);
function reviewHazard(h:Product['processSteps'][number]['hazards'][number]) {
  const mode=modeFor(h);
  const messages=controlWarnings(h);
  if(mode==='PRP') messages.push('请对照本工序的前提方案文件、执行记录和效果验证，说明能否控制该危害。');
  if(mode==='CCP'||mode==='OPRP') {
    if(!h.correctionAction?.trim()) messages.push('请核对偏离时的处置措施及受影响产品的处理。');
    if(!h.verificationProcedure?.trim()) messages.push('请核对验证方法、频率及记录。');
  }
  const referral=refer({hazard:h.description,assessment:[h.significance==='YES'?'是':h.significance==='NO'?'否':''],basis:h.justification??'',measure:h.controlMethod??'',classification:mode});
  if(referral.flag) messages.push(...referral.reasons);
  return {id:h.id,messages:[...new Set(messages)]};
}
function context(raw?:unknown,sops:Procedure[]=[]){
  const scope=scopeHints(raw);
  const cache=new Map<string,boolean>();
  function check(key:string,fn:()=>boolean){if(!cache.has(key))cache.set(key,fn());return cache.get(key);}
  const profiles=Object.entries(sources).map(([id,s])=>{
    const relevant=scope.ids.includes(id);
    const checks=identification.filter(r=>r.profile===id).map(r=>{
      const snapshot=relevant&&scope.s.asOf?snapshotAt(r.id,scope.s.asOf):undefined;
      const status=!relevant?'未选范围':!snapshot?'暂无对应日期快照':check(snapshot.file,()=>intact(snapshot))?'存档摘要一致':'原件缺失或摘要不符';
      const ref=provenance(r.id);
      return `${r.clause}：${r.need.join('、')}（${ref.locator}；${ref.authority}；${status}${snapshot?`，存档 ${snapshot.captured}，版本 ${snapshot.asOf??s.title}`:''}）`;
    });
    return {id,title:s.title,url:s.url,level:s.level,relevant,checks};
  });
  return {scope,profiles,sops,check};
}
export function screenPlan(products:Product[],raw?:unknown,sops:Procedure[]=[],overrides?:StepOverrideMap){
  const ctx=context(raw,sops);
  return products.map(p=>{
    const scope=quality(p.qualityContext).scope;
    const report=screenProduct(p,scope?context(scope,sops):ctx,overrides);
    const selected=scope??ctx.scope.s;
    const reason=`${scope?'产品单独设置':'企业默认范围'} · ${selected.market||'市场待核'} / ${selected.activity||'活动待核'} / ${selected.asOf||'日期待核'}。${report.applicability.reason}`;
    return {...report,applicability:{...report.applicability,reason}};
  });
}
export function screenProduct(product:Product,ctx=context(),overrides?:StepOverrideMap) {
  const recipeNames=product.ingredients.map(m=>m.name);
  const receipts=product.processSteps.map(step=>receiptForRecipe(step.name,recipeNames));
  const strictNames=product.processSteps.map((step,i)=>receipts[i]?'收货（原料接收）':stepClass(step.name));
  // A supplied override map is authoritative for non-strict steps present in it
  // (even when the override has no `sem`, meaning "questions only"). When no
  // override entry exists (model offline / sync callers), keep rule fallback.
  const semSteps=product.processSteps.map((step,i)=>strictNames[i]?undefined:(overrides?.has(step.id)?overrides.get(step.id)?.sem:semanticStep(step.name)));
  const names=product.processSteps.map((_,i)=>strictNames[i]||semSteps[i]?.name);
  const category=findFoodCategory(product.foodCategory)?.label??product.foodCategory;
  const sub=findFoodSubcategory(product.foodCategory,product.foodSubcategory)?.label??product.foodSubcategory;
  const profile=[category,sub,product.name].map(x=>x?.split(/[（(]/)[0].replace(/不含罐头|非罐头/g,'')).join(' ');
  const missing = [!product.intendedUse?.trim() && '预期用途',!product.intendedConsumer?.trim() && '消费人群',
    !product.shelfLifeAndStorage?.trim() && '保质期与储存条件',!product.ingredients.length && '配方原料'].filter(Boolean);
  const materials=product.ingredients.map(i=>({id:i.id,...classifyMaterial(i.name)}));
  const q=quality(product.qualityContext);
  const valid=validLinks(q,product);
  const steps=product.processSteps.map((step,i)=>{
    const name=names[i];
    const sem=semSteps[i];
    const receiving=name==='收货（原料接收）';
    const route=valid?q.routes.find(x=>x.step===step.id):undefined;
    const upstream=walk(q,step.id),downstream=walk(q,step.id,true);
    const connected=(ids:string[])=>product.processSteps.flatMap((x,j)=>ids.includes(x.id)?[names[j]]:[]);
    const graph=q.routes.some(x=>x.previous.length||x.rework.length);
    const sequence=graph?(valid?[...connected(upstream),name,...connected(downstream)]:[name]):names;
    const questions=processHints(sequence,graph?(valid?upstream.length:0):i,q.use||product.intendedUse,ctx.sops);
    const ovr=!strictNames[i]?overrides?.get(step.id):undefined;
    if(sem){
      questions.push(sem.matchNote??`工序「${step.name}」按通用操作语义「${sem.label}」匹配候选（非严格同义词匹配），请结合现场作业核实适用性。`);
      for(const q of sem.questions??[])questions.push(q);
      if(receiving&&/包材/.test(step.name))questions.push('本工序含包材验收部分：此处仅对原辅料提示原料接收候选，食品接触材料迁移与包材完整性请另行核实。');
    }
    if(ovr?.questions?.length)for(const q of ovr.questions)questions.push(q);
    if(!name&&!ovr?.suppressUnmatchedHint)for(const q of semanticStepQuestions(step.name))questions.push(q);
    if(!valid)questions.push('存在失效关联，请重新核对路线及证据；本次不继承绑定。');
    if(graph&&valid)questions.push('只参考已连接的正常路线；未连接分支和返工另核。');
    if(route?.rework.length)questions.push('返工来源：'+product.processSteps.filter(x=>route.rework.includes(x.id)).map(x=>x.name).join('、')+'，核实批次与过敏原相容性。');
    const local=route?.inputs.length?materials.filter(m=>route.inputs.includes(m.id)):materials;
    if(route?.inputs.length)questions.push('本步物料：'+local.map(m=>m.original).join('、')+'；核对投料位置和后续控制。');
    if(receiving&&!receipts[i]&&!route?.inputs.length&&names.filter(n=>n===name).length>1)questions.push('多个验收点，请先关联各自原料；不分配配方专项候选。');
    const candidates=new Map<string,HazardSuggestion & {key:string;basis:string[];materialIds:string[];existing:boolean;assessment?:import('@/modules/screening/significanceEngine').SuggestedAssessment}>();
    function add(item:HazardSuggestion,basis:string,materialId?:string) {
      const key=candidateConceptKey(item.type,item.description);
      const previous=candidates.get(key);
      if(previous) {
        if(!previous.basis.includes(basis)) previous.basis.push(basis);
        if(materialId&&!previous.materialIds.includes(materialId)) previous.materialIds.push(materialId);
        return;
      }
      candidates.set(key,{...item,key,materialIds:materialId?[materialId]:[],basis:[basis],existing:step.hazards.some(h=>h.type===item.type && hazardConceptKey(h.type,h.description,h.originFacts)===key)});
    }
    const named=receipts[i];
    const assigned=named?local.filter(m=>m.original.normalize('NFKC').trim()===named || (named==='鸡肉'&&!recipeNames.includes('鸡肉')&&/^鸡(胸|腿)肉$/.test(m.original.trim()))):receiving&&!route?.inputs.length&&names.filter(n=>n===name).length>1?[]:local;
    if(named)questions.push(assigned.length?`按工序名称仅提示${named}，请确认实际接收物料。`:`${named}与本步物料未精确对应，请核对配方与路线，不套用其他原料建议。`);
    const suspected=(receiving?assigned:materials).filter(m=>allergenReview(m.status==='REVIEW'?m.candidates[0].id:'',m.original));
    if(name&&['收货（原料接收）','称量','混合/调配','包装','贴标','过敏原转产/返工'].includes(name)){
      const missingMarks=suspected.filter(m=>!product.ingredients.find(x=>x.id===m.id)?.isAllergen).map(m=>m.original);
      if(missingMarks.length)questions.push(`${[...new Set(missingMarks)].join('、')}：未标记过敏原，请核对成分、加工状态、市场清单与例外；交叉接触和标签漏标分别核查。`);
    }
    if(!name&&!ovr?.suppressUnmatchedHint) questions.push('工序名称未明确匹配，请结合实际作业逐项识别，不能据此排除危害。');
    if(route?.facts){
      const facts:Record<string,boolean>={...route.facts,原料接收:receiving};
      for(const k of knowledge){
        if(!Object.entries(k.when).every(([key,value])=>facts[key]===value))continue;
        const basis=k.refs.map(id=>{const ref=references[id];return `${ref.title} ${ref.locator}，${ctx.check(ref.file,()=>guideIntact(ref))?'存档摘要一致':'原件缺失或摘要不符'}，${ref.origin}`;}).join('；');
        add({type:({化学:'CHEMICAL',生物:'BIOLOGICAL',物理:'PHYSICAL'} as const)[k.category],description:`${k.hazard}（${k.pathway}）`},`${k.id} · 企业填报条件，需按实际路线核实：${Object.entries(k.when).map(([x,v])=>x+'='+(v?'是':'否')).join('、')}。${k.reason} ${basis}`);
      }
    }
    if(receiving) for(const m of assigned) {
      if(m.original.trim()==='鸡蛋')add({type:'CHEMICAL',description:'兽药残留'},'鸡蛋：先核实蛋品形态与供方资料，内部筛查线索，限量和适用性待核',m.id);
      const hinted=receiptHints(m,add);
      if(m.status!=='REVIEW') {if(hinted)continue;questions.push(`请核对「${m.original}」的具体物料和状态，暂不按名称推断。`); continue;}
      const extra=materialChecks.get(m.candidates[0].id)??[];
      for(const description of extra)add({type:'CHEMICAL',description},`${m.original}：内部物料索引 ${m.candidates[0].id}，核对来源、规格和适用限量，非合规结论`,m.id);
      if(m.candidates[0].id==='grain.corn')questions.push('玉米：核实是否干玉米，再核对黄曲霉毒素和伏马毒素，不按名称推定加工状态。');
      const material=m.candidates[0];
      const treeNut=['nut.walnut','nut.almond','nut.cashew'].includes(material.id);
      const key=`原料:${treeNut?'树坚果':material.name}`;
      if(['dairy.milk','dairy.raw','egg.shell','egg.liquid','grain.wheat','nut.peanut','nut.sesame','aquatic.shrimp'].includes(material.id)||treeNut){
        const marked=product.ingredients.find(x=>x.id===m.id)?.isAllergen;
        if(marked||!suspected.includes(m))questions.push(`${m.original}：${marked?'已标记过敏原':'未标记过敏原，请核对原料规格、复配成分和市场适用清单'}；声明与交叉接触分别评估。`);
      }
      if(m.storageHint) questions.push(`${m.original}：核实${m.storageHint}运输与接收条件，名称不能替代到货记录。`);
      // Only two-condition receiving rules qualify for name-based prompts.
      const matches=knowledge.filter(k=>k.when.原料接收===true && k.when[key]===true && Object.keys(k.when).length===2);
      if(!hinted&&!matches.length&&!extra.length) questions.push(`「${m.original}」未匹配专项条目，请结合规格与供应商资料另行分析。`);
      for(const k of matches) {
        const refs=k.refs.map(r=>{
          const ref=references[r];
          const ok=ctx.check(ref.file,()=>guideIntact(ref));
          return `${ref.title} ${ref.locator}（${ok?'存档摘要一致':'原件缺失或摘要不符'}，${ref.origin}）`;
        }).join('；');
        add({type:({化学:'CHEMICAL',生物:'BIOLOGICAL',物理:'PHYSICAL'} as const)[k.category],description:`${k.hazard}（${k.pathway}）`},
          `${k.id} · ${m.original}（${m.version}）仅名称匹配，请核实是否在本步接收。${k.reason} 参考索引（官网原件未核）：${refs}`,m.id);
      }
    }
    if(name) {
      const before=graph?(valid?connected(upstream):[]):names.slice(0,i);
      const {can,heated,exposed,ready}=routeHints({name:sem?.routeName??name,product:profile,use:(q.use||product.intendedUse||'').trim(),before,route,questions,add});
      const generic=suggestHazardsForReceiving();
      const base=receiving?suggestHazardsForReceiving(product.foodCategory,product.foodSubcategory):sem?.useBase===false?[]:specialStep(name)??suggestHazardsForStep(name);
      const recipe=local.map(m=>m.original).join('、');
      const assignedRefs=assigned.map(m=>{
        const ing=product.ingredients.find(x=>x.id===m.id);
        return {...m,isAllergen:ing?.isAllergen,allergenType:ing?.allergenType};
      });
      const dryCheck=name==='冷却' && (/饼干|低水分/.test([product.name,product.foodSubcategory].join(' ')) || route?.facts?.人食用低水分食品===true);
      if(dryCheck) {
        add({type:'BIOLOGICAL',description:'冷却暴露期间的环境再污染'},'核实暴露、接触面、冷凝和后续控制；产品名称不能证明水分活度。');
        questions.push('核实实际水分活度、夹心、冷却时间和温度；具备生长条件时另评估增殖及产毒。');
      }
      for(const item of base){
        if(name==='筛分'&&item.description==='原料带入的硬质异物残留')continue;
        // Subcategory receiving templates describe a typical finished-product
        // family. Gate carrier-specific and allergen-specific assumptions on the
        // actual recipe so pure botanical/other recipes do not inherit unrelated
        // allergens (e.g. milk/soy/nut) or grain/dairy mycotoxin candidates.
        if(receiving&&base!==generic){
          if(item.requiresAnyMaterial?.length&&!item.requiresAnyMaterial.some(g=>materialGroupPresent(g,assignedRefs))){
            questions.push(`子类模板提示「${item.description}」，但本步接收原料未识别到对应原料类别（${item.requiresAnyMaterial.join('/')}）；如未使用此类原料可忽略，如有复配辅料请补充核实。`);
            continue;
          }
          if(/过敏原交叉接触|未申报过敏原/.test(item.description)){
            const groups=allergenGroupsInText(item.description);
            const hasMentioned=groups.length>0&&groups.some(g=>materialGroupPresent(g,assignedRefs));
            const hasAnyAllergen=assignedRefs.some(m=>m.isAllergen||suspected.some(s=>s.id===m.id));
            if(groups.length?!hasMentioned:!hasAnyAllergen){
              questions.push(groups.length
                ?`子类模板提示「${item.description}」，但本步原料中未识别到相应致敏原料；请核实复配辅料标签及供应商交叉接触声明。`
                :'子类模板提示未申报过敏原交叉接触，当前配方未标记致敏原料；请核实复配成分与交叉接触。');
              continue;
            }
          }
        }
        if(receiving&&base===generic&&assigned.length){
          if(/过敏原/.test(item.description)&&!suspected.length&&!product.ingredients.some(x=>x.isAllergen&&assigned.some(m=>m.id===x.id))){
            questions.push('另核供应商配料声明和交叉接触，未标记不等于无过敏原。');continue;
          }
          if(/农药残留或兽药残留/.test(item.description)&&assigned.every(m=>/^(茶鲜叶|鲜茶叶|茶叶|绿茶|红茶)$/.test(m.original.trim())))continue;
        }
        if(name==='冷却'&&(dryCheck||(can&&before.includes('杀菌'))||(heated&&/肉|鸡|鸭|熟食|水产/.test(profile)))&&/生长|增殖/.test(item.description))continue;
        if(['贴标','包装','混合/调配'].includes(name)&&/过敏原|致敏成分/.test(item.description)){
          if(!product.ingredients.length){
            add(item,'通用工序模板：配方尚未提供，请先核实成分与共线情况。');continue;
          }
          if(!suspected.length&&!product.ingredients.some(m=>m.isAllergen)){
            questions.push('核实复配成分和共线过敏原，当前未据配方直接推定标签或错料风险。');continue;
          }
          if(name!=='混合/调配'){
            add({...item,description:'标签错用或漏标导致未声明过敏原'},'配方标记或原料线索，核实适用市场与实物标签。');continue;
          }
        }
        if(['包装','灌装'].includes(name)&&/加工后污染/.test(item.description)){
          if(exposed&&(ready||heated))add({...item,description:`${name}时接触面或环境引入再污染`},`${ready?'即食用途':'前序处理线索'}，请确认产品暴露与后续控制。`);
          else if(exposed)add(item,`通用工序模板：${name}`);
          else questions.push('已标记无环境暴露，请核实封闭系统完整性和接触面卫生。');
          continue;
        }
        if(recipe && (name==='称量'||name==='混合/调配')){
          const fort=/强化剂/.test(item.description);
          if((fort&&!/强化|维生素|营养素|矿物质/.test(recipe))||(!fort&&/添加剂/.test(item.description)&&!/添加剂|防腐|膨松|甜味|色素|香精|泡打粉|碳酸氢|山梨酸|苯甲酸|亚硝酸|乳化/.test(recipe))){
            questions.push(`配方未明确${fort?'营养强化剂':'添加剂'}，请核实复配成分及实际用途；如涉及，复核使用范围、投料量与称量记录。`);
            continue;
          }
        }
        add(item,receiving && base!==generic ? `产品子类模板：${product.foodSubcategory}，请核对具体原料` : sem?.basisTag ? `${sem.basisTag} · 机理「${sem.label}」· 原工序名「${step.name}」· 通用模板线索，请结合物料与现场核实` : sem ? `通用操作语义（${sem.label}）· 原工序名「${step.name}」· 通用模板线索，请结合物料与现场核实` : `通用工序模板：${name}`);
      }
      if(sem?.extra)for(const item of sem.extra){
        add(item,sem.basisTag ? `${sem.basisTag}提示 · 机理「${sem.label}」· 原工序名「${step.name}」：请核实物料状态、接触方式与工艺参数；候选不代表显著危害或控制有效性结论` : `通用操作语义（${sem.label}）提示 · 原工序名「${step.name}」：请核实物料状态、接触方式与工艺参数；候选不代表显著危害或控制有效性结论`);
      }
      if(name==='称量'&&suspected.length)add({type:'CHEMICAL',description:'称量错料或共用器具造成未声明过敏原带入'},'配方含疑似致敏成分，请核对称量器具、清场和配方版本。');
      const allergens=suggestAllergenHazardsForStep(name,receiving?product.ingredients.filter(x=>assigned.some(m=>m.id===x.id)):product.ingredients);
      for(const item of allergens) add(item,'配方过敏原标记，需另核交叉接触路径');
      const ids=new Set(paths.get(name)??[]);
      if(allergens.length) ids.add('allergen.contact');
      if(['包装','贴标'].includes(name) && product.ingredients.some(i=>i.isAllergen)) ids.add('allergen.omission');
      for(const id of ids) {
        const term=resolvePathway(id).term;
        if(term) questions.push(`${term.name}：${term.check}`);
      }
    }
    if(!candidates.size)questions.unshift('未生成候选，不代表无危害。请核对本步作业、投入和接触方式，并记录企业判断。');
    const conceptCounts=new Map<string,number>();
    for(const h of step.hazards){const ck=hazardConceptKey(h.type,h.description,h.originFacts);conceptCounts.set(ck,(conceptCounts.get(ck)??0)+1);}
    return {stepId:step.id,questions:[...new Set(questions)],candidates:[...candidates.values()],reviews:step.hazards.map(h=>{
      const review=reviewHazard(h);
      if((conceptCounts.get(hazardConceptKey(h.type,h.description,h.originFacts))??0)>1)review.messages.unshift('本步已有多条同一机理/致病因子的危害记录（可能由历史模板文案变化造成），建议核实后保留一条，避免重复评估。');
      const proof=q.evidence.find(x=>x.hazard===h.id);
      if(proof)review.messages.push(...proofReview(h,proof,identifyCandidate(h.description).key));
      else if(h.controlMethod?.trim())review.messages.push('本条尚未关联控制证据，核对实际作用途径和实施效果。');
      return review;
    })};
  });
  return {productId:product.id,version,pathwayVersion,previewOnly:true,missing,steps,
    applicability:{state:'UNKNOWN',reason:ctx.scope.reason},profiles:ctx.profiles} as const;
}
export type Screening=ReturnType<typeof screenProduct>;

// Internal evidence path: no client-supplied verified flags on the plan GET route.
export function reviewEvidence(context:Context, point:Case, controls?:Omit<ControlInput,'context'>, resolve?:Parameters<typeof evaluateControls>[1]) {
  const rule=identification.find(r=>r.id===point.rule && r.profile===context.profile);
  if(!rule || context.scope!==point.scope) throw Error('依据或评价范围不一致');
  const regulation=preview(rule.id,context);
  if(controls && (scopeKey(controls.scope)!==point.scope ||
    [...controls.expected,...controls.findings,...controls.bundles].some(p=>p.scope!==point.scope || p.route!==point.route || p.step!==point.step || p.input!==point.input || p.rule!==point.rule))) throw Error('控制评价范围不一致');
  return {version,previewOnly:true,regulation,knowledge:suggest(point),
    controls:controls && !['UNKNOWN','NOT_APPLICABLE'].includes(regulation.state)?evaluateControls({...controls,context},resolve):null};
}
