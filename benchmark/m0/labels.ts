import {z} from 'zod';
import dictionary from '../../src/domain/import/fieldDictionary.json';
import tasks from './prelabels.json';
import catalog from './catalog.json';
const text=z.string().trim().min(1);
const row=z.tuple([text,text.nullable(),text,z.array(text).nonempty(),text.regex(/^[A-Z]{2}-\d{2}$/),text.regex(/^A\d{2}$/).nullable(),text]);
const field=z.tuple([text,text,z.enum(['text','date','enum','ref','refs','list','decimal']),text,text]);
export const fields=Object.entries(dictionary.groups).flatMap(([group,entries])=>entries.map(entry=>{
  const [key,label,type,when,check]=field.parse(entry);
  return {key:`${group}.${key}`,label,type,when,check};
}));
export function prepare(raw:unknown=tasks.rows){
  const keys=new Set(fields.map(f=>f.key));
  if(keys.size!==fields.length) throw Error('duplicate dictionary key');
  const refs=new Map(catalog.references.map(([id,family])=>[id,family]));
  const ids=new Set<string>();
  return z.array(row).parse(raw).map(([source,anchor,hint,targets,rule,scenario,question])=>{
    const family=refs.get(source);
    if(!family||targets.some(k=>!keys.has(k))||new Set(targets).size!==targets.length)throw Error('invalid reference');
    const restricted=family==='CN';
    if(restricted ? anchor!==null : !anchor) throw Error('anchor policy');
    const id=[source,rule,hint].join(':');
    if(ids.has(id))throw Error('duplicate mapping');ids.add(id);
    return {id,source,family,anchor,hint,targets,rule,scenario,question,
      state:restricted?'AUTH_REQUIRED':'INDEX_ONLY',verified:false,decision:null,blindEligible:false};
  });
}
// The original queue stays immutable. Public corpus annotations are a separate, read-only overlay.
import {extraRows, mappings} from './annotations';
export function mappingIndex(){
  const old=prepare();
  const extras=extraRows();
  const keys=new Set(fields.map(f=>f.key));
  const existing=new Set(old.flatMap(r=>r.targets));
  const added=new Set<string>();
  for(const m of mappings){
    if(!keys.has(m.key)||existing.has(m.key)||added.has(m.key)||!m.refs.length)throw Error('invalid additional mapping: '+m.key);
    added.add(m.key);
  }
  return [...old,...extras];
}
export function summary(){
  const rows=mappingIndex();const mapped=new Set(rows.flatMap(r=>r.targets));
  const located=new Set(rows.filter(r=>r.anchor).flatMap(r=>r.targets));
  const sources=new Set(rows.map(r=>r.source));
  if(sources.size!==catalog.references.length)throw Error('missing source');
  return {业务域:Object.keys(dictionary.groups).length,业务字段:fields.length,已有线索字段:mapped.size,未映射字段:fields.length-mapped.size,
    参考材料:sources.size,索引任务:rows.filter(r=>r.state==='INDEX_ONLY').length,原队列待授权:rows.filter(r=>r.state==='AUTH_REQUIRED').length,
    新增公开映射:rows.filter(r=>r.state==='PUBLIC_CANDIDATE').length,有位置线索字段:located.size,仅有待办字段:mapped.size-located.size,
    新增直接线索:mappings.filter(r=>r.kind==='DIRECT').length,新增限定线索:mappings.filter(r=>r.kind==='BOUNDED').length,
    字段关联:rows.reduce((n,r)=>n+r.targets.length,0),规则线索:new Set(rows.map(r=>r.rule)).size};
}
// Severity is a proposal only, never inferred from the rule ID.
export function triage(state:'PASS'|'FAIL'|'UNKNOWN'|'NOT_APPLICABLE'|'TECHNICAL',proof:'partial'|'confirmed',impact:'critical'|'limited'|'undetermined'){
  if(state==='TECHNICAL')return '技术隔离';
  if(state==='UNKNOWN'||proof==='partial')return '证据不足';
  if(state!=='FAIL')return '不列缺陷';
  return impact==='critical'?'重大候选':impact==='limited'?'普通候选':'待定级';
}
