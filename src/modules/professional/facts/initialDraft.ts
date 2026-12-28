import {currentEvidence} from '@/modules/professional/facts/objects';
import {normalize,type ContextLine} from '@/modules/professional/facts/structure';

import {behavior} from '@/modules/professional/facts/drawing';
import {alignImage,checkSheets} from '@/modules/professional/facts/flowAlignment';
import {reviewFlow,compareDirections} from '@/modules/professional/facts/flowReview';
import type {StudyParseResult} from '@/lib/studyParsers';
type FileInput=Parameters<typeof currentEvidence>[0][number] & {planId:string;excluded?:string[];payload:Pick<StudyParseResult,'drawing'|'flowPages'>&{contexts?:ContextLine[];professional?:{truncated?:boolean}}};
const blocked=/示例|举例|样例|模板|假设|若采用|可能|是否|可选|作废|不含|不使用|未使用|不添加|未添加|不适用|未采用|不采用|禁止|无需|待填|取消|[?？]|\b(?:example|optional|not|draft)\b/i;
const clean=(x:string)=>x.trim().replace(/(?<=[一-龥])\s+(?=[一-龥])/g,'');
const display=(x:string)=>clean(x).replace(/^(?:X{2,}牌?|[*＊]+)/i,'');
const simple=(s:string)=>s.length>0&&s.length<=40&&!/[，、；：。?？→+|]|或者|或是/.test(s)&&!blocked.test(s);
const unique=(v:string[])=>[...new Set(v)];
function graph(lines:{text:string;locator:string}[]){
 const edges:{from:string;to:string;locator:string;quote:string;kind:string}[]=[];
 const unresolved:string[]=[];
 for(const {text,locator} of lines){
  const match=/^(工艺流程|生产流程|加工流程|支线|主线|投入|返工|外包)[：:]\s*(.+)$/.exec(text.trim());
  if(!match||!match[2].includes('→'))continue;
  const nodes=match[2].split('→').map(clean);
  if(nodes.some(n=>!simple(n)||/或|\d\s*(℃|分钟)|[()（）,;\/]/.test(n))){unresolved.push(locator);continue;}
  nodes.slice(1).forEach((to,i)=>edges.push({from:nodes[i],to,locator,quote:text,kind:match[1]}));
 }
 const incoming=new Map<string,Set<string>>(),outgoing=new Map<string,Set<string>>();
 for(const {from,to} of edges){
  if(!incoming.has(to))incoming.set(to,new Set());
  if(!outgoing.has(from))outgoing.set(from,new Set());
  incoming.get(to)!.add(from);outgoing.get(from)!.add(to);
 }
 const multiple=(m:Map<string,Set<string>>)=>[...m].filter(([,v])=>v.size>1).map(([k])=>k);
 return {edges,joins:multiple(incoming),splits:multiple(outgoing),unresolved};
}
// Historical settings are evidence for comparison only, never initialization data.
function settingRows(blocks:{text:string;locator:string}[],valid:Set<string>,nodes:Set<string>,names:string[]){
 const settings:{product:string;spec:string;step:string;value:string;locator:string;quote:string;basis:string;header:string}[]=[];
 const pending:{locator:string;quote:string;reason:string}[]=[];
 for(let i=1;i<blocks.length;i++){
  const head=blocks[i],title=blocks[i-1];
  if(!/^产品(?:名称)?\s+参数$/.test(head.text.trim())||!valid.has(head.locator)||!valid.has(title.locator))continue;
  const m=/^(?:[\d.]+\s*)?([一-龥]{2,12})设置参数[：:]?$/.exec(clean(title.text));
  if(!m||!nodes.has(m[1]))continue;
  const step=m[1];
  for(let j=i+1;j<blocks.length&&j<=i+200;j++){
   const {text:quote,locator}=blocks[j],line=quote.trim();
   if(/^\d+$/.test(line))continue;
   const row=/^(\S{2,40})\s+(.+)$/.exec(line);
   if(!row||!clean(row[2]).includes(step+'温度')){
    if(/^(?:间|时间)[><＞＜≥≤]/.test(line))continue;
    break;
   }
   if(!valid.has(locator))continue;
   const product=row[1],fragments=row[2].replace(/\s+/g,'').replace(/[；;]$/,'').split(/[；;]/);
   const results=fragments.map((v,k)=>{
    const at=v.indexOf(step+'温度');if(at<0)return null;
    const prefix=v.slice(0,at),spec=prefix.replace(/^\d+[.、]?/,'').replace(/[：:]$/,'');
    if(prefix&&(!simple(spec)||!new RegExp('^'+(k+1)+'(?![0-9])').test(prefix))||fragments.length>1&&!spec)return null;
    const value=v.slice(at);
    if(!new RegExp('^'+step+'温度[><＞＜≥≤=]?\\d+(?:\\.\\d+)?(?:℃|°C)[，,]'+step+'时间[><＞＜≥≤=]?\\d+(?:\\.\\d+)?(?:分钟|秒|小时)$').test(value))return null;
    return {product,spec,step,value,locator,quote,basis:title.locator,header:head.locator};
   });
   if(!names.includes(product)||results.some(x=>!x)||new Set(results.map(x=>x?.spec)).size!==results.length){
    pending.push({locator,quote,reason:!names.includes(product)?'产品名称不完全一致':'分项或参数不完整'});continue;
   }
   for(const x of results)if(x)settings.push(x);
  }
 }
 return {settings,pending};
}
// Review and update preserve source identity, not adoption candidates.
export function taskProjection(mode:string,files:FileInput[],scope:Parameters<typeof currentEvidence>[1]){
 if(mode==='CREATE')return {draft:initialDraft(files,scope),sources:[]};
 if(mode!=='REVIEW'&&mode!=='UPDATE')throw new Error('未知业务入口');
 const sources=currentEvidence(files.filter(f=>f.planId===scope.plan),scope).map(({meta,source,rows})=>({
   ...meta,role:mode==='REVIEW'?'待审原文':'更新基准候选',sha256:source.sha256,
   groups:unique(rows.map(x=>x.group)),count:source.blocks.length,
 }));
 return {draft:null,sources};
}
// Only unassigned uploads. A printed label is not an authorization to write a Product.
export function initialDraft(files:FileInput[],scope:Parameters<typeof currentEvidence>[1]){
 const local=files.filter(f=>f.planId===scope.plan),byId=new Map(local.map(f=>[f.id,f]));
 const documents=currentEvidence(local,scope).flatMap(({f,source,rows,meta,hints})=>{
  if(f.productId!==null)return [];
  const file=byId.get(f.id)!,excluded=new Set(file.excluded);
  const lines=source.blocks.filter((b,i)=>{
   const context=file.payload.contexts?.[i];
   return !excluded.has(b.locator)&&!blocked.test(b.text)&&!blocked.test(context?.section||'')&&
    !['目录','模板字段说明'].includes(context?.role||'');
  });
  const valid=new Set(lines.map(b=>b.locator));
  const passages=rows.filter(p=>valid.has(p.locator)&&(!p.basis||valid.has(p.basis))&&p.refs?.every(r=>valid.has(r.locator))!==false);
  const fields=(re:RegExp)=>lines.flatMap(({text,locator})=>{
   const m=re.exec(text.trim());return m?[{value:clean(m[1]),locator,quote:text}]:[];
  });
  const places=fields(/^(?:适用场所|场所|车间)[：:]\s*(.{1,50})$/),production=fields(/^(?:适用生产线|生产线)[：:]\s*(.{1,50})$/);
  const general=fields(/^适用范围[：:]\s*(全公司|全企业|全部场所)$/);
  // A label in a management document alone is a clue, not a product assignment.
  const clues=fields(/^(?:产品名称|原料名称|设备名称|企业名称)[：:]\s*(.{2,40})$/).filter(x=>simple(x.value));
  const manual=source.kind==='manual'&&!passages.some(x=>['配方行','工序行','工序标题','工序'].includes(x.label))&&!lines.some(x=>/^(主线|工艺流程)[：:]/.test(x.text.trim()));
  const referenceOnly=source.kind==='record'||source.kind==='manual';
  const specs=fields(/^(?:包装规格|产品规格|规格)[：:]\s*(.{1,40})$/);
  const printed=manual?[]:fields(/^产品名称[：:]\s*(.{2,40})$/).filter(x=>simple(x.value));
  // Key-value description tables: use the next physical cell in the same row (merged columns may skip numbers).
  const gridRows=new Map<string,{col:number;i:number}[]>();
  source.blocks.forEach((b,i)=>{
   const m=/^(T\d+)R(\d+)C(\d+) #\d+$/.exec(b.locator);
   if(!m)return;
   const k=m[1]+':'+m[2];
   if(!gridRows.has(k))gridRows.set(k,[]);
   gridRows.get(k)!.push({col:+m[3],i});
  });
  const materialItems:{name:string;category:'原辅料'|'包装材料';locator:string;quote:string;labelLocator:string;formatHold:boolean}[]=[];
  const tableNames:{value:string;locator:string;quote:string;labelLocator:string}[]=[];
  const materialKeys=new Set(['物料名称','原料名称','包材名称']);
  for(const row of gridRows.values()){
   row.sort((a,b)=>a.col-b.col);
   for(let k=0;k<row.length-1;k++){
    const keyAnchor=source.blocks[row[k].i],valBlock=source.blocks[row[k+1].i],ctx=file.payload.contexts?.[row[k+1].i];
    if(!valid.has(keyAnchor.locator)||!valid.has(valBlock.locator))continue;
    const key=normalize(keyAnchor.text),val=valBlock.text.trim(),leaf=(ctx?.section||'').split('›').at(-1)||'';
    if(key==='产品名称'&&/产品描述/.test(leaf)&&simple(val)&&val.length<=40){
     tableNames.push({value:clean(val),locator:valBlock.locator,quote:valBlock.text,labelLocator:keyAnchor.locator});
    }else if(materialKeys.has(key)&&!manual&&simple(val)&&val.length<=60&&!/[：。；，\n]/.test(val)){
     const cat=key==='包材名称'||/包装|包材/.test(leaf)?'包装材料':'原辅料';
     if(cat==='包装材料'||/原料|物料|材料/.test(leaf))materialItems.push({name:clean(val),category:cat,locator:valBlock.locator,quote:valBlock.text,labelLocator:keyAnchor.locator,formatHold:!!ctx?.hold});
    }
   }
  }
  const materialMap=new Map<string,typeof materialItems[number]>();
  for(const m of materialItems)if(!materialMap.has(m.category+m.name))materialMap.set(m.category+m.name,m);
  const cleanMaterials=[...materialMap.values()];
  const recipes=manual?[]:passages.flatMap(p=>{
   if(p.label!=='配方行'||!p.productLabel||!simple(p.productLabel)||!p.items.length||p.items.some(v=>blocked.test(v)))return [];
   return [{...meta,name:clean(p.productLabel),items:p.items,locator:p.locator,offset:p.offset,quote:p.quote,basis:p.basis,refs:p.refs||[],note:p.note}];
  });
  const tableNameValues=unique(tableNames.map(x=>x.value));
  const names=tableNameValues.length?tableNameValues:unique([...recipes.map(r=>r.name),...printed.map(x=>x.value)]);
  const nameVariants=unique(printed.map(x=>x.value)).filter(n=>!names.includes(n)).map(name=>({name,locators:printed.filter(x=>x.value===name).map(x=>x.locator)}));
  const specValues=unique(specs.map(x=>x.value));
  const single=names.length===1&&specValues.length<=1&&!excluded.size&&!file.payload.professional?.truncated&&
   !rows.some(x=>x.label==='配方片段'||(x.label==='配方行'&&!recipes.some(r=>r.locator===x.locator&&r.offset===x.offset))||x.label==='产品名称'&&x.items.length>1)&&
   !source.blocks.some(b=>/^产品名称[：:]/.test(b.text.trim())&&!printed.some(x=>x.locator===b.locator));
  const level=production.length?'生产线':places.length?'场所':general.length?'企业':single?'产品':'范围待核';
  const range={level,places,production,general};
  const key=(name:string)=>JSON.stringify([name,single?specValues[0]||'':'',unique(places.map(x=>x.value)),unique(production.map(x=>x.value)),...(referenceOnly?[f.id]:[])]);
  const identity=names.map(name=>({name,key:key(name),spec:single?specValues[0]||'':'',printed:printed.filter(x=>x.value===name),tableNames:tableNames.filter(x=>x.value===name),recipes:recipes.filter(r=>r.name===name)}));
  const steps=manual?[]:passages.filter(p=>['工序行','工序标题','工序'].includes(p.label));
  const peers=manual?[]:passages.filter(p=>p.label==='流程图同行');
  const flow=graph(manual?[]:lines);
  const nodes=new Set([...steps.map(x=>clean(x.label==='工序'?x.quote:x.items[0]||'')),...flow.edges.flatMap(e=>[e.from,e.to])]);
  const parameters=manual?[]:lines.flatMap(({locator,text})=>{
   const m=/^(?:\d+[.、]\s*)?([^：:]{1,25})[：:]\s*([^：:；。\n]{1,120})$/.exec(text.trim());
   if(!m||!nodes.has(clean(m[1]))||! /\d\s*(℃|°C|分钟|秒|小时|min\b|MPa|kPa|%|％)/i.test(m[2]))return [];
   const types=['设定','设置','实测','实际','要求','验证'].filter(t=>m[2].includes(t)).map(t=>({设置:'设定',实际:'实测'}[t]||t));
   const device=/^设备[为=]?([^，,；]{1,20})[，,]/.exec(m[2])?.[1]||'';
   return [{...meta,step:clean(m[1]),value:m[2],locator,quote:text,device,role:unique(types).length===1?types[0]:'性质待核'}];
  });
  const comparison=settingRows(source.blocks,valid,nodes,names);
  const drawings=!excluded.size?file.payload.drawing:undefined;
  const materials=unique(recipes.flatMap(r=>r.items.map(clean)));
  const textReview=reviewFlow([],flow.edges,materials);
  const actions=steps.map(s=>{const name=clean(s.label==='工序'?s.quote:s.items[0]||'');return {name,kinds:behavior(name),parts:name.split(/[、/]/).filter(Boolean).map(label=>({label,kinds:behavior(label)})),locator:s.locator};});
  const charts=(drawings?.charts||[]).filter(c=>c.nodes.every(n=>!blocked.test(n.raw))&&c.nodes.filter(n=>actions.some(a=>a.name===n.label)).length>=2).map(c=>({
   ...c,review:reviewFlow(c.nodes,c.edges,materials),diagramOnly:c.nodes.filter(n=>!actions.some(a=>a.name===n.label)).map(n=>n.label),
   descriptionOnly:actions.filter(a=>!c.nodes.some(n=>n.label===a.name)).map(a=>a.name),
   unresolved:c.connectors.filter(l=>!c.edges.some(e=>e.path.includes(l.locator))).map(l=>l.locator)
  }));
  const pages=(!excluded.size?file.payload.flowPages||[]:[]).filter(p=>{
   if(p.derived){
    if(!valid.has(p.derived.heading))return false;
    if(p.derived.image)return p.derived.refs.every(r=>steps.some(x=>x.locator===r.locator&&clean(x.items[0]||'')===r.label));
    return p.derived.refs.every(r=>peers.some(x=>x.locator===r.locator&&x.items.includes(r.label)));
   }
   return lines.some(l=>l.locator.startsWith(`P${p.page}L`)&&/工艺流程图$/.test(clean(l.text)))&&!source.blocks.some(b=>b.locator.startsWith(`P${p.page}L`)&&blocked.test(b.text));
  }).map(p=>({...p,image:alignImage(p,actions.map(a=>a.name),materials),review:p.vector?reviewFlow(p.vector.nodes,p.vector.edges,materials):undefined}));
  const labels=[...charts.flatMap(c=>c.nodes.map(n=>n.label)),...pages.flatMap(p=>p.vector?.nodes.map(n=>n.label)||p.image?.nodes.filter(n=>['工序候选','检验'].includes(n.role)).map(n=>n.stepName||n.label)||[])];
  const sheets=checkSheets(lines,actions,labels);
  const drawing={charts,lines:drawings?.lines||0,pages,textReview,sheets};
  const inputs=flow.edges.filter(e=>e.kind==='投入').map(e=>({...e,matched:recipes.some(r=>r.items.some(v=>clean(v)===e.from))}));
  return [{...meta,...comparison,drawing,actions,inputs,title:source.title,sha256:source.sha256,range,specs,identity,steps,peers,flow,parameters,
   materials:cleanMaterials.filter(m=>m.category==='原辅料').map(m=>m.name),packagingMaterials:cleanMaterials.filter(m=>m.category==='包装材料').map(m=>m.name),materialItems:cleanMaterials,tableNames,nameVariants,
   owner:single&&specValues.length===1&&display(names[0])===names[0]&&places.length<=1&&production.length<=1&&!general.length?key(names[0]):null,
   aliases:hints.filter(h=>!h.items.length&&valid.has(h.locator)),management:passages.filter(x=>x.group==='管理'),
   clues,referenceOnly,needsReview:referenceOnly||!!nameVariants.length||!!file.payload.professional?.truncated||!!excluded.size||rows.some(x=>x.label==='配方片段')}];
 });
 const groups=new Map<string,typeof documents[number]['identity']>();
 for(const d of documents)for(const x of d.identity){if(!groups.has(x.key))groups.set(x.key,[]);groups.get(x.key)!.push(x);}
 const products=[...groups].map(([key,group])=>{
  const {name,spec}=group[0],docs=documents.filter(d=>d.identity.some(x=>x.key===key));
  const recipes=group.flatMap(x=>x.recipes),conflicts:string[]=[];
  if(unique(recipes.map(x=>JSON.stringify(x.items.map(clean)))).length>1)conflicts.push('配方差异，未拼接');
  const aliases=docs.flatMap(d=>d.aliases.filter(x=>display(name).length>=2&&display(x.name).startsWith(display(name))&&x.name!==name).map(x=>({...x,source:d.source})));
  const parameters=docs.filter(d=>d.owner===key).flatMap(d=>d.parameters);
  for(const step of unique(parameters.map(x=>x.step)))if(unique(parameters.filter(x=>x.step===step).map(x=>x.value)).length>1)conflicts.push(`${step}参数描述不同`);
  const holds=[...conflicts];
  if(display(name)!==name||/[*＊□]|XXX/i.test(name)||aliases.length)holds.push('名称或品牌待核');
  if(!recipes.length||recipes.some(x=>/语境待核|列边界/.test(x.note)))holds.push('配方待核');
  const variants=unique(docs.flatMap(d=>d.nameVariants.map(v=>v.name)));
  if(variants.length)holds.push('原文产品名称表述不一致（'+[name,...variants].join(' / ')+'），未合并');
  if(docs.some(d=>d.needsReview||d.specs.length&&!spec||d.range.level!=='产品'&&d.range.level!=='范围待核')||[...groups.values()].some(g=>g[0].name===name&&g[0].key!==key))holds.push('适用范围或规格待核');
  return {key,name,spec,sources:docs.map(d=>d.source),recipes,aliases,parameters,conflicts,holds,nameVariants:variants};
 });
 const batch=products.filter(p=>!p.holds.length).map(p=>({key:p.key,name:p.name,spec:p.spec,ingredients:p.recipes[0].items,evidence:p.recipes}));
 const materialNames=unique(documents.flatMap(d=>d.materials)),packagingNames=unique(documents.flatMap(d=>d.packagingMaterials));
 return {version:1,plan:scope.plan,documents,products,batch,materials:materialNames,packagingMaterials:packagingNames,directionDifferences:compareDirections(documents),status:'待企业核实，不写入正式计划'};
}
