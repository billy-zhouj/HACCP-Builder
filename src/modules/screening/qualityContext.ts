import {z} from 'zod';
import {scopeSchema} from '@/domain/screening/screenContext';
import {pathways} from '@/lib/hazardPathways';
import {resolveControl} from '@/lib/controlTerms';
import {matchControl} from '@/lib/controlMatrix';
import {hazardIdentity} from '@/modules/screening/qKnowledge';

const id=z.string().min(1).max(128);
const ids=z.array(id).max(300).refine(a=>new Set(a).size===a.length);
const text=z.string().trim().max(500);
export const conditions=['加工步骤','存在金属对金属接触','人食用低水分食品','已核对CXC75修正2018第2点1节范围','已过病原降低步骤','产品暴露于加工环境','本步添加配料','路线含病原降低步骤'] as const;
const route=z.object({step:id,inputs:ids,previous:ids,rework:ids,line:text,equipment:text,facts:z.record(z.enum(conditions),z.boolean()).optional()}).strict().refine(r=>!(r.facts?.已过病原降低步骤&&r.facts?.路线含病原降低步骤===false));
const evidence=z.object({hazard:id,pathway:text,procedure:text,execution:text,effect:text,validation:text,result:z.enum(['','符合预期','异常','冲突']),subject:z.string().max(10000)}).strict();
export const qualitySchema=z.object({routes:z.array(route).max(500),evidence:z.array(evidence).max(1500),scope:scopeSchema.optional(),use:z.enum(['','即食','非即食']).optional()}).strict();
export type Quality=z.infer<typeof qualitySchema>;
export type Route=z.infer<typeof route>;
export type Proof=z.infer<typeof evidence>;
export function quality(raw:unknown):Quality{
  const r=qualitySchema.safeParse(raw);return r.success?r.data:{routes:[],evidence:[]};
}
type Product={ingredients:{id:string}[];processSteps:{id:string;hazards:{id:string}[]}[]};
export function validLinks(q:Quality,p:Product){
  const steps=new Set(p.processSteps.map(s=>s.id)),inputs=new Set(p.ingredients.map(i=>i.id)),hazards=new Set(p.processSteps.flatMap(s=>s.hazards.map(h=>h.id)));
  return new Set(q.routes.map(x=>x.step)).size===q.routes.length&&new Set(q.evidence.map(x=>x.hazard)).size===q.evidence.length&&
    q.routes.every(r=>steps.has(r.step)&&r.inputs.every(i=>inputs.has(i))&&[...r.previous,...r.rework].every(i=>steps.has(i)&&i!==r.step)&&!r.previous.some(i=>r.rework.includes(i))&&!walk(q,r.step).includes(r.step))&&
    q.evidence.every(e=>hazards.has(e.hazard)&&(!e.pathway||pathways.some(x=>x.id===e.pathway)));
}
export function walk(q:Quality,step:string,forward=false){
  const seen=new Set<string>(),todo=[step];
  while(todo.length){const s=todo.pop()!;
    const next=forward?q.routes.filter(r=>r.previous.includes(s)).map(r=>r.step):q.routes.find(r=>r.step===s)?.previous??[];
    for(const n of next)if(!seen.has(n)){seen.add(n);todo.push(n);}
  }return [...seen];
}
type Subject={description:string;type:string;controlMethod?:string|null;managementMode?:string;criticalLimit?:string|null;actionCriterion?:string|null;otherCriterion?:string|null};
export function subject(h:Subject){return JSON.stringify([h.type,h.description,h.controlMethod,h.managementMode,h.criticalLimit,h.actionCriterion,h.otherCriterion]);}
export function proofReview(h:Subject,e?:Proof,key=hazardIdentity(h.description)){
  if(!e)return [];
  if(e.subject!==subject(h))return ['危害或控制条件已变化，原有证据需按新条件重新核对。'];
  const notes=['企业填报，未独立核验；记录齐全不等于控制有效。'];
  if(e.result==='异常'||e.result==='冲突')notes.unshift('效果证据'+e.result+'：优先评价受影响产品并启动控制失效再分析，不能据此排除危害。');
  const missing=[!e.procedure&&'程序及适用范围',!e.execution&&'执行记录',!e.effect&&'效果验证',!e.validation&&'控制能力依据',!e.pathway&&'发生途径',!e.result&&'结果'].filter(Boolean);
  if(missing.length)notes.push('证据待补：'+missing.join('、'));
  if(e.execution&&e.execution===e.effect)notes.push('执行与效果引用相同，核实是否分别包含实施和有效性证据。');
  const codes=(h.controlMethod??'').split(/[;；、\n]/).map(x=>resolveControl(x)).map(x=>x.status==='EXACT'?x.ids[0]:undefined);
  for(const c of codes){
    if(!c){notes.push('措施未精确识别，请逐项核对原文和作用机理。');continue;}
    const match=matchControl(key.replace(/^id:/,''),e.pathway,c,codes.filter((v):v is NonNullable<typeof v>=>!!v));
    notes.push(`${c}：${match.reason}`);
  }
  return notes;
}
