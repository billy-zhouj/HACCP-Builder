import {resolveK0,type EvidenceBatch} from '@/modules/professional/facts/k0';
import type {Passage} from '@/modules/professional/facts/passages';

type Input={id:string;series:string;revision:number;productId:string|null;current:boolean;eligible:boolean;payload:{batch:EvidenceBatch;professional?:{items:Passage[]}}};
type Product={id:string;name:string;ingredients:{id:string;name:string}[];processSteps:{id:string;name:string}[]};
type Scope={tenant:string;enterprise:string;plan:string};
const norm=(s:string)=>s.trim().replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'');
const masked=/[*＊□]|XXX/i;
const unsafe=/不使用|未使用|不含|不添加|未添加|不采用|未采用|未执行|不适用|示例|例如|作废|可选|是否|假设|若采用|待填|禁止|[?？]/;
const measures=/\d\s*(?:℃|°C|分钟|秒|小时|min\b|MPa|kPa|%|％)/i;
function prepare(f:Input){
 const source=f.payload.batch.source,blocks=new Map(source.blocks.map(b=>[b.locator,b.text]));
 const valid=(x:Pick<Passage,'locator'|'offset'|'quote'>)=>x.offset>=0&&!!x.quote&&blocks.get(x.locator)?.slice(x.offset,x.offset+x.quote.length)===x.quote;
 const rows=(f.payload.professional?.items||[]).filter(x=>valid(x)&&(!x.basis||blocks.has(x.basis))&&(x.refs||[]).every(valid));
 const names=new Set([...rows.flatMap(x=>x.productLabel?[norm(x.productLabel)]:[]),...f.payload.batch.claims.filter(c=>c.predicate==='productName').map(c=>norm(c.value))]);
 const meta={source:f.id,series:f.series,revision:f.revision};
 const hints=rows.flatMap(x=>x.productLabel&&!unsafe.test(x.quote)?[{name:x.productLabel,locator:x.locator,items:x.items,quote:x.quote,refs:x.refs||[]}]:[]);
 for(const b of source.blocks){
  const m=/^([^。；：:]{2,35})工艺描述[：:]?$/.exec(b.text.trim());
  if(m&&!unsafe.test(b.text))hints.push({name:m[1],locator:b.locator,items:[],quote:b.text,refs:[]});
 }
 return {f,source,rows,names,meta,hints};
}
// The upload scope is authoritative. A textual match alone is never a product assignment.
export function currentEvidence(files:Input[],scope:Scope){
 const latest=new Map<string,number>();
 for(const f of files)latest.set(f.series,Math.max(latest.get(f.series)||0,f.revision));
 const current=files.filter(f=>{
  const s=f.payload.batch.source;
  return f.current&&f.eligible&&latest.get(f.series)===f.revision&&s.tenant===scope.tenant&&s.enterprise===scope.enterprise&&s.document===f.series&&s.version===String(f.revision)&&s.status==='current'&&s.kind!=='template'&&!/草案|作废|示例|样例|\bdraft\b/i.test(s.title);
 }).map(prepare);
 return current;
}
export function buildObjects(products:Product[],files:Input[],scope:Scope){
 const current=currentEvidence(files,scope);
 return products.map(product=>{
  const exact=norm(product.name),conflicts=new Set<string>();
  const active=current.filter(({f,names})=>{
   if(f.productId!==product.id)return false;
   if([...names].some(n=>n!==exact||masked.test(n))){conflicts.add(`${f.series}：原文产品与登记名称不一致或涉及多个产品，整份资料暂不合并。`);return false;}
   return true;
  });
  const bound=active.filter(x=>['plan','declaration'].includes(x.source.kind));
  const k=resolveK0({...scope,product:product.id},active.map(x=>x.f.payload.batch));
  const declarations=k.facts.filter(x=>x.subject===product.id).flatMap(field=>{
   if(field.state==='conflict')conflicts.add(`${field.predicate}：现行资料描述不一致，分列待核。`);
   return field.evidence.filter(r=>r.range.product===product.id&&r.polarity==='positive'&&['declared','planned'].includes(r.reason)).map(r=>{
    const registered=product[r.predicate as keyof Product];
    if(typeof registered==='string'&&registered.trim()&&norm(registered)!==norm(r.value))conflicts.add(`${r.predicate}：登记值与文件描述不同。`);
    return {predicate:r.predicate,value:r.value,series:r.anchor.document,revision:Number(r.anchor.version),locator:r.locator,quote:r.quote};
   });
  });
  const recipes=bound.flatMap(({rows,meta})=>rows.flatMap(x=>{
   if(x.label!=='配方行'||!x.productLabel||norm(x.productLabel)!==exact||!x.items.length||x.note.includes('语境待核'))return [];
   const raw=norm([x.quote,...(x.refs||[]).map(r=>r.quote)].join(''));
   if(unsafe.test(raw)||x.items.some(v=>!raw.includes(norm(v))))return [];
   return [{...meta,...x,product:x.productLabel,refs:x.refs||[]}];
  }));
  const canonical=new Set(product.ingredients.map(x=>norm(x.name)));
  const sets=recipes.map(r=>new Set(r.items.map(norm)));
  const overlap=Math.max(0,...sets.map(s=>[...canonical].filter(x=>s.has(x)).length));
  if(new Set(recipes.map(r=>JSON.stringify(r.items.map(norm)))).size>1)conflicts.add('来源配方或排列顺序存在差异，未拼接。');
  if(canonical.size&&sets.some(s=>s.size!==canonical.size||[...s].some(v=>!canonical.has(v))))conflicts.add('配方与登记原料不一致，按各份原文分别核对。');
  const flow=bound.flatMap(({rows,meta,source})=>{
   const labels=new Set(product.processSteps.map(s=>norm(s.name)));
   const out:{label:string;values:string[];locator:string;quote:string;basis:string;refs:NonNullable<Passage['refs']>;series:string;revision:number}[]=[];
   for(const x of rows){
    if(unsafe.test(x.quote)||x.note.includes('语境待核'))continue;
    const base={...meta,locator:x.locator,quote:x.quote,basis:x.basis,refs:x.refs||[]};
    if(['工序','工序标题','工序行','流程图同行'].includes(x.label)){
     const values=x.label==='工序'?[x.quote]:x.items;
     if(!values.length)continue;
     out.push({...base,label:x.label,values});for(const v of values)labels.add(norm(v));
    }
    if(['流程描述','工艺流程'].includes(x.label)&&x.quote.includes('→')){
     const nodes=x.quote.replace(/^(?:生产流程|加工流程|工艺流程)[：:]\s*/,'').split('→').map(norm);
     if(nodes.every(n=>n.length>0&&n.length<=30&&!/[、，；()（）+或]/.test(n)))for(let i=1;i<nodes.length;i++)out.push({...base,label:'原文明示流向',values:[nodes[i-1],nodes[i]]});
    }
   }
   for(const {locator,text} of source.blocks){
    if(text.length>500||unsafe.test(text)||masked.test(text)||!measures.test(text))continue;
    const m=/^(?:\d+[.、]\s*)?([^：:]{1,25})[：:]\s*(.+)$/.exec(text.trim());
    if(m&&labels.has(norm(m[1])))out.push({...meta,locator,quote:text,basis:'',refs:[],label:'同段参数（非限值结论）',values:[norm(m[1]),m[2]]});
   }
   return out;
  });
  const controls=k.controls.map(c=>({procedure:c.procedure,control:c.control,form:c.form,fields:c.checks.map(x=>x.field),records:c.observations.length,gaps:c.gaps,
   origins:[...new Set([...c.procedures,...c.checks.flatMap(x=>[...x.requirements,...x.columns]),...c.observations.flatMap(x=>x.entries)].map(r=>`${r.anchor.document} V${r.anchor.version} · ${r.locator}`))]}));
  const aliases=current.flatMap(({f,meta,source,hints})=>{
   if((f.productId&&f.productId!==product.id)||!['plan','declaration'].includes(source.kind)||exact.length<2)return [];
   return hints.filter(x=>{const n=norm(x.name).replace(/^(?:[*＊]+|XXX牌?)/i,'');return (!f.productId||x.name!==exact)&&n.length>=2&&(exact.startsWith(n)||n.startsWith(exact));}).map(x=>({...meta,...x}));
  });
  return {id:product.id,name:product.name,aliases,controls,scope:'仅合并产品范围明确的现行资料',sources:active.map(({f,source})=>({id:f.id,series:f.series,revision:f.revision,title:source.title,sha256:source.sha256})),ingredients:{registered:product.ingredients.map(({id,name})=>({id,name})),extracted:recipes,exactNameOverlap:overlap},process:{candidates:flow,topology:'未自动推断连接；仅展示明确箭头及同行节点。'},declarations,conflicts:[...conflicts],decisionBoundary:'不改写正式计划。制度、编号及记录行不能证明措施有效，需核实适用版本和执行情况。'};
 });
}
