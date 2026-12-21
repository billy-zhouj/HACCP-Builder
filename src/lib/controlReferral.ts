export type ReviewLine={hazard:string;assessment:string[];basis:string;measure:string;classification:string};
export function refer(r:ReviewLine){
 const reasons:string[]=[];
 if(!r.hazard.trim())return {flag:null,reasons:['缺危害原文']};
 if(/\bnone(?: identified)?[.\s]*$|(?:^|[:：\s])无[。\s]*$/i.test(r.hazard))return {flag:false,noInheritance:true,reasons:['本行未列危害，不继承共享措施；完整性另查']};
 if(/foreign material|异物/i.test(r.hazard)&&/growth|增殖/i.test(r.basis)&&!/foreign material|异物|inspection|检查/i.test(r.basis))reasons.push('异物与增殖理由可能错配，核对原始分栏');
 if(/后续|后道|下道|later (?:process )?steps?|downstream/i.test(r.basis+' '+r.measure))reasons.push('定位后续控制，核实路线与评价前提，不推定失控');
 if(/^(no|否)$/i.test(r.assessment[r.assessment.length-1]?.trim()??'')&&/^(?:yes|是|ccp(?:\s*[-#]?\d+[bcp]?)?|\d+[bcp])$/i.test(r.classification.trim()))reasons.push('非显著或发生可能性否与控制点标识并列，核对表间对应');
 if(!reasons.length&&(!r.basis.trim()||!r.assessment.some(x=>x.trim())))return {flag:null,reasons:['判断或理由不完整，待补证']};
 return {flag:reasons.length>0,reasons};
}
