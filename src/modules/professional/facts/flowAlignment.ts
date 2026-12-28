import type {StudyParseResult} from '@/lib/studyParsers';
import {reviewFlow} from '@/modules/professional/facts/flowReview';
type Page=NonNullable<StudyParseResult['flowPages']>[number];
type Entry={locator:string;text:string};
const compact=(s:string)=>s.replace(/\s/g,'');
// Bracket-width and line-break differences are comparison keys, never identity merges.
export const normLabel=(s:string)=>compact(s).replace(/\(/g,'（').replace(/\)/g,'）').replace(/（CCP\s*\d*）$|CCP\d+$/i,'');
const invalid=/示例|模板|假设|可选|取消|未采用|不使用|不适用|禁止|无需|待定|[？?]/;
// Suggestions never change graph identity, directions, or exact-match counts.
export function relatedSteps(label:string,steps:string[]){
 const split=(s:string)=>s.split(/[、/／，,与和]/).filter(Boolean);
 const key=(s:string)=>s.replace(/^包材/,'包装材料').replace(/领料/g,'领用').replace(/贮存/g,'储存');
 if(invalid.test(label)||label.length<2||steps.includes(label))return [];
 const parts=split(label);
 const safe=steps.filter(s=>s.length>=2&&!invalid.test(s)&&!/不合格|拒收|返工|报废|取消|未|不得|严禁|禁止|不进行|不含|非/.test(s));
 if(parts.length>1&&parts.every(p=>p.length>=2&&safe.filter(s=>s===p).length===1))return parts;
 const found=safe.filter(s=>key(s)===key(label)||split(s).includes(label)||
   (label.length>=4&&key(s).startsWith(key(label))&&/^(拆包|分装|冷却)$/.test(key(s).slice(key(label).length))));
 return found.length===1?found:[];
}
export function alignImage(p:Page,steps:string[],materials:string[]){
 if(!p.raster||!p.ocr?.length)return;
 const nodes=p.ocr.map(b=>{
  const label=compact(b.text).replace(/^\d{1,3}[.．、]/,''),key=normLabel(label);
  const normMatches=label?steps.filter(s=>normLabel(s)===key):[];
  const stepName=steps.includes(label)?label:normMatches.length===1?normMatches[0]:undefined;
  const scoreHold=b.score<0.9&&!!stepName&&!invalid.test(label);
  const role=/拒收|不合格|让步|退货|报废|返工|返修|隔离/.test(label)?'异常处置':
    /CCP|限值|温度|时间|分钟|[℃≥≤<>]|使用前|要求|说明|严格控制/i.test(label)?'控制说明':
    invalid.test(label)||(b.score<0.9&&!scoreHold)||label.length>20||!label?'文字待核':
    /检验|检测|检查/.test(label)?'检验':stepName||/验收|储存|存放|领用|领料|加工|包装|搅拌|冷却|配料|烘烤|过筛|融化|封口|杀菌|干燥|入库|发货/.test(label)?'工序候选':'用途待核';
  return {...b,label,locator:b.id,role,...(stepName?{stepName}:{}),scoreHold,related:['工序候选','检验'].includes(role)?relatedSteps(label,steps):[],exact:steps.filter(s=>s===label).length===1};
 });
 const usable=nodes.filter(n=>['工序候选','检验'].includes(n.role));
 const edges=p.raster.links.flatMap(a=>{
  const src=usable.find(n=>n.id===a.from),dst=usable.find(n=>n.id===a.to);
  if(!src||!dst||src===dst)return [];
  return [{from:src.stepName||src.label,to:dst.stepName||dst.label,start:src.id,end:dst.id,locator:a.id,aligned:src.exact&&dst.exact&&!src.scoreHold&&!dst.scoreHold,scoreHold:src.scoreHold||dst.scoreHold}];
 });
 return {nodes,edges,held:p.raster.links.filter(a=>!edges.some(e=>e.locator===a.id)),review:reviewFlow(usable,edges,materials)};
}
export function cleanPointLabel(value:string){
 return compact(value).replace(/^(?:CCP|OPRP)\s*[-－:：]?\s*\d+\s*[：:]?\s*/i,'').replace(/(?:CCP|OPRP)[-－]?\d+$/i,'');
}
// Compare same-document labels only. Missing cells are not evidence that a hazard was omitted.
export function checkSheets(lines:Entry[],actions:{name:string;locator:string}[],diagram:string[]){
 const tables=new Map<string,{kind:string;header:string}>();
 const cells:{kind:string;header:string;label:string;locator:string;quote:string}[]=[];
 for(const {text,locator} of lines){
  const pos=/^(T\d+)R(\d+)C1(?:\s|$)/.exec(locator);if(!pos)continue;
  const value=compact(text);
  const kind=/^(配料\/)?(?:加工|生产)(步骤|工序)$/.test(value)?'危害表工序列':/^关键控制点(名称|及位置)?$/.test(value)?'控制点列':/^控制点名称$/.test(value)?'OPRP控制点列':'';
  if(kind&&Number(pos[2])<=4){tables.set(pos[1],{kind,header:locator});continue;}
  const table=tables.get(pos[1]);if(!table)continue;
  const label=cleanPointLabel(value);
  if(label.length<2||label.length>32||invalid.test(value)||!/[一-龥]/.test(label))continue;
  cells.push({...table,label,locator,quote:text});
 }
 const labels=[...new Set([...diagram,...actions.map(a=>a.name),...cells.map(c=>c.label)])];
 const actionNames=actions.map(a=>a.name);
 return labels.map(label=>({label,onDiagram:diagram.includes(label),descriptions:actions.filter(a=>a.name===label).map(a=>a.locator),cells:cells.filter(c=>c.label===label),relatedDescriptions:relatedSteps(label,actionNames)}));
}
