// Server-side, read-only evidence projection. A document assertion is not proof of operation.
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {project,type Input} from '@/modules/professional/facts/index';

const id=z.string().trim().min(1);
const owner=z.object({tenant:id,enterprise:id}).strict();
const dimensions=['plan','scenario','site','line','product','variant','step'] as const;
const scope=owner.extend({plan:id.optional(),scenario:id.optional(),site:id.optional(),line:id.optional(),product:id.optional(),variant:id.optional(),step:id.optional()}).strict();
const text=z.string().refine(s=>s.trim().length>0);
const documentSchema=owner.extend({
  document:id,title:id,version:id,sha256:z.string().regex(/^[a-f0-9]{64}$/),
  kind:z.enum(['template','manual','plan','record','declaration']),
  status:z.enum(['current','draft','superseded']),
  blocks:z.array(z.object({locator:id,text}).strict()).min(1)
}).strict();
const assertion=z.object({
  locator:id,quote:text,offset:z.number().int().nonnegative(),
  subject:id,predicate:id,value:id,
  intent:z.enum(['statement','requirement','example','question','option']),
  polarity:z.enum(['positive','negative','uncertain']),
  applies:z.enum(['unknown','listed','enterprise']),
  range:scope.omit({tenant:true,enterprise:true}),
  mode:z.enum(['single','multiple']),
  // Explicit foreign keys, never inferred from similar document titles.
  link:z.discriminatedUnion('type',[
    z.object({type:z.literal('procedure'),procedure:id}).strict(),
    z.object({type:z.literal('requirement'),procedure:id,control:id,form:id,field:id}).strict(),
    z.object({type:z.literal('column'),form:id,field:id}).strict(),
    z.object({type:z.literal('entry'),form:id,field:id,control:id,record:id}).strict()
  ]).optional()
}).strict();
const batch=z.object({source:documentSchema,claims:z.array(assertion)}).strict();
export type EvidenceBatch=z.input<typeof batch>;
export type Context=z.input<typeof scope>;
const digest=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
// At ingestion, bind extracted passages to the supplied file, not its filename.
export function bindSource(bytes:Uint8Array,entry:EvidenceBatch){
  const parsed=batch.parse(entry);
  if(!bytes.length||digest(bytes)!==parsed.source.sha256)throw Error('源文件摘要不符');
  return parsed;
}
function prepare(raw:EvidenceBatch){
  const {source,claims}=batch.parse(raw);
  const {blocks,...meta}=source;
  const passages=new Map(blocks.map(b=>[b.locator,b.text]));
  if(passages.size!==blocks.length)throw Error('原文定位重复');
  return claims.map(c=>{
    const block=passages.get(c.locator);
    if(!block||block.slice(c.offset,c.offset+c.quote.length)!==c.quote)throw Error('原文锚点不匹配');
    if((c.applies==='listed')!==!!Object.values(c.range).some(Boolean))throw Error('适用范围未明确或不一致');
    const anchor={...meta,locator:c.locator,offset:c.offset,end:c.offset+c.quote.length,quote:c.quote,blockHash:digest(block)};
    const contextual=/示例|举例|例如|待填|可选|若采用|如采用|是否|[?？]|\b(example|optional|if applicable)\b/i.test(block);
    const reason=source.status!=='current'?'historical':source.kind==='template'?'template':
      contextual||c.polarity==='uncertain'?'uncertain':c.intent!=='statement'?c.intent:
      c.applies==='unknown'?'scope':source.kind==='manual'?'policy':source.kind==='plan'?'planned':
      source.kind==='record'?'observation':'declared';
    return {...c,anchor,reason};
  });
}

