import {z} from 'zod';
import {assessCoverage} from './hazardCoverage';
import {terms} from './hazardTerms';
import {pathways} from './hazardPathways';
import {checkReliance, type reviewPlan} from './prpReview';

import {matchControl} from './controlMatrix';
import {riskDecision,classDecision} from './controlDecisions';
import {basisDecision} from './controlBasis';
export const controlVersion='M0B-CONTROL-3';
const text=z.string().trim().min(1);
const scope=z.object({organization:text,site:text,line:text,product:text,revision:text,period:text}).strict();
export function scopeKey(s:z.infer<typeof scope>){return JSON.stringify([s.organization,s.site,s.line,s.product,s.revision,s.period]);}
const evidence=z.object({value:z.boolean(),anchor:z.string(),verified:z.boolean()});
const point=z.object({rule:z.enum(['HI-02','HI-04','HI-05','HI-07','HI-08']),scope:text,route:text,step:text,input:text,hazard:text,pathway:text});
const base=evidence.extend({reason:z.string(),key:text});
const proof=base.extend({target:text}).strict();
const ref=evidence.extend({reason:z.string(),target:text}).strict();
const prp=z.object({atom:text,anchor:text,verified:z.boolean(),proofs:z.array(base.extend({scope,atom:text,version:text}))});
const measure=z.object({id:text,step:text,kind:z.enum(['PRP','OPRP','CCP','OTHER']),anchor:text,
  mechanism:text,proofs:z.array(proof),dependency:prp.optional()}).strict();
// Evidence is nested under a single reviewed point. Each bundle is one jointly necessary set.
const bundle=point.extend({significant:ref.optional(),independent:ref.optional(),proofs:z.array(proof),measures:z.array(measure)}).strict();
export const controlInput=z.object({scope,context:z.object({scope:text,profile:z.enum(['GB','CXC','FDA','FSIS']),edition:text,asOf:text,complete:z.boolean(),applicable:evidence,versionEvidence:evidence.optional(),facts:z.record(evidence)}),inventory:evidence,
  expected:z.array(point.extend({relevant:evidence,rationale:z.string()})),findings:z.array(point.extend({disposition:z.enum(['considered','excluded','omitted']),anchor:z.string(),verified:z.boolean(),rationale:z.string()})),bundles:z.array(bundle)}).strict();
