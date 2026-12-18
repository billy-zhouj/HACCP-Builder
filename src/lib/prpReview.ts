import {pathwayHints} from './prpDictionary';
import type {PathwayId} from './hazardPathways';
import {priorityRule} from './prpPriority';
export const reviewVersion='M0B-PRP-REVIEW-3';
type Axis='document'|'execution'|'effectiveness';
type Atom={id:string;label:string;object:string;scope:string;mode:string;anchor:{id:string};lead:{id:string};options:{id:string}[];evidenceExamples:Record<Axis,string>};
// Conditions are scoped to one reviewed atom, not global assertions about a site.
const scenarios:[number,number,number,string][]=[
 [1,22,23,'涉及加工区排水'],[1,38,38,'存在直接接触用途'],[1,39,39,'存在清洗或间接接触用途'],[1,40,40,'使用加氯水'],[1,49,52,'使用锅炉药剂'],[1,52,52,'存在非即时使用的药剂存放'],[1,82,83,'使用散装接收系统'],
 [1,103,108,'经交叉接触评估该防护方式适用'],[1,112,112,'使用含过敏原返工料'],[1,117,117,'配方含须声明过敏原'],[1,118,118,'存在潜在过敏原交叉接触'],[1,119,119,'需要声明过敏原'],[1,126,126,'使用易碎材料'],[1,128,128,'发生相关破损'],[1,132,139,'涉及相应化学品使用或储存'],[1,140,140,'出现潜在化学污染事件'],[1,152,153,'采用原位清洗'],[1,182,192,'存在返工活动'],[1,184,184,'储存返工料'],[1,190,191,'返工料重新投入过程'],[1,192,192,'返工涉及移除原包装'],
 [100,58,59,'涉及排水设施'],[100,77,77,'涉及排水设施'],[100,78,78,'有临时设施'],[100,79,79,'原防护措施不可行'],[100,80,80,'上方结构常规清洁不可行且存在污染或安全风险'],[100,84,89,'有储存活动'],[100,89,89,'储存危险物品'],[100,98,99,'有非接触用水系统'],[100,105,105,'空气接触产品或接触面'],[100,107,109,'涉及相关压缩气体系统'],[100,109,109,'压缩机油可能污染产品'],[100,114,114,'灯具破损构成危害'],
 [100,127,129,'涉及虫控药剂'],[100,135,135,'有室外储物'],[100,138,138,'有受侵物料'],[100,151,151,'外包虫控服务'],[100,160,163,'发生对应虫害事件'],[100,164,169,'实施用药'],[100,179,179,'带标识物料、产品或印刷包装作废'],[100,183,190,'有回收再用活动'],[100,188,188,'无法满足再用标准'],[100,200,200,'容器存在污染风险'],[100,222,222,'实施临时维修'],[100,223,223,'相应介质可能接触产品'],[100,228,229,'实施维修'],[100,243,244,'涉及到货卸车'],[100,251,259,'有仓储活动'],[100,252,252,'采用离地或离墙例外'],[100,255,255,'有堆码'],[100,259,259,'实际存在不合格品'],[100,261,262,'有发运装载活动'],[100,265,270,'涉及运输'],[100,268,268,'同一载具换装不同产品且需相应处理'],[100,270,270,'散装载运存在相关危害'],[100,325,326,'使用储物柜'],[100,333,333,'使用手套'],[100,341,341,'出现相关伤病'],[100,351,351,'涉及戴或换手套'],[100,362,362,'相关物品无法移除'],[100,364,368,'涉及访客或外包人员入场']
];
const extra:Record<string,string>={'119.1':'消费品','119.2':'供进一步加工产品','191.3':'返工需要预处理','138.1':'两类药剂均存在','200.2':'容器非即时使用','212.2':'发生设备故障'};
const links:Record<string,PathwayId[]>={'1:40':['process.medium'],'1:38':['process.medium'],'1:39':['process.medium'],'1:118':['allergen.contact'],'100:333':['cross.person'],'100:351':['cross.person'],'100:114':['foreign.breakage'],'100:208':['cross.tool']};
// Retrieval candidates only. Generic incoming materials and rework need product facts.
const terms:Partial<Record<PathwayId,string[]>>={
 'cross.person':['bio.pathogens'],'cross.tool':['bio.pathogens'],'cross.food':['bio.pathogens'],
 'growth.general':['bio.bacteria'],'chemical.residue':['chem.contamination'],'chemical.cleaner':['chem.contamination'],
 'foreign.machine':['phys.foreign'],'foreign.pack':['phys.foreign'],'foreign.breakage':['phys.foreign'],
 'allergen.contact':['chem.allergen'],'allergen.omission':['chem.allergen']
};
const detail:Record<string,{paths?:PathwayId[];terms?:string[];when?:string}>={
 '100:97.1':{terms:['bio.pathogens']},'100:97.2':{terms:['chem.contamination']},'100:97.3':{terms:['phys.foreign']},
 '100:108.1':{terms:['bio.pathogens'],when:'有必要设微生物规格'},'100:108.2':{terms:['chem.contamination'],when:'有必要设化学规格'},'100:108.3':{terms:['phys.foreign'],when:'有必要设物理规格'},
 '100:254.1':{paths:['growth.general'],when:'适用温度规格'},'100:254.2':{when:'适用湿度规格'},'100:254.3':{when:'适用其他储存规格'},
 '100:215.3':{when:'选定条件可监测'},'100:205.2':{when:'设备需要消毒'},'100:226.2':{when:'复产前需要消毒'},'100:227.1':{when:'需要启用前检查'},
 '100:151.2':{when:'需确认纠正措施'},'100:169.1':{when:'存在受影响产品'},'100:335.1':{when:'需要个人防护用品'},
 '1:184.1':{terms:['bio.pathogens']},'1:184.2':{terms:['chem.contamination']},'1:184.3':{terms:['phys.foreign']},'1:184.4':{terms:['chem.allergen']},
 '1:112.1':{terms:['chem.allergen']},'1:192.1':{paths:['foreign.pack']},'1:192.2':{paths:['foreign.pack']},'1:192.3':{paths:['foreign.pack']},
 '1:96.1':{paths:['cross.food']},'1:99.1':{paths:['cross.person']},'1:99.2':{paths:['cross.food']},'1:99.3':{paths:['cross.tool']},'1:99.4':{paths:['cross.tool']}
};
export function reviewPlan(a:Atom){
 const [part,,index]=a.anchor.id.split(':');const n=Number(index);
 const triggers=scenarios.filter(([p,l,h])=>p===Number(part)&&l<=n&&n<=h).map(t=>t[3]);
 const special=(part==='1'?[119,191,138]:[200,212]).includes(n)?extra[a.id.split(':').pop()!]:undefined;if(special)triggers.push(special);
 const subject=`${a.object}／${a.label}`;
 const profile=priorityRule(a.id);
 const required:Axis[]=[...profile.axis];
 if(profile.trigger)triggers.push(profile.trigger);
 if(a.mode==='AS_APPLICABLE')triggers.push('该类信息与预期用途有关');
 if(part==='100'&&n>=330&&n<=335)triggers.push('按作业及暴露情况该项适用');
 if(part==='100'&&n>=346&&n<=351&&a.id.endsWith('.2'))triggers.push('该时点需要手部消毒');
 const specific=detail[part+':'+a.id.split(':').pop()!];
 if(specific?.when)triggers.push(specific.when);
 const pathways:PathwayId[]=[...(specific?.paths??links[`${part}:${n}`]??pathwayHints[a.lead.id]??(part==='1'&&n>=182&&n<=191?['process.rework' as const]:[]))];
 if(profile.pathway&&!pathways.includes(profile.pathway))pathways.push(profile.pathway);
 const pairs=pathways.flatMap(pathway=>(specific?.terms??terms[pathway]??[]).map(hazard=>({pathway,hazard})));
 const hazards=Array.from(new Set(pairs.map(x=>x.hazard)));
 return {version:reviewVersion,atom:a.id,mode:a.mode,subject,triggers,scope:a.scope,criterion:profile?.criterion,
  applicability:`核实标准及业务范围、${a.scope}、${subject}的前置条件和原文例外`,
  exclusion:'仅凭已核实的不适用事实和理由排除；未采用某措施不等于该要求不适用',
  prompts:{document:`${subject}：核对现行版本与规定范围；参考${a.evidenceExamples.document}`,execution:`${subject}：核对该现场、时段或批次；参考${a.evidenceExamples.execution}`,effectiveness:`${subject}：按预期目标复核结果；参考${a.evidenceExamples.effectiveness}`},
  required,options:a.mode==='ANY_OF'?a.options.map(o=>o.id):[],pathways,hazards,pairs,linkReview:pairs.length?'CANDIDATE':pathways.length?'NEED_PRODUCT_FACTS':'MANUAL_CONTEXT',previewOnly:true,approval:'PENDING'};
}
export type ReviewScope={organization:string;site:string;line:string;product:string;revision:string;period:string};
type Plan=ReturnType<typeof reviewPlan>;
export type Proof={scope:ReviewScope;atom:string;version:string;key:string;value:boolean;verified:boolean;anchor:string;reason:string};
const fields=['organization','site','line','product','revision','period'] as const;
const same=(a:ReviewScope,b:ReviewScope)=>fields.every(k=>a[k]?.trim()&&a[k]===b[k]);
export function assessPrp(p:Plan,scope:ReviewScope,proofs:Proof[]){
 const used=proofs.filter(e=>e.version===p.version&&e.atom===p.atom&&same(scope,e.scope)&&e.verified===true&&typeof e.value==='boolean'&&e.anchor.trim()&&e.reason.trim());
 const read=(key:string)=>{const values=new Set(used.filter(e=>e.key===key).map(e=>e.value));return values.size>1?'conflict':values.size?values.has(true):undefined};
 const result=(state:'UNKNOWN'|'PASS'|'FAIL'|'NOT_APPLICABLE',reason:string)=>({state,reason,scope,atom:p.atom,used,previewOnly:true});
 const gates=['applicable',...p.triggers];const keys=p.options.length?p.options:p.required;
 if(!same(scope,scope))return result('UNKNOWN','评价范围不完整');
 if(used.some(e=>!gates.includes(e.key)&&!keys.some(k=>k===e.key)&&!e.value))return result('UNKNOWN','存在其他反证，需复核');
 if([...gates,...keys].some(k=>read(k)==='conflict'))return result('UNKNOWN','证据冲突');
 if(gates.some(k=>read(k)===false))return result(keys.some(k=>read(k)!==undefined)||read('applicable')===true?'UNKNOWN':'NOT_APPLICABLE','核对排除依据或范围冲突');
 const missing=gates.filter(k=>read(k)!==true);if(missing.length)return result('UNKNOWN','待核实：'+missing.join('、'));
 if(!keys.length||p.mode==='ANY_OF'&&!p.options.length)return result('UNKNOWN','需核对原文');
 if(p.options.length&&keys.some(k=>read(k)===true))return result('PASS','有已核实的满足路径');
 if(keys.some(k=>read(k)===undefined))return result('UNKNOWN','缺少充分证据：'+keys.filter(k=>read(k)===undefined).join('、'));
 return keys.every(k=>read(k)===true)?result('PASS','已核实满足该单项'):result('FAIL','已核实明确违反该单项，非缺件');
}
// An explicit reviewed dependency, never a deduction from similar terms.
export function checkReliance(p:Plan,scope:ReviewScope,proofs:Proof[],claim:{scope:ReviewScope;atom:string;step:string;control:string;hazard:string;pathway:PathwayId;anchor:string;verified:boolean}){
 const review=assessPrp(p,scope,proofs);
 const linked=claim.verified&&same(scope,claim.scope)&&claim.atom===p.atom&&claim.step.trim()&&claim.control.trim()&&claim.anchor.trim()&&p.mode!=='CONSIDER'&&p.pairs.some(pair=>pair.pathway===claim.pathway&&pair.hazard===claim.hazard);
 return {claim,review,previewOnly:true,status:!linked?'MANUAL':review.state==='PASS'?'PRP_SUPPORTED':review.state==='UNKNOWN'?'NEED_EVIDENCE':'REVIEW_DEPENDENCY'};
}