type Row=ReturnType<typeof prepare>[number];
function reconcile(rows:Row[]){
  const yes=new Set(rows.filter(r=>r.polarity==='positive').map(r=>r.value));
  const no=new Set(rows.filter(r=>r.polarity==='negative').map(r=>r.value));
  const modes=new Set(rows.map(r=>r.mode));
  const conflict=modes.size>1||(modes.has('single')&&yes.size>1)||[...yes].some(v=>no.has(v));
  return {subject:rows[0].subject,predicate:rows[0].predicate,state:conflict?'conflict' as const:'explicit' as const,
    values:conflict?[]:[...yes],excluded:conflict?[]:[...no],evidence:rows};
}
function indexControls(rows:Row[]){
  const procedures=new Map<string,Row[]>(),columns=new Map<string,Row[]>();
  const controls=new Map<string,{procedure:string;control:string;form:string;requirements:Map<string,Row[]>;records:Map<string,Map<string,Row[]>>}>();
  const key=(...parts:string[])=>JSON.stringify(parts);
  function add(map:Map<string,Row[]>,k:string,r:Row){
    const list=map.get(k)??[];list.push(r);map.set(k,list);
  }
  for(const r of rows){
    const l=r.link;
    if(!l||r.polarity!=='positive'||r.applies==='unknown'||r.anchor.status!=='current'||r.anchor.kind==='template'||r.reason==='uncertain')continue;
    if(!['manual','plan','declaration'].includes(r.anchor.kind))continue;
    if(r.intent!=='statement'&&r.intent!=='requirement')continue;
    if(l.type==='procedure')add(procedures,l.procedure,r);
    if(l.type==='column')add(columns,key(l.form,l.field),r);
    if(l.type==='requirement'){
      const k=key(l.procedure,l.control,l.form);
      if(!controls.has(k))controls.set(k,{procedure:l.procedure,control:l.control,form:l.form,requirements:new Map(),records:new Map()});
      add(controls.get(k)!.requirements,l.field,r);
    }
  }
  return [...controls.values()].map(({procedure,control,form,requirements,records})=>{
    const fields=[...requirements.keys()];
    for(const r of rows){
      const l=r.link;
      if(l?.type!=='entry'||l.control!==control||l.form!==form||!requirements.has(l.field))continue;
      if(r.reason!=='observation'||r.polarity!=='positive'||!r.range.product||!r.quote.includes(r.value)||/^(?:[-—]+|待填|N\/A|空白)$/i.test(r.value))continue;
      const k=key(r.anchor.document,r.anchor.version,l.record);
      if(!records.has(k))records.set(k,new Map());
      add(records.get(k)!,l.field,r);
    }
    const gaps:string[]=[];
    if(!procedures.has(procedure))gaps.push(`未关联程序：${procedure}`);
    const checks=fields.map(field=>{
      const headers=columns.get(key(form,field))??[];
      if(!headers.length)gaps.push(`未见表单字段：${field}`);
      const sources=requirements.get(field)!;
      if(new Set(sources.map(r=>r.value)).size>1)gaps.push(`要求描述待核对：${field}`);
      return {field,requirements:sources,columns:headers};
    });
    if(!records.size)gaps.push(`未见适用运行记录：${form}`);
    const observations=[...records.entries()].map(([record,values])=>{
      const missing=fields.filter(f=>!values.has(f));
      const conflicts=fields.filter(f=>new Set(values.get(f)?.map(r=>r.value)).size>1);
      if(missing.length)gaps.push(`记录${record}缺少：${missing.join('、')}`);
      if(conflicts.length)gaps.push(`记录${record}数值冲突：${conflicts.join('、')}`);
      return {record,missing,conflicts,entries:[...values.values()].flat()};
    });
    return {procedure,control,form,procedures:procedures.get(procedure)??[],checks,observations,gaps};
  });
}

export function resolveK0(context:Context,entries:readonly EvidenceBatch[]){
  const target=scope.parse(context),seen=new Set<string>(),current=new Set<string>();
  const groups=new Map<string,Row[]>(),reference:Row[]=[],linked:Row[]=[];
  for(const entry of entries){
    const s=entry.source;
    if(s.tenant!==target.tenant||s.enterprise!==target.enterprise)continue;
    const rows=prepare(entry);
    const key=JSON.stringify([s.document.trim(),s.version.trim()]);
    if(seen.has(key))throw Error('文件版本重复');
    seen.add(key);
    if(s.status==='current'){
      if(current.has(s.document.trim()))throw Error('同一文件存在多个现行版本');
      current.add(s.document.trim());
    }
    for(const r of rows){
      if(dimensions.some(k=>r.range[k]!==undefined&&target[k]!==r.range[k]))continue;
      if(r.link){linked.push(r);reference.push(r);continue;}
      if(!['declared','observation','planned'].includes(r.reason)){reference.push(r);continue;}
      const k=JSON.stringify([r.subject,r.predicate]);
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k)!.push(r);
    }
  }
  const facts=[...groups.values()].map(reconcile);
  const questions=[...facts.filter(f=>f.state==='conflict').map(f=>`请核对${f.subject}的${f.predicate}在各来源中的差异及适用范围。`),
    ...reference.filter(r=>r.reason==='scope').map(r=>`请核实${r.subject}的${r.predicate}适用于哪些产品或场所。`)];
  const controls=indexControls(linked);
  questions.push(...controls.flatMap(c=>c.gaps.map(g=>`${c.control} / ${c.form}：${g}`)));
  return {target,facts,reference,controls,questions:[...new Set(questions)]};
}

// Keep current registration untouched. Offer only scoped declarations for enterprise review.
export function projectWithEvidence(p:Input,context:Context & Parameters<typeof project>[1],revision:string,entries:readonly EvidenceBatch[]){
  const {tenant,plan,product,scenario}=context;
  const registration=project(p,{tenant,plan,product,scenario},revision);
  const k0=resolveK0(context,entries);
  const suggestions=[] as {field:string;value:string;anchors:Row['anchor'][]}[];
  for(const field of ['foodCategory','foodSubcategory','packagingType','intendedUse','intendedConsumer','shelfLifeAndStorage'] as const){
    const f=k0.facts.find(x=>x.subject===product&&x.predicate===field);
    if(!f||f.state==='conflict')continue;
    const registered=p[field]?.trim();
    if(registered){
      if(f.excluded.includes(registered)||(f.values.length&&!f.values.includes(registered)))k0.questions.push(`请核对已登记的${field}与文件描述差异。`);
      continue;
    }
    const sources=f.evidence.filter(r=>r.reason==='declared'&&r.polarity==='positive'&&r.range.product===product);
    if(sources.length&&f.values.length===1)suggestions.push({field,value:f.values[0],anchors:sources.map(r=>r.anchor)});
  }
  return {registration,k0,suggestions};
}
