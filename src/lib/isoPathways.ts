import type {PathwayId} from './hazardPathways';
export const isoCommon={title:'ISO 22002-100:2025',file:'guide-ISO22002-100-2025.pdf',originalName:'iso_22002-100_2025en.pdf',sha256:'0f65dec3e373993bd5b6e4fa77489ad96589c43976963283a46bec3f33bcb7a5'} as const;
const common:Partial<Record<PathwayId,{clause:string;pdf:number;scope:string}>>={
 'environment.site':{clause:'13.1',pdf:18,scope:'工作环境清洁方案文件'},
 'cross.food':{clause:'5.4',pdf:11,scope:'储存区域分隔管理'},
 'cross.tool':{clause:'9.1.1',pdf:15,scope:'设备和用具的卫生设计'},
 'process.medium':{clause:'6.2',pdf:11,scope:'用水、冰和蒸汽的质量准则与监测'},
 'chemical.residue':{clause:'5.4',pdf:11,scope:'化学品储存管理，不证明残留合格'},
 'chemical.cleaner':{clause:'13.2',pdf:18,scope:'清洁剂与工具的适用性、标识及使用管理'},
 'foreign.machine':{clause:'9.1.2 c)',pdf:16,scope:'设备检查与故障处置，不推定部件脱落'},
 'allergen.contact':{clause:'12',pdf:18,scope:'交叉污染管理总则，含过敏原'}
};
export function jointReview(id:PathwayId,manufacturingOK:boolean,commonOK:boolean){
 const item=common[id];
 return {previewOnly:true,part1:isoPathway(id,manufacturingOK),part100:!item?{status:'NO_MAPPING'}:commonOK?{status:'REVIEW',...item}:{status:'NEED_SOURCE'},
 status:!manufacturingOK||!commonOK?'NEED_SOURCE':item&&links[id]?'REVIEW':'NO_JOINT_MAPPING'};
}
export const isoManufacturing={
 title:'ISO 22002-1:2025',file:'guide-ISO22002-1-2025.pdf',originalName:'iso_22002-1_2025en.pdf',
 sha256:'fae8dad7e8cad4a81e257c2270b991b2b42501dbea3d4331c54e2b0ebb1aa1b5',
 dependency:isoCommon,purpose:'PRP_REVIEW',previewOnly:true
} as const;
// Scope of documentary support only. No finding or applicability follows from a link.
type Link={level:'DIRECT'|'LIMITED'|'PARTIAL';clause:string;pdf:number[];scope:string};
const links:Partial<Record<PathwayId,Link>>={
 'environment.site':{level:'DIRECT',clause:'12.2',pdf:[9,10],scope:'仅微生物交叉污染分区管理，不代表完整环境监测要求'},
 'cross.food':{level:'DIRECT',clause:'12.2 a)',pdf:[9],scope:'分区计划考虑原料与成品或即食产品分隔'},
 'cross.tool':{level:'DIRECT',clause:'12.2 d)',pdf:[10],scope:'分区计划考虑工器具管理，非一律要求专用'},
 'cross.person':{level:'DIRECT',clause:'12.2 c), d)',pdf:[9,10],scope:'分区计划考虑人员准入与流向'},
 'process.medium':{level:'DIRECT',clause:'6.2',pdf:[7],scope:'水、冰及蒸汽按用途核对质量规格'},
 'process.rework':{level:'DIRECT',clause:'17.1–17.3',pdf:[12,13],scope:'涉及返工时核查标识、追溯及使用规定'},
 'process.reentry':{level:'PARTIAL',clause:'12.2',pdf:[9,10],scope:'分区管理依据，不证明具体处理后事件'},
 'chemical.residue':{level:'PARTIAL',clause:'12.5',pdf:[11],scope:'厂内化学污染管理，不能替代残留限量'},
 'chemical.cleaner':{level:'PARTIAL',clause:'12.5, 13.3',pdf:[11],scope:'清洗剂管理与检查，不提供残留合格限值'},
 'foreign.machine':{level:'PARTIAL',clause:'12.4',pdf:[10],scope:'物理污染防控，注中举例不等于设备脱落事实'},
 'foreign.pack':{level:'LIMITED',clause:'17.3',pdf:[13],scope:'限拆除已灌装或包裹产品包装的返工作业'},
 'foreign.breakage':{level:'DIRECT',clause:'12.4',pdf:[10],scope:'使用易碎材料时检查与破损处置；建议避免使用不等于禁用'},
 'allergen.contact':{level:'DIRECT',clause:'12.3',pdf:[10],scope:'按适用性核查非预期交叉接触防护'},
 'allergen.omission':{level:'DIRECT',clause:'12.3',pdf:[10],scope:'配方过敏原需声明；潜在交叉接触另评估标示必要性；区分消费品和再加工产品'},
 'allergen.wrongLabel':{level:'PARTIAL',clause:'12.3',pdf:[10],scope:'声明要求不等于具体换版防错要求'}
};
export function isoPathway(id:PathwayId,intact:boolean){
 const link=links[id];
 if(!link)return {status:'NO_MAPPING',previewOnly:true} as const;
 if(!intact)return {status:'NEED_SOURCE',previewOnly:true} as const;
 return {status:'REVIEW',previewOnly:true,...link,pdf:[...link.pdf]} as const;
}
