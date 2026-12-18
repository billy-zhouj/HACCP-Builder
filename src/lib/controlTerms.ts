// A measure describes an activity, not its HACCP management class.
const rows=[
 ['SUPPLIER','采购','供应商准入','supplier approval','供方批准'],
 ['RECEIVE','采购','进货验收','receiving inspection','来料验收'],
 ['WATER','公用设施','用水质量控制','water quality control','水质管理'],
 ['ZONE','隔离','卫生分区','hygienic zoning','分区管理'],
 ['TOOLS','隔离','工器具专用','dedicated utensils','专用工具'],
 ['HAND','卫生','手部卫生','hand hygiene','洗手'],
 ['CLEAN','卫生','接触面清洁','contact surface cleaning','清洁','清洗'],
 ['SANITIZE','卫生','接触面消毒','surface disinfection','消毒'],
 ['CHANGEOVER','过敏原','过敏原换线清洁','allergen changeover cleaning','清洗','清洁'],
 ['SEPARATE','过敏原','过敏原分隔','allergen segregation','致敏物质分隔'],
 ['REWORK','过敏原','返工配方相容性核对','rework compatibility check'],
 ['LABEL','标识','配方与过敏原声明核对','allergen declaration review','过敏原标签审核','标签核对'],
 ['PACK_LABEL','标识','上线标签版本核对','label version check','标签核对'],
 ['MAINTAIN','异物','设备完整性检查','equipment integrity check'],
 ['BRITTLE','异物','易碎品管理','brittle material control','玻璃管理'],
 ['UNPACK','异物','拆包防异物','unpacking control'],
 ['SIEVE','异物','筛分','sieving','过筛'],
 ['MAGNET','异物','磁选','magnetic separation'],
 ['METAL','异物','金属检测','metal detection','金检'],
 ['XRAY','异物','X射线检测','x-ray inspection','X光检测'],
 ['REJECT','异物','异常品剔除','reject diversion','剔除'],
 ['DOSE','化学品','配料称量复核','ingredient weighing check'],
 ['CHEM_STORE','化学品','化学品分储','chemical segregation'],
 ['RINSE','化学品','清洗残留控制','cleaning residue control'],
 ['PACK_SPEC','包装','接触材料适用性审核','packaging suitability review'],
 ['CHILL','过程','冷链管理','cold chain control','冷链控制'],
 ['HEAT','过程','热处理','heat treatment'],
 ['HOLD','放行','隔离待判','lot hold','批次冻结']
] as const;
export type ControlCode=typeof rows[number][0];
export const controlTerms=rows.map(([code,group,name,en,...aliases])=>({code,group,name,en,aliases}));
const normalize=(s:string)=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export function resolveControl(raw:string){
 const ids=controlTerms.filter(t=>[t.code,t.name,t.en,...t.aliases].some(v=>normalize(v)===normalize(raw))).map(t=>t.code);
 return {raw,ids,status:ids.length===1?'EXACT':ids.length?'AMBIGUOUS':'UNKNOWN'};
}
