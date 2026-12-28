import type {ReanalysisInput,EventProduct} from '@/modules/reanalysis/reanalysis';
import {hazardIdentity,stepClass,receiptForRecipe,allergenReview} from '@/modules/screening/qKnowledge';
import {qualitySchema,walk,validLinks} from '@/modules/screening/qualityContext';
import {receiptHints} from '@/modules/screening/routeScreen';
import {classifyMaterial} from '@/lib/foodMaterials';

// Narrow equivalence for screening only. Never merge identities in the saved plan.
const excluded=/不存在|未检出|未发现|已排除|不涉及|无此|不含|不适用|未发生|排除|未出现/;
function core(text:string){
 const t=text.normalize('NFKC').trim();
 return /^(?:(?:原料|茶叶|切片后|熟制后|分装后|包装后|加工后|环境|来料|原果|鱼肉|禽肉|鲜叶|果汁|原料带入))*?(黄曲霉毒素|展青霉素|组胺|李斯特菌|沙门氏菌|农药残留|兽药残留)(?:再污染|污染|风险|积累|超标|残留|形成)?$/.exec(t)?.[1];
}
export function sameHazard(a:string,b:string){
 if(excluded.test(a)||excluded.test(b))return false;
 const key=core(a);return hazardIdentity(a)===hazardIdentity(b)||!!key&&key===core(b);
}
function operation(raw:string){
 const n=raw.trim().replace(/(?:设备|装置|机)$/,'');
 if(/^(二重卷封|卷封|封罐)$/.test(n))return '卷封';
 if(/^(旋盖|封盖|压盖)$/.test(n))return '旋盖';
 return stepClass(n)??n;
}
const failures:Record<string,string>={
 '冷却':'核对冷却起止时间、温度记录和仪器状态，界定超时批次，复核处置与恢复依据。',
 '卷封':'复查卷封检验、设备调整及密封完整性证据，追溯上次合格检查以来的批次。',
 '旋盖':'排查盖材匹配、封口检查与泄漏范围，复核受影响批次及恢复放行依据。',
 '冷冻运输':'交叉核对车辆温度日志、交接时间和收货状态，评估缺证时段及批次。',
 '冷藏运输':'核对运输温度、交接记录及偏离时段，追溯受影响批次。',
 '筛分':'核对筛网完整性，追溯缺失碎片、上次完好检查与受影响批次，复核修复后检查。',
 '金属检测':'区分报警、实际剔除和记录缺口，复核运行测试及受影响批次。'
};
const processChanges:[RegExp,string[],string[],string][]=[
 [/罐型|罐径|罐容|大罐|小罐/,['装罐'],['卷封','杀菌'],'核实装量、卷封适配与原热穿透及杀菌确认资料能否覆盖新罐型。'],
 [/切片|切丁|分切/,['切割/切片'],['包装'],'核对加工后暴露、设备清洁验证、熟区卫生和后续包装防护。'],
 [/包制|成型|成形/,['成型'],['速冻'],'复核新线卫生、转运滞留时间及下游速冻能力。'],
 [/研磨|磨粉|磨机|粉碎/,['研磨'],['金属检测'],'复核设备磨损异物、维护记录和下游金属检出能力。'],
 [/灌装/,['灌装'],['旋盖','密封'],'核对灌装卫生、容器与盖材匹配及密封验证。'],
 [/配料|称量|共用秤/,['称量','混合/调配'],['贴标'],'核对共线物料、过敏原交叉接触、换产清洁验证及标签版本。']
];
function hints(m:string){const list:string[]=[];receiptHints({original:m,id:''},(x,why)=>list.push(x.description+'（'+why+'）'));return list;}
function allergen(m:string){const a=classifyMaterial(m);return allergenReview(a.status==='REVIEW'?a.candidates[0]?.id??'':'',m);}
// These are review topics, not identity equivalence or a finding of failure.
const topics:Record<string,RegExp>={
 '金属检测':/金属(?:异物|碎|丝|屑|片)|铁屑/,'研磨':/磨损|金属(?:碎|屑|异物)/,
 '冷却':/冷却|回温|增殖/,'冷冻运输':/解冻|回温|冷链|温控/,'冷藏运输':/温控|冷链|回温/,
 '卷封':/卷封|密封|泄漏/,'旋盖':/封口|密封|泄漏/,'密封':/密封|泄漏/,
 '筛分':/砂石|硬质异物|筛网|筛丝/,'装罐':/热穿透|装量/,'杀菌':/热穿透|商业无菌|杀菌不足/,
 '切割/切片':/李斯特菌|再污染|交叉污染/,'包装':/再污染|李斯特菌/,'灌装':/再污染|灌装污染/,
 '成型':/交叉污染|滞留/,'速冻':/冻结延迟|速冻不足|增殖/,
 '称量':/过敏原|致敏物/,'混合/调配':/过敏原|致敏物/,'贴标':/过敏原|致敏物/
};
function materialTopics(name:string){
 const terms:string[]=[];
 receiptHints({original:name,id:''},x=>terms.push(...(x.description.match(/沙门氏菌|组胺|展青霉素|农药残留|生肉/g)??[])));
 if(/^(?:花生仁?|玉米粒?)$/.test(name))terms.push('黄曲霉毒素');
 return terms;
}
export function eventImpact(p:EventProduct,e:ReanalysisInput){
 const parsed=qualitySchema.safeParse(p.qualityContext??{routes:[],evidence:[]});
 const ingredients=p.ingredients??[],steps=p.processSteps,q=parsed.success?parsed.data:{routes:[],evidence:[]},d=e.details;
 const valid=parsed.success&&validLinks(q,{ingredients,processSteps:steps});
 const graph=valid&&q.routes.some(r=>r.previous.length||r.rework.length);
 type Step=typeof steps[number];type Impact={productId:string;stepId:string;step:string;direct:boolean;reason:string;revision:string;hazards:{id:string;description:string}[]};
 const output=new Map<string,Impact>(),notes=new Set<string>();
 function add(s:Step,reason:string,revision:string,direct=true,rows:Step['hazards']=[]){
  const old=output.get(s.id);
  const item=old??{productId:p.id,stepId:s.id,step:s.name,direct,reason,revision,hazards:[] as Impact['hazards']};
  item.direct ||= direct;
  if(!item.reason.includes(reason))item.reason+='；'+reason;
  if(!item.revision.includes(revision))item.revision+=' '+revision;
  for(const h of rows)if(!item.hazards.some(x=>x.id===h.id))item.hazards.push({id:h.id,description:h.description});
  output.set(s.id,item);
 }
 function related(s:Step,context:'process'|'material'|'metal'|'environment'='process'){
  const op=operation(s.name),pattern=context==='metal'?/金属(?:异物|碎|丝|屑|片)/:topics[op];
  if(!pattern)return [];
  return s.hazards.filter(h=>{
   const text=h.description;
   if(excluded.test(text)||!pattern.test(text))return false;
   if(context==='material'&&!/过敏原|致敏物/.test(text))return false;
   if(/过敏原|致敏物/.test(text)){
    const substances=text.match(/花生|核桃|乳|蛋|大豆|小麦|虾|甲壳类|芝麻/g);
    if(substances&&!substances.some(t=>(d.before+' '+d.after).includes(t)))return false;
   }
   return true;
  });
 }
 function follow(s:Step,targets:string[],revision:string,context:Parameters<typeof related>[1]='process'){
  if(!targets.length)return;
  if(!graph){notes.add('缺少可靠路线，未推断下游；人工核对：'+targets.join('、'));return;}
  const next=new Set(walk(q,s.id,true));
  for(const t of steps)if(next.has(t.id)&&targets.includes(operation(t.name)))add(t,`由${s.name}沿已关联路线传递`,revision,false,related(t,context));
 }
 const receipt=(s:Step)=>receiptForRecipe(s.name,ingredients.map(m=>m.name));
 if(e.kinds.includes('change')&&d.before&&d.after&&d.before!==d.after){
  const before=d.before,after=d.after;
  if(e.area==='供应商或原料'||e.area==='配方或返工'){
   const matches=ingredients.filter(m=>m.name.trim()&&before.includes(m.name)).sort((a,b)=>b.name.length-a.name.length);
   const m=matches[0];
   if(!valid)notes.add('路线数据异常，先核实原料绑定。');
   else if(!m||matches.slice(1).some(x=>x.name===m.name||!m.name.includes(x.name)))notes.add('原配方未能唯一对应，请补充变更物料、接收工序及供方。');
   else {
    const source=after.includes(m.name)&&/供方|供应商|产区|产地|来源/.test(before+after);
    const next=source?m.name:after;
    const prior=hints(m.name),now=hints(next);
    if(prior.length||now.length)notes.add(`原条件：${prior.join('、')||'资料待核'}；新条件：${now.join('、')||'未匹配专项，不代表风险消失'}。复查适用性，不能直接删除原危害。`);
    const revision=source?'复核新供方资质、产地用药与残留资料（如适用）、同规格证明和批次验收。':'对照新旧原料身份、来源与验收规格，更新配方并复查原控制依据。';
    const labels=!source&&(m.isAllergen||allergen(m.name)||allergen(next));
    for(const s of steps){
     const named=receipt(s),bound=valid?q.routes.find(r=>r.step===s.id)?.inputs:undefined;
     const belongs=named===m.name||named==='鸡肉'&&/^鸡(胸|腿)肉$/.test(m.name);
     if(!named&&operation(s.name)!=='收货（原料接收）')continue;
     if(named&&!belongs||bound?.length&&!bound.includes(m.id))continue;
     if(!belongs&&!bound?.includes(m.id)&&ingredients.length!==1)continue;
     const terms=materialTopics(m.name);
     const rows=s.hazards.filter(h=>!excluded.test(h.description)&&terms.some(t=>h.description.includes(t)));
     add(s,'配方物料：'+m.name,revision,true,rows);
     if(!source)follow(s,['称量','斩拌','混合/调配',...(labels?['贴标']:[])],labels?'复核投料、交叉接触、过敏原声明与标签换版。':'复核投料与配方版本，确认新原料规格适用。','material');
    }
   }
  }else if(['工艺或设备','布局或共线','包装或储运'].includes(e.area??'')){
   for(const [pattern,direct,down,why] of processChanges)if(pattern.test(after)){
    const roots=steps.filter(s=>direct.includes(operation(s.name)));
    if(!roots.length)notes.add('新增作业未能对应原工序，请补流程图、设备及衔接位置。');
    for(const s of roots){add(s,'变更涉及'+operation(s.name),why,true,related(s));follow(s,down,why);}
   }
  }
 }
 if(e.kinds.includes('information')){
  const term=e.term?.trim()||(!excluded.test(d.information??'')?(d.information??'').match(/黄曲霉毒素|展青霉素|李斯特菌|组胺|沙门氏菌|农药残留/)?.[0]:undefined);
  if(term)for(const s of steps){
   const rows=s.hazards.filter(h=>sameHazard(term,h.description));if(!rows.length)continue;
   const revise=/组胺/.test(term)?'核对鱼种、捕后储运时温及批次验收证据。':/展青霉素/.test(term)?'核实果源、原果质量和受影响批次的验收依据。':/李斯特菌/.test(term)?'核对环境接触、暴露产品及批次，复查卫生验证和包装防护。':'核对信息来源、产地、批次范围及原评价和验收依据。';
   add(s,'危害身份候选：'+term,revise,true,rows);
   if(/李斯特菌/.test(term)&&/环境|暴露/.test(d.information??''))follow(s,['包装'],revise);
  }
 }
 if(e.kinds.includes('failure')){
  const control=operation(d.control??''),failure=d.failure??'';
  if(!failure||/^(?:未发生|排除|未发现|未出现)|^(设备|运行)?正常$/.test(failure))notes.add('未明确失效事实，核实原始记录，不据此认定异常。');
  else if(control)for(const s of steps)if(operation(s.name)===control)add(s,'失效描述指向'+control,failures[control]??'核对控制依据、实际执行与偏离期间产品，补充恢复验证。',true,related(s));
 }
 if(e.kinds.includes('incident')&&/金属丝|金属碎|金属异物/.test(d.incident??'')&&!excluded.test(d.incident??'')){
  for(const s of steps){const rows=s.hazards.filter(h=>/金属/.test(h.description)&&!excluded.test(h.description));
   if(rows.length||operation(s.name)==='金属检测'){
    add(s,'异物来源或检出线索','核对异物材质、设备磨损和同批次流向，不能据此认定来源。',true,rows);
    follow(s,['成型'],'核对后续成型设备接触部件与同批次异物调查记录。','metal');
   }
  }
 }
 const impacts=[...output.values()].sort((a,b)=>Number(b.direct)-Number(a.direct));
 return {impacts,notes:[...notes]};
}
