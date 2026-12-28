import {z} from 'zod';
import {modeFor,criterionFor,controlWarnings,tasksFor,legacyMonitoring,type ControlFields} from '@/domain/screening/planControls';
import {hazardIdentity as hazardKey,materialDelta,stepClass} from '@/modules/screening/qKnowledge';
import {quality} from '@/modules/screening/qualityContext';
import {eventImpact,sameHazard} from '@/modules/reanalysis/eventImpact';
export type EventProduct=Product;
import {assessmentLabel} from '@/domain/screening/planAssessment';

export const changeAreas={
  '供应商或原料':'对照新旧规格、来源、过敏原及供方证明，复核接收标准。',
  '配方或返工':'核对投料顺序、返工路线、配方版本和标签声明。',
  '工艺或设备':'重新确认流程图、控制原理、设备能力与监控位置。',
  '布局或共线':'核对人流物流、分区、清洁验证与换产条件。',
  '包装或储运':'复核接触材料、包装完整性、贮运条件及保质期依据。',
  '用途或人群':'更新预期用途及消费人群，复核原先依赖的食用前处理。'
};
export const causes={
  '尚未确定':'保留备选原因，核对异常批次与正常批次的记录差异。',
  '危害遗漏':'检查是否遗漏来源、途径或特定产品，更新危害清单。',
  '设计不足':'重新核对控制设计依据和确认资料，不能只靠增加检查频次。',
  '执行偏差':'核对作业记录、人员能力与偏差处置，区分个案和系统性问题。',
  '监控失灵':'核对仪器校准、监控覆盖和记录可信度，追溯无法证明受控的期间。'
};
const labels=<T extends Record<string,string>>(obj:T)=>z.enum(Object.keys(obj) as [keyof T & string,...(keyof T & string)[]]);

export const triggers={
  change:'企业活动重大变更', information:'新的危害信息', incident:'非预期食品安全问题', failure:'控制措施或计划失效'
};
export const fields={
  before:'变更前的做法',after:'拟实施或已实施的变化',
  information:'新发现的危害、风险变化及适用条件',source:'信息来源、发布日期或参考文件',
  incident:'问题表现、发现经过与调查情况',lots:'受影响批次、时间范围及流向',
  control:'涉及的控制措施及预期效果',failure:'失效表现、监控偏差或验证证据',
  response:'已采取的措施和验证结果',decision:'企业再分析意见、拟修订内容或暂不修订的理由'
};
export const inputs={change:['before','after'],information:['information','source'],incident:['incident'],failure:['control','failure']} as const;
const kinds=z.enum(['change','information','incident','failure']);
const text=z.string().trim().max(2000);
export const eventSchema=z.object({
  kinds:z.array(kinds).min(1).max(4).refine(a=>new Set(a).size===a.length),
  area:labels(changeAreas).optional(),cause:labels(causes).optional(),term:z.string().trim().max(120).optional(),
  stage:z.enum(['拟变更','已实施']).optional(),
  date:z.union([z.literal(''),z.string().date()]),summary:text.min(1),
  productId:z.string().max(128),stepId:z.string().max(128),hazardId:z.string().max(128),
  details:z.object({before:text,after:text,information:text,source:text,incident:text,lots:text,control:text,failure:text,response:text,decision:text}).partial().strict()
}).strict().refine(e=>(!e.stepId||!!e.productId)&&(!e.hazardId||!!e.stepId)
  && (!(e.area||e.stage)||e.kinds.includes('change')) && (!e.term||e.kinds.includes('information'))
  && (!e.cause||e.kinds.includes('incident')||e.kinds.includes('failure'))
  && Object.keys(e.details).every(k=>visibleFields(e.kinds).some(name=>name===k)));
