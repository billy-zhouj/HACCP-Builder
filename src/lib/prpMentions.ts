import type {Source} from './planImport';
const topics=[
 ['4',/场址|厂界|厂区周边|site boundary|external sources of contamination/i],
 ['5',/布局|分区|排水|layout|diagram of the kitchen|drainage|zoning/i],
 ['6',/供水|水质|蒸汽|压缩空气|通风|potable water|water supply|compressed air|ventilation/i],
 ['7',/虫害|鼠害|灭鼠|\bpests?\b|rodents?/i],
 ['8',/废弃物|垃圾|废水|\bwaste\b|refuse disposal/i],
 ['9',/设备维护|设备维修|润滑剂|equipment maintenance|preventive maintenance|lubricants?/i],
 ['10',/供方|供应商|验收|suppliers?|approved sources?|\breceiv(?:ing|ed)\b/i],
 ['11',/贮存|储存|运输|仓储|\bstorage\b|transportation|dispatch/i],
 ['14',/人员卫生|员工卫生|洗手|工作服|手套|personal hygiene|hand[- ]?washing|gloves?/i],
 ['15',/产品信息|标签|标识说明|label(?:l?ing|s|l?ed)?\b|product information/i],
 ['16',/食品防护|欺诈|掺假|food defense|food defence|food fraud|intentional adulteration/i],
 ['12',/交叉污染|过敏原|致敏物|异物|cross[- ]contamination|allergen|foreign material/i],['13',/清洗|清洁|消毒|cleaning|sanitation|\bSSOPs?\b/i],['17',/返工|回用料|\brework\b/i]] as const;
// Narrow, row-local checks. Never promote a shared control or a template to evidence.
export function screenPrpRow(raw:string){
 const cells=raw.match(/^R\d+\s+(\[.*\])$/)?.[1];
 if(!cells)return 'MANUAL';
 let row:unknown;
 try{row=JSON.parse(cells)}catch{return 'MANUAL'}
 if(!Array.isArray(row)||row.length<6||!row.every(x=>typeof x==='string'))return 'MANUAL';
 const [,hazard,,reason,control]=row;
 if(/none identified|未识别/i.test(hazard))return 'NO_HAZARD_ROW';
 if(/foreign material|异物/i.test(hazard)&&/growth|增殖/i.test(reason)&&!/foreign material|异物|inspection|检查/i.test(reason))return 'MISMATCH';
 if(!/^[BCP]:|[生物化]+性危害|生物性危害|物理性危害|化学性危害/i.test(hazard))return 'MANUAL';
 return /approved suppliers?|合格供应商|供方进行资格评估|\bSSOP\b/i.test([control,...row.slice(5,-1)].join(' '))?'CANDIDATE':'MANUAL';
}
export function prpMentions(s:Source){
 if(s.template||s.example)return [];
 return s.anchors.flatMap(a=>a.hold?[]:topics.filter(([,re])=>re.test(a.raw)).map(([chapter])=>({chapter,screen:screenPrpRow(a.raw),hash:s.sha256,at:a.at,raw:a.raw,field:a.field,verified:false,previewOnly:true})));
}
