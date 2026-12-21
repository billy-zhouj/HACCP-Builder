import {readFileSync} from 'node:fs';
import {sampleFacts} from './controlFacts';
import {replay} from './replay';
import {gradeMatrix} from './gradeControl';
import {refer} from '../../src/lib/controlReferral';
// Document findings only. LINK is not a validation result. No inference of actual execution.
type Verdict='CONFLICT'|'MISMATCH'|'LINK'|'SHARED'|'EVIDENCE'|'DEFENSE'|'QUALITY';
type Entry=[number,Verdict,number[],string,string];
const feed:[number,string][]=[[224,'鱼油'],[242,'卵磷脂'],[248,'大豆油'],[254,'大豆提取物'],[266,'VE'],[272,'VD'],[278,'碳酸钙'],[284,'乳酸锌'],[290,'乳酸亚铁'],[296,'可可壳色素'],[302,'二氧化钛']];
const entries:Record<string,Entry[]>={
 FSIS05:[[775,'CONFLICT',[771,890],'发生可能性列为否，但同一接收步骤列入2P且有异物历史；不是单纯编号误读','核对判断前提、表间修订和2P选择记录，不能据此认定现场失控']],
 AFDO01:[
 [112,'LINK',[127],'后续控制在分析表有对应，接收非CCP不构成缺陷','核实蔬菜、香辛料是否都经过对应步骤及原料风险依据'],
 [113,'SHARED',[112,127],'共享理由中后道针对菌体，另有供方控制毒素的独立表述','拆分理由，按原料核实毒素规格与供方证据，不把后道作用转给毒素'],
 [124,'LINK',[127],'卫生预防与后道控制分工可解释','核对原辅料加入位置及后续再污染预防'],
 [126,'SHARED',[124],'同栏另有剔除破损罐的规定，撤回后道处理异物的推断','核实玻璃以外异物及破损处置范围']],
 AFDO04:[
 [79,'LINK',[97,133],'原肉后续烹制有对应，不以接收非CCP否定控制','核对不同肉种及适用危害的覆盖'],
 [90,'MISMATCH',[88,89,130],'共享理由侧重增殖与交叉污染，未解释干料异物如何阻断','查包装完好性、防护及异常处置条款，补充本行理由'],
 [94,'LINK',[97],'腌制卫生预防与后续烹制分开描述','核对腌制期间控制与流程覆盖']],
 AFDO06:[[85,'EVIDENCE',[97,100],'后续加工及冷藏不自动证明接收前增殖已受控','查到货历史与偏离处置，区分带入与增殖']],
 CN02:[
 [340,'EVIDENCE',[403,405],'CCP1列生物危害而限值以水分和化学指标为主，CCP3另有生物控制','明确水分指标适用目标和两个控制点分工'],
 [344,'EVIDENCE',[340,405],'同类危害在不同物料显著性不同，不能仅因后道存在即排除','按物料补发生依据并核对后道覆盖'],
 [356,'LINK',[405],'卫生预防与后道CCP3存在文本关联','核实预处理后全部路径和卫生执行证据'],
 [358,'MISMATCH',[405],'杀菌不能作为去除泥沙、果核的依据；不否定其他PRP','核实挑选、清理或分离及其记录，删除无关依赖']],
 CN03:[
 ...feed.map(([n,name]):Entry=>[n,'LINK',[326,434],`${name}所指配液过滤有操作准则，非本步CCP可解释`,`核对${name}是否过滤前投入、无旁路、目标异物与滤布适配及完好记录`]),
 [228,'LINK',[321,378],'溶胶环节有微生物残留控制项','确认目标危害定义与明胶适用性，不能用微生物总称替代'],
 [230,'LINK',[323,433],'明胶对应溶胶过滤而非配液过滤','核实溶胶滤布完整性及异物截留依据'],
 [231,'EVIDENCE',[378],'储存期增殖与溶胶处理残留不是同一评价终点','核实储存控制、偏离处置及后续适用范围'],
 [236,'LINK',[323,433],'甘油行指向溶胶过滤，已有对应控制项','核实甘油实际加入顺序和过滤覆盖'],
 [318,'EVIDENCE',[324,378],'原辅料处理泛指溶胶，但另有配液路径','分别核实两条投料路径，不跨路径继承'],
 [320,'EVIDENCE',[433,434],'控制掺杂程度没有可执行判据，且只引用溶胶','按两条支路分配过滤控制并核查处理阶段预防']],
 CN04:[
 [273,'EVIDENCE',[345,431,432],'鲜叶与碾茶并列，不能推定都经过蒸青','分别核实外购碾茶、鲜叶路径及后道适用性'],
 [275,'EVIDENCE',[359,380,387],'复合异物未逐类对应除杂能力','分列砂石、金属、毛发与塑料并核对两条路线'],
 [282,'EVIDENCE',[394],'有验收措施但无低风险理由','补包材完整性、碎片来源及历史验收依据'],
 [287,'EVIDENCE',[273,431],'贮青与接收描述近似，严重性变化未解释','补充危害对象、贮存期风险及评分前提'],
 [296,'EVIDENCE',[359,380,387],'切叶列非金属异物，同时提及设备碎屑','分解材质，核对色选和筛分的实际能力'],
 [299,'DEFENSE',[355,362],'切叶蓄意污染标有但无依据，转食品防护','查切叶接触权限与防护评估引用'],
 [303,'EVIDENCE',[296,380,387],'杀青前后同类异物后果评分变化未说明','核实异物属性变化和分离措施，不用金探替代全部除杂'],
 [315,'LINK',[329,432],'初烘后有复烘和出料水分控制，不代表可逆转既有霉变','核实中间等待与异常批次处置'],
 [317,'EVIDENCE',[380,387],'初烘异物含毛发与塑料，金探仅覆盖金属部分','核实筛分和非金属预防证据'],
 [324,'EVIDENCE',[338,359,380],'梗叶分离与茎叶分离名称相近，不宜合并','核对设备编号及本段至除杂工序的路线'],
 [329,'MISMATCH',[432],'后续灭菌不能替代水分控制或逆转已经发生的霉变','保留烘干控制，区分超水分、霉变与另需评价的化学危害'],
 [331,'EVIDENCE',[380,387],'复烘设备可能重新引入异物','核实复烘后筛分覆盖及非金属异物检查'],
 [338,'EVIDENCE',[324,359,380],'茎叶分离后控制组合未按异物类别分工','核实本段后续分离及旁路'],
 [352,'EVIDENCE',[359,380,387],'碎切后引用色选但色选物理危害行缺理由','补碎切设备完整性及色选适用性证据'],
 [355,'DEFENSE',[299,362],'碎切蓄意污染标有但未解释','查碎切区域防护评估及权限记录'],
 [359,'EVIDENCE',[352,380],'上游依赖色选，本行物理危害未列理由及措施','核对色选是控制点还是引入点，补目标异物和验证记录'],
 [362,'DEFENSE',[299,355],'色选蓄意污染标有但未解释','查色选设备接触和防护评估'],
 [372,'QUALITY',[],'仅描述色泽劣变，未明确食品安全危害','先归质量问题，有具体有害物证据再评价'],
 [373,'EVIDENCE',[387,441,442,443],'金探覆盖常用测试材料不等于覆盖所有磨具碎屑','核实不锈钢及碳化钨适配、识别与剔除闭环']]
};
export function rulings(samples=sampleFacts()){
 const result=samples.flatMap(s=>{
  const lines=readFileSync(s.file,'utf8').split(/\r?\n/);
  return s.rows.flatMap(r=>{
   if(r.status==='MANUAL')return [];
   const flag=refer(r).flag;if(flag===false)return [];
   const matches=entries[s.id]?.filter(e=>e[0]===r.line)??[];
   if(matches.length!==1)throw Error(`${s.id}:${r.line}`);
   const [line,verdict,links,reason,request]=matches[0];
   const processLines=s.id!=='CN04'?[]:line===373?[259,421]:[275,296,303,317,324,331,338,352,359].includes(line)?[239,251,257,259]:[];
   const related=[...links,...processLines].map(at=>{if(!lines[at-1]?.trim())throw Error(`${s.id}:${at}`);return {at,raw:lines[at-1]};});
   return [{id:s.id,hash:s.hash,line,flag,raw:r.raw,related,verdict,reason,request,approval:'PENDING',blindEligible:false}];
  });
 });
 if(result.length!==Object.values(entries).flat().length)throw Error('review set changed');return result;
}
if(/controlRulings\.ts$/.test(process.argv[1]||'')){
 const arg=process.argv[2],rows=rulings();
 console.log(JSON.stringify(arg==='--grades'?replay(gradeMatrix):arg?rows.filter(r=>r.id===arg):rows,null,2));
}
