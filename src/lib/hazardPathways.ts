// Platform review vocabulary, not regulatory codes or evidence of occurrence.
export const pathwayVersion='M0B-HP-1.0';
export const pathwayGroups={
 input:'原辅料带入',environment:'环境来源污染',cross:'交叉污染',process:'加工引入',
 survival:'微生物存活',growth:'微生物增殖',toxin:'毒素形成',chemical:'化学残留或产生',
 foreign:'异物混入',allergen:'过敏原管理'
} as const;
type Group=keyof typeof pathwayGroups;
type Axis='来源'|'转移'|'变化'|'标识'|'核查条件';
const data=[
 ['input.raw','原料带入','来源','核对原料规格与接收记录','原料携带','原料带入真菌毒素','生肉禽原料带入'],
 ['input.untreated','未经降低处理的原料带入','来源','核对供应商处理证明，缺证不代表未经处理'],
 ['input.after','处理后添加配料带入','来源','核对配方及投料顺序','处理后配料带入'],
 ['environment.site','生产环境污染','来源','核对环境监测及现场调查','环境来源污染'],
 ['environment.after','处理后环境再污染','转移','核对处理后暴露环节和环境记录'],
 ['cross.food','食品间交叉污染','转移','核对物料流向和隔离记录','生熟交叉污染'],
 ['cross.tool','工器具交叉污染','转移','核对器具分区与清洁记录'],
 ['cross.person','人员交叉污染','转移','核对人员流向和卫生记录'],
 ['process.medium','加工介质引入','来源','核对水、冰及蒸汽用途与质量证明'],
 ['process.rework','返工料引入','来源','核对返工批次和投料记录'],
 ['process.reentry','处理后再次引入','转移','核对处理后工序，不能推断具体来源','处理后再污染'],
 ['survival.general','微生物存活','变化','核对处理有效性证据，不等同于再次引入','致病菌存活','survival'],
 ['growth.general','微生物增殖','变化','核对过程监控与偏差评价，不能由检出推定','微生物生长','致病菌增殖','microbial growth'],
 ['toxin.formation','毒素形成','变化','区分过程形成与原料已携带','产生毒素','toxin formation'],
 ['chemical.residue','化学物质残留','来源','核对检测项目和物质来源','化学残留'],
 ['chemical.cleaner','清洗消毒剂残留','来源','核对清洗验收记录'],
 ['chemical.formed','加工生成化学物质','变化','核对加工依据与检测报告','加工产生化学物质'],
 ['chemical.excess','超量添加','变化','核对配方、称量及适用限量','过量添加'],
 ['chemical.migration','包装材料迁移','转移','核对接触材料符合性和使用条件'],
 ['foreign.contact','加工设备金属接触','核查条件','接触不是脱落或混入的证据'],
 ['foreign.machine','设备部件脱落混入','转移','核对设备完整性及异物调查'],
 ['foreign.pack','包装碎片混入','转移','核对包材和包装完整性'],
 ['foreign.breakage','玻璃破损混入','转移','核对破损处置和批次隔离记录'],
 ['allergen.contact','过敏原交叉接触','转移','核对共线、换产和清洁验证','致敏物质交叉接触','allergen cross-contact'],
 ['allergen.omission','过敏原漏标','标识','核对配方与标签声明，不推定交叉接触','过敏原标签遗漏','过敏原未声明'],
 ['allergen.wrongLabel','过敏原相关标签错用','标识','核对包装版本与批次记录']
] as const satisfies readonly (readonly [`${Group}.${string}`,string,Axis,string,...string[]])[];
export type PathwayId=typeof data[number][0];
const normalize=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export const pathways=Object.freeze(data.map(([id,name,axis,check,...aliases])=>Object.freeze({
 id,name,axis,check,group:id.split('.')[0] as Group,aliases:Object.freeze(aliases)
})));
const lookup=new Map<string,typeof pathways[number]>();
for(const item of pathways)for(const word of [item.id,item.name,...item.aliases]){
 const key=normalize(word);if(!key||lookup.has(key))throw Error(`Duplicate pathway: ${word}`);
 lookup.set(key,item);
}
// Only classify a standalone field. Never extract assertions from free text.
export function resolvePathway(original:string){
 const term=lookup.get(normalize(original));
 return {original,term,pathwayVersion,previewOnly:true,status:term?'REVIEW':
 ['污染','交叉污染','再污染','异物混入','过敏原','加工引入'].includes(normalize(original))?'NEED_FACTS':'UNKNOWN'} as const;
}
export function bindPathway(original:string){
 const {term}=resolvePathway(original);if(!term)throw Error(`Unmapped pathway: ${original}`);
 return {pathwayId:term.id,pathwayVersion,pathwayAxis:term.axis};
}
