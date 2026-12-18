import { identification, preview, type Context, type Evidence } from './m0b';

// Prompts for independent reviewers, never an automatic obligation or significance score.
export const prompts = {
  'HI-01':['工序','原料','添加剂及加工助剂','包材','水汽气','半成品','外包','返工','循环','转序','放行','废弃物及副产品'],
  'HI-02':['生物性','化学性','物理性','产生','引入','控制','增强'],
  'HI-03':['步骤','配料','接触材料','水','空气','返工及回收'],
  'HI-04':['具体危害','来源或存在原因'],
  'HI-05':['寄生虫','环境病原体','其他病原体','放射性危害','农药及药物残留','天然毒素','腐败分解','未经批准的食品或色素添加剂','食品致敏物质','物理性异物'],
  'HI-06':['自然存在','无意引入','为经济利益故意引入'],
  'HI-07':['入厂前','入厂时','入厂后'],
  'HI-08':['天然毒素','微生物污染','化学污染','农药','药物残留','人畜共患病','腐败分解','寄生虫','未经批准使用直接或间接食品添加剂或色素','物理危害'],
};
export type Point = {
  rule: keyof typeof prompts;
  scope: string; // product + site + revision
  route: string;
  step: string; // instance, not display name
  input: string; // input or operation instance
  hazard: string; // reviewed canonical ID, or object ID for HI-01/03
  pathway: string; // mechanism/source or phase
};
export type Expected = Point & { relevant: Evidence; rationale: string };
export type Finding = Point & {
  disposition: 'considered' | 'excluded' | 'omitted';
  anchor: string; verified: boolean; rationale: string;
};
const key = (p:Point) => [p.rule,p.scope,p.route,p.step,p.input,p.hazard,p.pathway];
const nonempty = (v:unknown) => typeof v==='string' && !!v.trim();
const identity = (p:Point) => JSON.stringify(key(p).map(v=>v.trim()));

// A missing join is a request for review. Only an explicit, verified negative may fail.
export function assessCoverage(ctx:Context, inventory:Evidence, expected:Expected[], findings:Finding[]) {
  const rules=identification.filter(r=>r.profile===ctx.profile);
  const validPoint=(p:Point)=>key(p).every(nonempty) && p.scope===ctx.scope && rules.some(r=>r.id===p.rule);
  const issues:string[]=[];
  if(!expected.length) issues.push('独立应查清单为空');
  if(inventory?.verified!==true || inventory.value!==true || !nonempty(inventory.anchor)) issues.push('独立应查范围未核全');
  const ids=new Set<string>();
  for(const p of expected){
    if(!validPoint(p)){ issues.push('应查项范围或实例键异常'); continue; }
    if(ids.has(identity(p))) issues.push('应查项重复');
    ids.add(identity(p));
  }
  const index=new Map<string,Finding[]>();
  for(const row of findings){
    if(!validPoint(row)){ issues.push('分析记录范围或实例键异常'); continue; }
    const id=identity(row);
    if(!ids.has(id)){ issues.push(`待核对未配对应查项的记录：${row.anchor}`); continue; }
    index.set(id,[...(index.get(id)??[]),row]);
  }
  const complete=ctx.complete===true && issues.length===0;
  const rows=expected.filter(validPoint).map(p=>{
    const r=rules.find(v=>v.id===p.rule)!;
    const matches=index.get(identity(p))??[];
    const row=matches[0];
    const relevant=p.relevant?.verified===true && nonempty(p.relevant.anchor) && nonempty(p.rationale) ? p.relevant.value : undefined;
    const conflict=matches.length>1 || (relevant===false && matches.some(m=>m.disposition==='omitted'));
    const resolved=matches.length===1 && row.verified===true && nonempty(row.anchor) && nonempty(row.rationale) && ['considered','excluded','omitted'].includes(row.disposition);
    const facts:Context['facts']={};
    for(const guard of Object.keys(r.when)) facts[guard]=ctx.facts[guard];
    if(relevant===true && resolved && !conflict) facts[r.need[0]]={value:row.disposition!=='omitted',anchor:row.anchor,verified:true};
    const result=preview(p.rule,{...ctx,complete,facts});
    const needsEvidence='missingEvidence' in result;
    const excluded=relevant===false && !conflict && needsEvidence;
    const state=excluded?'NOT_APPLICABLE':result.state;
    const reason=excluded?'经核实不适用该应查项':state!=='UNKNOWN'||!complete||!needsEvidence?result.reason:
      conflict?'匹配冲突，需裁决':relevant===undefined?'适用性或理由待核':!matches.length?'未匹配，补查受控附件':'记录、理由或锚点待核';
    return {...result,state,reason,fields:excluded?[]:result.fields,expected:p,matches};
  });
  const count=(s:string)=>rows.filter(x=>x.state===s).length;
  const counts={pass:count('PASS'),fail:count('FAIL'),unknown:count('UNKNOWN'),excluded:count('NOT_APPLICABLE')};
  const state=!complete?'UNKNOWN':counts.fail?'FAIL':counts.unknown?'UNKNOWN':counts.pass?'PASS':'NOT_APPLICABLE';
  return {state,counts,issues,rows,inventory,previewOnly:true,limit:'仅限已审定应查清单的识别覆盖，不评价显著性、控制有效性或CCP'};
}