export type ControlInput=z.infer<typeof controlInput>;
type Proof=z.infer<typeof proof>;
type State='PASS'|'FAIL'|'UNKNOWN'|'NOT_APPLICABLE';
type Check={key:string;state:State;reason:string;anchors:string[];measure?:string;match?:ReturnType<typeof matchControl>};
const labels:Record<string,string>={boundary:'适用边界证据',severity:'后果严重性依据',likelihood:'发生可能性及评价前提',intendedUse:'预期用途及消费人群',decision:'显著性判定理由',exclusion:'排除依据',coverage:'组合覆盖该路线及旁路',joint:'措施组合及相互依赖的有效性',fit:'控制机理与危害途径对应',position:'控制位置及下游再引入评估',classification:'措施分类与失效后果分析',limit:'关键限值及依据',action:'行动准则及依据',monitor:'监控方法、时机与责任',correction:'纠偏及受影响产品处置',validation:'控制能力的科学确认',transfer:'确认依据适用于当前产品及工况',execution:'对应期间执行记录',verification:'持续验证结果'};
const trusted=(e?:z.infer<typeof ref>)=>e?.verified===true&&!!e.anchor.trim()&&!!e.reason.trim();
function read(proofs:Proof[],key:string):Check{
 const used=proofs.filter(e=>e.key===key&&trusted(e));
 const values=new Set(used.map(e=>e.value));
 const state=values.size!==1?'UNKNOWN':values.has(true)?'PASS':'FAIL';
 return {key,state,reason:labels[key]+'：'+(values.size>1?'证据冲突':!used.length?'待补证':used.map(e=>e.reason).join('；')),anchors:used.map(e=>e.anchor)};
}
function combine(states:State[]):State{
 if(!states.length)return 'UNKNOWN';
 return states.includes('FAIL')?'FAIL':states.includes('UNKNOWN')?'UNKNOWN':states.includes('PASS')?'PASS':'NOT_APPLICABLE';
}
const identity=(p:import('./hazardCoverage').Point)=>JSON.stringify([p.rule,p.scope,p.route,p.step,p.input,p.hazard,p.pathway]);
export function targetKey(p:import('./hazardCoverage').Point,m?:Pick<z.infer<typeof measure>,'id'|'step'|'kind'|'mechanism'>){
 return JSON.stringify([controlVersion,identity(p),...(m?[m.id,m.step,m.kind,m.mechanism]:[])]);
}
type Plan=ReturnType<typeof reviewPlan>;
export function evaluateControls(raw:unknown,resolve?:(id:string)=>Plan|undefined){
 const x=controlInput.parse(raw);
 const coverage=assessCoverage(x.context,x.inventory,x.expected,x.findings);
 const issues=[...coverage.issues];
 if(scopeKey(x.scope)!==x.context.scope)issues.push('评价范围与组织、场所、线别、产品、修订、期间不符');
 const index=new Map<string,z.infer<typeof bundle>>();
 for(const b of x.bundles){
  if(index.has(identity(b))||!x.expected.some(p=>identity(p)===identity(b)))issues.push('重复或错配的控制组合');
  if(new Set(b.measures.map(m=>m.id)).size!==b.measures.length)issues.push('同一组合措施标识重复');
  if([...b.proofs,b.significant,b.independent].some(e=>e&&e.target!==targetKey(b))||b.measures.some(m=>m.proofs.some(e=>e.target!==targetKey(b,m))))issues.push('证据与评价范围、途径或措施不匹配');
  index.set(identity(b),b);
 }
 const rows=coverage.rows.map(row=>{
  const p=row.expected,b=index.get(identity(p));
  const checks:Record<'identification'|'significance'|'matching'|'classification'|'effectiveness',Check[]>={identification:[{key:p.rule,state:row.state,reason:row.reason,anchors:[...row.anchors,p.relevant.anchor]}],significance:[],matching:[],classification:[],effectiveness:[]};
  const finish=(fallback:State='UNKNOWN')=>{
   const dimensions=Object.fromEntries(Object.entries(checks).map(([name,list])=>[name,list.length?combine(list.map(c=>c.state)):fallback])) as Record<keyof typeof checks,State>;
   return {point:point.parse(p),dimensions,checks,state:combine(Object.values(dimensions)),measures:b?.measures.map(({id,step,kind,anchor})=>({id,step,kind,anchor}))??[]};
  };
  if(issues.length||row.state==='UNKNOWN')return finish();
  if(row.state==='NOT_APPLICABLE')return finish('NOT_APPLICABLE');
  if(row.state==='FAIL')return finish();
  if(!b||!terms.some(t=>t.id===p.hazard)||!pathways.some(t=>t.id===p.pathway)){
   checks.significance.push({key:'mapping',state:'UNKNOWN',reason:'补齐控制组合或复核标准危害、途径编码',anchors:[]});return finish();
  }
  const excluded=row.matches[0]?.disposition==='excluded';
  for(const key of ['severity','likelihood','intendedUse','decision',...(excluded?['exclusion']:[])])checks.significance.push(read(b.proofs,key));
  const {significant:s,independent:i}=b;
  const ready=trusted(s)&&trusted(i)&&s!.anchor!==i!.anchor;
  const agree=ready&&s!.value===i!.value&&!(excluded&&s!.value);
  checks.significance.push({key:'comparison',state:agree?'PASS':'UNKNOWN',reason:!ready?'需独立复核及企业判定的不同锚点':agree?'判定一致':'显著性或排除结论不一致，需裁决',anchors:[s?.anchor,i?.anchor].filter((v):v is string=>!!v)});
  checks.significance.push(riskDecision(b.proofs,trusted(i)?i!.value:undefined));
  if(!agree)return finish();
  if(!s!.value&&combine(checks.significance.map(c=>c.state))==='PASS'&&!b.measures.length)return finish('NOT_APPLICABLE');
  checks.matching.push(read(b.proofs,'coverage'));
  if(!b.measures.length){checks.matching.push({key:'measures',state:'UNKNOWN',reason:'未关联措施，不能推定未受控',anchors:[]});return finish();}
  if(b.measures.length>1)checks.effectiveness.push(read(b.proofs,'joint'));
  for(const m of b.measures){
   const add=(target:Check[],...keys:string[])=>keys.forEach(k=>target.push({...read(m.proofs,k),measure:m.id}));
   add(checks.matching,'fit','position');
   const match=matchControl(p.hazard,p.pathway,m.mechanism,b.measures.map(v=>v.mechanism));
   const boundary=read(m.proofs,'boundary');
   checks.matching.push({key:'boundary',measure:m.id,state:match.status==='CANDIDATE'?boundary.state:'UNKNOWN',reason:match.status+'：'+match.reason+'；'+boundary.reason,anchors:[m.anchor,...boundary.anchors],match});
   checks.classification.push({...classDecision(m.proofs,m.kind),measure:m.id});
   checks.effectiveness.push({...basisDecision(m.mechanism,m.proofs),measure:m.id});
   add(checks.classification,'classification');
   if(m.kind==='CCP')add(checks.classification,'limit');
   if(m.kind==='OPRP')add(checks.classification,'action');
   if(m.kind==='CCP'||m.kind==='OPRP')add(checks.classification,'monitor','correction');
   add(checks.effectiveness,'validation','transfer','execution','verification');
   if(m.kind==='PRP'||m.dependency){
    const d=m.dependency,plan=d&&resolve?.(d.atom);
    const result=d&&plan&&plan.atom===d.atom?checkReliance(plan,x.scope,d.proofs,{scope:x.scope,atom:d.atom,step:m.step,control:m.id,hazard:p.hazard,pathway:p.pathway as Parameters<typeof checkReliance>[3]['pathway'],anchor:d.anchor,verified:d.verified}):undefined;
    checks.effectiveness.push({key:'dependency',measure:m.id,state:result?.status==='PRP_SUPPORTED'?'PASS':result?.status==='REVIEW_DEPENDENCY'&&result.review.state==='FAIL'?'FAIL':'UNKNOWN',reason:result?.status??'待核对PRP评价单元及证据',anchors:result?[result.claim.anchor,...result.review.used.map(e=>e.anchor)]:[]});
   }
  }
  return finish();
 });
 return {version:controlVersion,previewOnly:true,approval:'PENDING',scope:x.scope,issues,coverage,rows,state:issues.length?'UNKNOWN':combine(rows.map(r=>r.state)),limit:'专业复核试算，不替代法规判定、放行决定或现场验证'};
}
