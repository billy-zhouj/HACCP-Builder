import {auditMatrix} from './controlAudit';
// Grade the textual link, not the performance of the measure or legal applicability.
export function gradeMatrix(){return auditMatrix().map(r=>{
 const {code:c,pathway:p,hazard:h}=r;
 function grade(){
  if(!r.principle.length)return ['INSUFFICIENT','无原文锚点'];
  if(c==='RINSE'||c==='PACK_SPEC')return ['INSUFFICIENT','防污染或包装安全总则没有直接说明漂洗残留或迁移评价方法'];
  if(c==='HOLD')return ['INDIRECT','处置原则不证明隔离可替代危害识别'];
  if(c==='PACK_LABEL')return ['INDIRECT','标签合规义务与上线版本核对不是同一命题'];
  if(c==='UNPACK')return ['CONDITIONAL','仅在返工拆包场景有对应条文'];
  if(p==='input.raw')return ['INDIRECT','供方或验收原则与危害举例分属不同证据，缺物料特异关联'];
  if(p==='process.medium')return ['DIRECT','水质准则直接列明微生物及化学维度，仅限用水'];
  if(p==='process.rework'||p.startsWith('allergen.')){
   if(c==='SEPARATE')return ['CONDITIONAL','分隔为可选防交叉接触手段，核实暴露点'];
   if(h!=='chem.allergen')return ['CONDITIONAL','需确认具体成分、衍生物和目标市场适用性'];
   return ['DIRECT','条文明确列出相应声明、换线清洁、专用器具或返工相容原则'];
  }
  if(c==='BRITTLE')return ['DIRECT','易碎物条文明确包括玻璃及破损记录'];
  if(h==='phys.glass'&&c==='XRAY')return ['INSUFFICIENT','通用异物探测示例不足以证明玻璃与设备适配'];
  if(c==='REJECT')return ['INDIRECT','仅有通用剔除装置示例，缺目标识别与处置联动'];
  if(c==='MAINTAIN')return ['INDIRECT','维护总则未直接规定特定磨损或脱落控制'];
  if(p==='foreign.machine')return ['CONDITIONAL','须证明设备适配实际异物材质、尺寸及产品工况'];
  if(c==='DOSE')return ['CONDITIONAL','FSIS配方核对以产品及受限制成分适用性为前提'];
  if(c==='CHEM_STORE')return ['DIRECT','化学品分开存放有明确要求，不延伸至使用残留'];
  if(c==='CHILL'||c==='HEAT')return ['CONDITIONAL','工艺原则需要产品特定的控制目标、适用性与确认资料'];
  if(p==='cross.food'&&c==='ZONE'||p==='cross.tool'&&c==='TOOLS'||p==='cross.person'&&c==='HAND')return ['DIRECT','条文直接描述相应分隔、专用工具或手卫生要求'];
  if(c==='ZONE'||c==='CLEAN'||c==='SANITIZE')return ['CONDITIONAL','核实实际接触点、区划、工序位置及卫生方法的适用前提'];
  throw Error([h,p,c].join('/'));
 }
 const [gradeLevel,rationale]=grade();
 return {...r,gradeLevel,rationale,validated:false};
});}
