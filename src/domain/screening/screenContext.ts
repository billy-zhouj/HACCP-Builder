import {z} from 'zod';

export const scopeOptions={
  market:['销售市场','中国境内','美国市场','中国境内及美国市场','其他市场'],
  activity:['实际活动','生产加工','包装','仓储','多种活动'],
  regime:['拟核对的美国监管范围','FDA','FSIS','分别核查 FDA 和 FSIS'],
  exemption:['豁免或特殊规定','拟适用','未发现','待核实']
} as const;
export const scopeSchema=z.object({
  market:z.enum(['','中国境内','美国市场','中国境内及美国市场','其他市场']),
  activity:z.enum(['','生产加工','包装','仓储','多种活动']),
  regime:z.enum(['','FDA','FSIS','分别核查 FDA 和 FSIS']),
  exemption:z.enum(['','拟适用','未发现','待核实']),
  asOf:z.union([z.literal(''),z.string().date()]),basis:z.string().max(1000)
}).partial().strict();
export type ScreenScope=z.infer<typeof scopeSchema>;
export function scopeHints(raw:unknown){
  const parsed=scopeSchema.safeParse(raw);
  const s=parsed.success?parsed.data:{};
  const reasons:string[]=[];
  const us=s.market?.includes('美国市场');
  const ids=['CXC'];
  if(!s.market) reasons.push('销售市场未填写，请在企业概况中补充');
  if(s.market==='其他市场') reasons.push('当前索引未覆盖该市场，请另核当地要求');
  if(s.market?.includes('中国境内')) ids.push('GB');
  if(us){
    if(!s.regime) reasons.push('待区分 FDA 与 FSIS 适用活动');
    if(s.regime==='FDA'||s.regime==='分别核查 FDA 和 FSIS') ids.push('FDA');
    if(s.regime==='FSIS'||s.regime==='分别核查 FDA 和 FSIS') ids.push('FSIS');
  }
  if(!s.activity) reasons.push('实际活动待补充');
  if(s.activity==='生产加工')reasons.push('逐项核实本产品加工环节、外包及特殊品类适用条件');
  if(s.activity==='仓储')reasons.push('区分密封包装储存与暴露操作，核对温控责任');
  if(s.activity==='包装')reasons.push('核对分装接触、标签责任及是否改变产品状态');
  if(s.basis?.trim())reasons.push('企业填报依据（待核）：'+s.basis.trim());
  if(s.activity==='多种活动'||s.regime==='分别核查 FDA 和 FSIS') reasons.push('按产品和活动分别核定，不能将同一范围套用到所有产品');
  if(s.activity==='仓储'||s.activity==='包装') reasons.push('核对是否仅涉及包装或仓储及对应特殊规定');
  if(s.exemption!=='未发现') reasons.push('核对豁免条件及仍适用的义务');
  if(!s.basis?.trim()) reasons.push('缺少范围判断依据');
  if(!s.asOf) reasons.push('评价日期待补充');
  return {ids,s,reason:[...reasons,'仅筛选核查方向，不认定法规适用、豁免或符合性。'].join('；')};
}

const procedureKeys=new Map<string,string[]>([
  ['收货（原料接收）',['vendor_qualification']],['清洗/漂洗',['ssop_01_water','ssop_06_chemicals']],
  ['切割/切片',['sanitation','ssop_05_foreign_material']],['包装',['ssop_03_cross_contamination','ssop_05_foreign_material']],
  ['混合/调配',['sanitation','ssop_03_cross_contamination']],['过敏原转产/返工',['sanitation','ssop_03_cross_contamination']]
]);
export type Procedure={templateKey:string;title:string;isCustom:boolean};
export function processHints(names:(string|undefined)[],i:number,use:string|null|undefined,sops:Procedure[]){
  const result:string[]=[];
  const name=names[i];
  if(!name)return result;
  const thermal=['加热/热处理','蒸制','油炸'];
  const earlier=names.slice(0,i).some(n=>n&&thermal.includes(n));
  const later=names.slice(i+1).some(n=>n&&thermal.includes(n));
  if(['包装','混合/调配','切割/切片','冷却','灌装'].includes(name)&&earlier){
    result.push('流程前方列有热加工，请核对是否同一路线及处理后暴露、再污染风险；不推定处理有效。');
    if(name==='混合/调配')result.push('核实处理后添加的配料及其投料顺序，不能沿用处理前的控制结论。');
  }
  if(['即食','即食食品','开袋即食','直接食用','无需进一步加工','ready-to-eat','rte'].includes(use?.trim().toLowerCase()??'')) result.push('标明即食，核实食用前是否还有有效控制，不依赖消费者再次加热。');
  else if(use?.trim()&&!['非即食','需烹饪后食用'].includes(use.trim())) result.push('预期用途待分类，核实是否可直接食用。');
  if(later)result.push('后续列有热加工，需核实同路线、适用危害及有效性，不自动降低显著性。');
  const keys=procedureKeys.get(name);
  if(keys){
    const matches=sops.filter(x=>keys.includes(x.templateKey));
    result.push((matches.length?'相关程序线索：'+matches.map(x=>x.title+(x.isCustom?'（自定义）':'（模板）')).join('、'):'未匹配模板编号，请另查自定程序和受控引用')+'；核对适用范围、执行记录与效果验证，文件存在不证明有效。');
  }
  return result;
}