export type ReanalysisInput=z.infer<typeof eventSchema>;
export function visibleFields(k:z.infer<typeof kinds>[]): (keyof typeof fields)[]{
  const names:(keyof typeof fields)[]=k.flatMap(t=>[...inputs[t]]);
  if(k.includes('incident')||k.includes('failure')) names.push('lots','response');
  return [...names,'decision'];
}
type Row=ControlFields & {id:string;description:string;type?:string;requiresPreventiveControl?:boolean};
type Product={id:string;name:string;qualityContext?:unknown;intendedUse?:string|null;intendedConsumer?:string|null;packagingType?:string|null;shelfLifeAndStorage?:string|null;ingredients?:{id:string;name:string;supplierVendorId?:string|null;isAllergen?:boolean;percentageOfFormulation?:string|null;countryOfOrigin?:string|null}[];processSteps:{id:string;name:string;description?:string|null;hazards:Row[]}[]};
function snapshot(h:Row){
  const tasks=tasksFor(h).map(t=>[t.target,t.method,t.frequency,t.owner,t.record].map(x=>x||'待补').join(' / '));
  return {类别:h.type??'',严重程度:h.severity??'',发生可能性:h.likelihood??'',判定树:[h.ccpQ1CanBeControlledByPrp,h.ccpQ2HasSpecificControlMeasures,h.ccpQ3WillLaterStepPreventOrEliminate,h.ccpQ4CanStepPreventOrEliminate].map(v=>v==null?'待定':String(v)).join(' / '),危害:h.description,显著性:assessmentLabel({...h,requiresPreventiveControl:!!h.requiresPreventiveControl}),评价理由:h.justification||'',管理方式:modeFor(h),控制措施:h.controlMethod||'',判据:criterionFor(h),监控:tasks.join('；')||legacyMonitoring(h),纠偏:h.correctionAction||'',验证:h.verificationProcedure||''};
}
export function compareRecord(saved:EventReport,e:ReanalysisInput,products:Product[]){
  const changes:string[]=[];
  if(saved.range){
    const current=rangeSnapshot(e,products);
    const before=new Map(saved.range.map(r=>[r.key,r])),after=new Map(current.map(r=>[r.key,r]));
    for(const r of saved.range){
      const next=after.get(r.key);
      if(!next){changes.push(`${r.label}：原条目已不可定位，不按名称继承。`);continue;}
      const fields:Record<string,string>=next.fields;
      for(const [key,v] of Object.entries(r.fields))if(v!==fields[key])changes.push(`${e.hazardId&&r.kind==='危害'?'':r.label+' · '}${key}：${v||'未填'} → ${fields[key]||'未填'}`);
    }
    for(const r of current)if(!before.has(r.key))changes.push(`新增${r.kind}：${r.label}`);
    return changes;
  }
  if(!saved.baseline)return ['旧记录未保存可比快照'];
  const current=analyzeEvent(e,products)?.baseline;
  if(!current)return ['原条目已不可定位，需重新选择，不能按名称继承。'];
  const old=saved.baseline;
  return (Object.keys(old) as (keyof typeof old)[]).filter(k=>old[k]!==current[k]).map(k=>`${k}：${old[k]||'未填'} → ${current[k]||'未填'}`);
}
function rangeSnapshot(e:ReanalysisInput,products:Product[]){
  const rows:{kind:string;key:string;label:string;fields:Record<string,string>}[]=[];
  for(const p of products){
    if(e.productId&&p.id!==e.productId)continue;
    const q=quality(p.qualityContext);
    rows.push({kind:'产品',key:JSON.stringify([p.id]),label:p.name,fields:{产品:p.name,用途:p.intendedUse??'',用途分类:q.use??'',人群:p.intendedConsumer??'',包装:p.packagingType??'',储存:p.shelfLifeAndStorage??'',范围:JSON.stringify(q.scope??{}),配方:(p.ingredients??[]).map(i=>JSON.stringify([i.id,i.name,i.percentageOfFormulation,i.supplierVendorId,i.countryOfOrigin,i.isAllergen])).join('；')}});
    for(const [i,s] of p.processSteps.entries()){
      if(e.stepId&&s.id!==e.stepId)continue;
      const route=q.routes.find(x=>x.step===s.id);
      rows.push({kind:'工序',key:JSON.stringify([p.id,s.id]),label:`${p.name}/${s.name}`,fields:{工序:s.name,顺序:String(i+1),条件:s.description??'',路线:JSON.stringify(route?[route.inputs,route.previous,route.rework,route.line,route.equipment,Object.entries(route.facts??{}).sort()]:[])}});
      for(const h of s.hazards)if(!e.hazardId||h.id===e.hazardId)rows.push({kind:'危害',key:JSON.stringify([p.id,s.id,h.id]),label:`${p.name}/${s.name}/${h.description}`,fields:{...snapshot(h),证据:JSON.stringify(q.evidence.find(x=>x.hazard===h.id)??{})}});
    }
  }
  return rows;
}
function relatedProducts(p:Product,products:Product[],step?:string){
  const routes=quality(p.qualityContext).routes.filter(r=>!step||r.step===step);
  const inputs=(p.ingredients??[]).filter(x=>!routes.some(r=>r.inputs.length)||routes.some(r=>r.inputs.includes(x.id)));
  return products.filter(x=>x.id!==p.id).flatMap(x=>{
    const reasons=new Set<string>();
    for(const a of inputs)for(const b of x.ingredients??[]){
      if(a.name.trim()&&a.name.trim()===b.name.trim())reasons.add('同名原料 '+a.name);
      if(a.supplierVendorId&&a.supplierVendorId===b.supplierVendorId)reasons.add('同一供方');
    }
    for(const a of routes)for(const b of quality(x.qualityContext).routes){
      if(!x.processSteps.some(s=>s.id===b.step))continue;
      if(a.line&&a.line===b.line)reasons.add('共线 '+a.line);
      if(a.equipment&&a.equipment===b.equipment)reasons.add('共用设备 '+a.equipment);
    }
    return reasons.size?[`${x.name}（${[...reasons].join('、')}）`]:[];
  });
}
export function analyzeEvent(e:ReanalysisInput,products:Product[]){
  const p=products.find(x=>x.id===e.productId),s=p?.processSteps.find(x=>x.id===e.stepId),h=s?.hazards.find(x=>x.id===e.hazardId);
  if((e.productId&&!p)||(e.stepId&&!s)||(e.hazardId&&!h)) return null;
  const scope=[p?.name??'全计划 / 范围待界定',s?.name,h?.description].filter(Boolean).join(' → ');
  const advice:string[]=[],links=new Set<string>();
  const urgent=e.kinds.includes('incident')||e.kinds.includes('failure');
  if(urgent){
    advice.push('优先评估产品安全：界定并隔离可能受影响的批次，核对已放行产品流向，评估撤回、召回和报告需要。不要等计划修订完成才处置。');
    links.add('recall');
  }
  if(e.kinds.includes('change')){
    advice.push('对照变化前后，核对原辅料、供应商、配方、设备布局、流程与用途。宜在变更实施前评价新增危害和原有风险是否升高；已实施时回查过渡期间产品。');
    ['vendors','products','formulations','process-flow'].forEach(x=>links.add(x));
  }
  if(e.kinds.includes('information')) advice.push('核实信息来源及适用的原料、产地、产品和消费人群，区分新危害与已知危害风险变化，复核原有排除理由。');
  if(e.kinds.includes('incident')) advice.push('调查原因，区分计划遗漏、执行偏差和控制设计不足，追溯同原料、共线及返工产品，核对纠偏与防止再发安排。');
  if(e.kinds.includes('failure')) advice.push('对照预期效果和实际证据，区分措施本身不足、执行偏差与监控失灵。核查上次确认受控以来的记录，重新确认措施或组合的有效性。');
  if(!p) advice.push('先界定涉及的产品和生产线，不要将一个产品的结论套用到全计划。');
  if(s) advice.push('从所选工序向前核对危害来源，向后复核后续控制、再污染及共用设备影响。');
  if(h){
    const mode=modeFor(h);
    advice.push(`原计划：${h.description}｜${mode}｜${h.controlMethod?.trim()||'措施未填写'}｜${criterionFor(h)}`);
    if(mode==='PRP') advice.push('复核前提方案的适用范围、实施记录和效果，不能只凭制度存在认定控制充分。');
    if(mode==='CCP'||mode==='OPRP') advice.push(`复核${mode==='CCP'?'关键限值':'行动准则'}的依据、监控方法与频率、偏离处置和验证安排。`);
    advice.push(...controlWarnings(h));
  }
  advice.push('重新评价发生可能性和严重程度，复核显著性及控制分类。根据结果修订相关章节、记录表和培训内容；如维持原计划，建议说明依据。');
  ['hazard-analysis','ccp-determination','preventive-controls','gmp','sops'].forEach(x=>links.add(x));
  const gaps=visibleFields(e.kinds).filter(k=>k!=='decision'&&!e.details[k]).map(k=>fields[k]);
  const focus:string[]=[];
  if(e.kinds.includes('change')){
    if(e.area) focus.push(`${e.area}：${changeAreas[e.area]}`);
    if(e.stage==='已实施')focus.push('已实施：从首次使用新条件的批次开始回溯，并核实过渡期间的记录。');
    const {before,after}=e.details;
    if(before&&after)focus.push(before.trim()===after.trim()?'变更前后描述一致，请明确实际差异。':`企业填报：${before} → ${after}`);
  }
  if(e.kinds.includes('change')&&e.details.before&&e.details.after){
    const {before,after}=e.details;
    if(e.area==='供应商或原料'||e.area==='配方或返工'){
      const delta=materialDelta(before,after);
      if(!delta.startsWith('未能完整识别')||!p)focus.push(delta);
      else if(!delta.endsWith('新条件线索：待核'))focus.push('部分物料线索，需补证：'+delta.split('新条件线索：').at(-1));
      else focus.push('物料词典未能完整对比，需结合配方和原料专项线索补证。');
    }
    if(e.area==='工艺或设备'){
      const a=stepClass(before),b=stepClass(after);
      if(a||b)focus.push(`工序分类：${a??'待核'} → ${b??'待核'}；${a===b?'复核设备能力及原确认范围':'核对原控制是否仍存在，重新评估下游依赖。'}`);
    }
    if(e.area==='用途或人群'&&/^(即食|开袋即食|直接食用)$/.test(after.trim()))focus.push('拟改为直接食用：重新评价原计划中依赖消费前烹饪的排除理由及处理后暴露。');
  }
  if(p){
    const related=relatedProducts(p,products,s?.id);
    if(related.length)focus.push('关联产品待查，不继承结论：'+related.join('；'));
  }
  if(urgent){
    focus.push(`原因假设（未证实）：${e.cause??'尚未确定'}。${causes[e.cause??'尚未确定']}`);
    if(h){
      const snap=snapshot(h);
      focus.push(`对照原监控：${snap.监控||'无记录说明'}；原纠偏：${snap.纠偏||'待补'}；原验证：${snap.验证||'待补'}。核对异常期间是否实际执行并覆盖受影响批次。`);
      const proof=quality(p?.qualityContext).evidence.find(x=>x.hazard===h.id);
      if(proof)focus.push(`原填报执行记录：${proof.execution||'待补'}；效果：${proof.effect||'待补'}（${proof.result||'待核'}）。复核其与当前措施及异常期间的对应性。`);
    }
  }
  const {impacts,notes}=p?eventImpact(p,e):{impacts:[],notes:[]};
  focus.push(...notes);
  for(const item of impacts){
    const path=`${p!.name} / ${item.step}`;
    const refs=item.hazards.length?item.hazards.map(h=>`${path} / ${h.description}`).join('；'):path;
    focus.push(`范围复核｜${item.direct?'直接':'关联'} · ${item.reason}｜原计划候选：${refs}。建议：${item.revision}`);
  }
  if(p&&!impacts.length)focus.push('尚无结构化工序定位，请人工核实实际影响范围，不能推定原计划仍适用。');
  if(s&&!impacts.some(x=>x.stepId===s.id))focus.push('所选工序未获独立定位支持，需结合现场证据核对。');
  if(p)focus.push('未定位条目：原料、作业及控制依据均未受影响且证据仍适用时可考虑保留；资料不足先补证，最终由企业决定。');
  if(e.kinds.includes('information')&&e.term?.trim()){
    const key=e.term;
    const hits=p?.processSteps.flatMap(step=>step.hazards.filter(row=>sameHazard(key,row.description)).map(row=>`${step.name} / ${row.description}：${row.significance==='NO'?'复查非显著理由': '复查评价依据和控制范围'}`))??[];
    if(!p)for(const product of products)for(const step of product.processSteps)for(const row of step.hazards)if(sameHazard(key,row.description))hits.push(`${product.name} / ${step.name} / ${row.description}：分别复核评价依据`);
    focus.push(hits.length?`${p?'同产品':'全计划'}名称或词典别名候选（非控制关系）：${hits.join('；')}`:'未匹配独立名称，请核对复合描述、别名与受控附件，不能据此认定遗漏。');
    if(h&&!sameHazard(key,h.description))focus.push('所选条目与输入危害名称不一致，不自动沿用原控制。');
  }
  const narrative=[e.summary,e.term,e.details.information,e.details.incident,e.details.control,e.details.failure,e.details.after].filter(Boolean).join('；');
  const topics:[RegExp,string,RegExp,string][]=[
    [/金属丝|金属碎|金属异物|金检|金属检测|金探/,'金属异物',/金检|金属|金探|剔除/,'对照异物来源与设备检查记录，界定隔离范围；如配有检测及剔除设备，再分别复核检测能力、实际剔除和失败停线安排。'],
    [/未剔除|不剔除|不能正常剔除|剔除.{0,6}(失灵|失效|故障)/,'剔除异常',/金检|金属检测|金探|剔除/,'区分报警与实际去除，核查剔除确认和故障联锁；追溯上次成功测试后通过的批次，补充恢复运行前验证。'],
    [/记录.{0,5}(缺页|缺失|遗失|漏填)|漏记/,'记录缺口',/记录/,'从设备日志和批次记录交叉核对空档，标明不能证明受控的时段，修订交接与记录复核；不倒填记录，不直接等同设备失效。'],
    [/标签|错版|漏标|错标|过敏原|致敏/,'标签与配方',/标签|贴标|包装|过敏原|致敏/,'核对实际配方、返工与标签版本，追查换版和清场记录；修订首件、换卷和换产核对要求，分开评估漏标与交叉接触。'],
    [/黄曲霉毒素|黄曲霉毒/,'黄曲霉毒素',/黄曲霉|花生|验收|原料接收/,'核实通报涉及的原料、产地、供方及批次；复查来料危害评价、抽样代表性、检测依据及接收放行条件。'],
    [/迁移|食品接触材料/,'包材迁移',/迁移|包材|包装|接触材料/,'比对包材规格、食品类型、接触时间及温度，核查迁移试验覆盖范围；修订包材验收和变更确认要求。']
  ];
  for(const [trigger,topic,match,revision] of topics){
    if(!trigger.test(narrative))continue;
    if(e.kinds.length===1&&e.kinds[0]==='failure'&&/^(?:未发生|排除|未发现|未出现)|^(设备|运行)?正常$/.test(e.details.failure??''))continue;
    const locations=(p?[p]:products).flatMap(product=>product.processSteps.flatMap(step=>{
      if(topic==='记录缺口')return impacts.some(x=>x.stepId===step.id&&x.direct&&x.reason.includes('失效描述'))?[`${product.name} / ${step.name}`]:[];
      if(topic==='黄曲霉毒素'){
        const target=step.hazards.filter(row=>sameHazard('黄曲霉毒素',row.description));
        if(target.length)return target.map(row=>`${product.name} / ${step.name} / ${row.description}`);
        return /花生.*验收/.test(step.name)&&/花生/.test(narrative)?[`${product.name} / ${step.name}`]:[];
      }
      const rows=step.hazards.filter(row=>match.test([row.description,row.controlMethod,legacyMonitoring(row)].join(' '))&&!/不存在|已排除|不涉及/.test(row.description));
      const path=`${product.name} / ${step.name}`;
      return rows.length?rows.map(row=>`${path} / ${row.description}（${modeFor(row)}）`):match.test(step.name)?[path]:[];
    }));
    focus.push(`${topic}线索（请核实语境，非事实认定）｜${locations.length?'原计划候选：'+locations.slice(0,8).join('；')+(locations.length>8?` 等共${locations.length}处`:''):'未定位对应条目，请核对流程及附件，不能据此认定遗漏'}。建议：${revision}`);
  }
  if(urgent){
    const lots=[e.details.lots,e.details.incident,e.summary].join('；');
    const shipped=/已(?:经)?(?:发货|出货|售出|上市|配送)/.test(lots);
    const held=/(?:未|尚未)(?:发货|出货|放行|售出)/.test(lots);
    if(shipped)focus.push('涉及已出货线索：核对收货方、流向与数量，评估通知、撤回或召回需要，记录决定依据。');
    if(held)focus.push('涉及未出货线索：核对库存与放行状态，隔离待评估产品，明确重新放行条件和责任岗位。');
  }
  advice.splice(urgent?1:0,0,...focus);
  return {scope,urgent,advice,impacts,links:[...links],gaps,baseline:h?snapshot(h):null,range:rangeSnapshot(e,products),productId:p?.id??''};
}
export type EventReport=NonNullable<ReturnType<typeof analyzeEvent>>;
