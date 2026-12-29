import {z} from 'zod';

export const scopeOptions={
  market:['销售市场','中国境内','美国市场','中国境内及美国市场','其他市场'],
  activity:['实际活动','生产加工','包装','仓储','多种活动'],
  regime:['拟核对的法规标准体系','GB','CXC','FDA','FSIS','分别核查 FDA 和 FSIS','FDA123','FDA120','FSIS417','ALL'],
  exemption:['豁免或特殊规定','拟适用','未发现','待核实']
} as const;

// Friendly display labels while keeping stored enum values compact and backward-compatible.
const regimeLabels:Record<string,string>={
  GB:'中国国标体系（GB 14881-2025 等，含 Codex 方法对标）',
  CXC:'国际食品法典 Codex（CXC 1-1969 方法对标）',
  FDA:'美国 FDA 预防性控制（21 CFR Part 117）',
  FSIS:'美国 FSIS 监管（9 CFR Part 416/417）',
  '分别核查 FDA 和 FSIS':'美国 FDA 与 FSIS 分别核查（按产品与活动区分）',
  FDA123:'美国水产品 HACCP（21 CFR Part 123）',
  FDA120:'美国果汁 HACCP（21 CFR Part 120）',
  FSIS417:'美国 FSIS 肉禽 HACCP（9 CFR Part 417）',
  ALL:'全部内置体系并行核对（GB + Codex + FDA + FSIS 及 123/120/417 专项）',
};
export function scopeOptionLabel(key:keyof typeof scopeOptions,value:string){
  return key==='regime'?(regimeLabels[value]??value):value;
}

export const scopeSchema=z.object({
  market:z.enum(['','中国境内','美国市场','中国境内及美国市场','其他市场']),
  activity:z.enum(['','生产加工','包装','仓储','多种活动']),
  regime:z.enum(['','GB','CXC','FDA','FSIS','分别核查 FDA 和 FSIS','FDA123','FDA120','FSIS417','ALL']),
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
  // Explicit regulatory-system focus: supports non-US GB / Codex scope and cross-system checks.
  // US-only regimes still never apply to a China-only market (legal applicability boundary).
  if(s.regime==='CXC'){ if(ids.includes('GB')) reasons.push('已指定仅按 Codex 方法对标筛选，中国国标 GB 不纳入本轮筛选，需另行核对'); ids.splice(0,ids.length,'CXC'); }
  else if(s.regime==='GB'){ if(!ids.includes('GB')) ids.push('GB'); if(us) reasons.push('已选中国国标体系作为核对重点，仅作对标参考，不替代美国法规要求'); }
  else if(s.regime==='ALL'){
    for(const code of ['GB','FDA','FSIS']) if(!ids.includes(code)) ids.push(code);
    reasons.push('已选全部内置体系并行核对：各法规按各自适用范围分别核对，条款不能相互替代');
  }else if(s.regime==='FDA123'||s.regime==='FDA120'||s.regime==='FSIS417'){
    reasons.push(`已指定专项法规核对（${s.regime==='FDA123'?'21 CFR Part 123 水产品 HACCP':s.regime==='FDA120'?'21 CFR Part 120 果汁 HACCP':'9 CFR Part 417 肉禽 HACCP'}），专项条款核对清单在危害分析页法规核对结果中单独列出`);
    if(!us) reasons.push('当前销售市场不含美国，所选专项美国法规仅作显式对标/专项核对，法定适用性须另行确认');
  }else if(!us&&(s.regime==='FDA'||s.regime==='FSIS'||s.regime==='分别核查 FDA 和 FSIS')){
    reasons.push('当前销售市场不含美国，所选美国监管体系仅作线索不套用为境内/当地法规；如需按 FDA/FSIS 核对请将销售市场设含美国或选全部内置体系');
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
