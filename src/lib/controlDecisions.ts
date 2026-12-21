// Internal conservative screening policy, not a statutory scoring table.
export type Fact={key:string;value:boolean;verified:boolean;anchor:string;reason:string};
type State='UNKNOWN'|'PASS'|'FAIL';
function facts(rows:Fact[],keys:string[]){
 const valid=rows.filter(e=>keys.includes(e.key)&&e.verified&&e.anchor.trim()&&e.reason.trim());
 const values=(key:string)=>new Set(valid.filter(e=>e.key===key).map(e=>e.value));
 const missing=keys.filter(k=>!values(k).size),conflict=keys.filter(k=>values(k).size>1);
 return {anchors:valid.map(e=>e.anchor),missing,conflict,yes:(k:string)=>values(k).has(true)};
}
export const classKeys=['specific','essential','failureReviewed','timely','criticalBoundary','operationalCriterion','laterSufficient'];
export function classDecision(rows:Fact[],kind:string){
 const {yes,missing,conflict,anchors}=facts(rows,classKeys);
 const result=(candidate:string,reason:string)=>({key:'classDecision',candidate,state:(candidate===kind?'PASS':'UNKNOWN') as State,reason,anchors,missing,conflict});
 if(missing.length||conflict.length||!yes('failureReviewed'))return result('MANUAL','核查失效后果、可监控性和后续控制');
 if(!yes('specific')&&!yes('essential')&&!yes('criticalBoundary')&&!yes('operationalCriterion'))return result('PRP','基础卫生条件，另核实依赖');
 if(!yes('specific')||!yes('timely'))return result('MANUAL','专属性或及时识别偏离能力不足');
 if(yes('essential')&&!yes('laterSufficient')&&yes('criticalBoundary'))return result('CCP','必要步骤且有关键界限，无充分后续替代');
 if(!yes('essential')||yes('laterSufficient'))return result('MANUAL','先核实必要性与后续替代控制的分工');
 if(yes('operationalCriterion')&&!yes('criticalBoundary'))return result('OPRP','专项控制具行动准则，按采用的管理体系复核');
 return result('MANUAL','需裁决组合分工与分类依据');
}
export const riskKeys=['serious','foreseeable','vulnerable','exposure','baselineIndependent','populationReviewed'];
export function riskDecision(rows:Fact[],declared?:boolean){
 const {yes,missing,conflict,anchors}=facts(rows,riskKeys);
 const result=(state:State,reason:string,candidate?:boolean)=>({key:'riskDecision',state,reason,candidate,anchors,missing,conflict});
 if(conflict.length)return result('UNKNOWN','独立风险事实冲突：'+conflict.join(','));
 if(!missing.includes('baselineIndependent')&&!yes('baselineIndependent'))return result('FAIL','以现有控制后的残余风险代替独立评价，需重新分析');
 if(missing.length)return result('UNKNOWN','缺少独立事实：'+missing.join(','));
 if(!yes('populationReviewed'))return result('UNKNOWN','未核实预期用途和敏感人群');
 if(yes('vulnerable')&&!yes('serious'))return result('UNKNOWN','敏感人群不能替代后果评价，需单独核实该人群的严重性');
 const high=yes('serious');
 const candidate=high&&yes('foreseeable')&&yes('exposure')?true:!high&&!yes('foreseeable')&&!yes('exposure')?false:undefined;
 if(candidate===undefined)return result('UNKNOWN','混合情形：复核暴露、后果与发生依据，不自动排除');
 return result(declared===candidate?'PASS':'UNKNOWN',declared===candidate?'独立风险筛查与复核结论一致':'独立筛查与复核结论待核对',candidate);
}
