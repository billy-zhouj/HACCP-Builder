import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {z} from 'zod';
import {assess} from './gate';
import {digest,exposedHashes,position,links,mappings} from './annotations';

const text=z.string().trim().min(1);
const key=text.regex(/^[A-Za-z0-9_.-]+$/).transform(s=>s.toUpperCase());
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const schema=z.object({
  revision:key,rulesHash:hash, samples:z.array(z.object({
    id:key,enterprise:key,family:key,sha256:hash,split:z.enum(['dev','blind']),exposed:z.boolean(),
    permit:text,redactionSignoff:text,anchors:z.array(text).min(1),
    minutes:z.tuple([z.number(),z.number(),z.number(),z.number(),z.number()]).optional()
  }).strict()).min(1)
}).strict();
const answer=z.object({relation:text,criterion:text,decision:z.enum(['PASS','FAIL','UNKNOWN','NOT_APPLICABLE']),
  category:z.enum(['identity','scope','method','control','criterion','monitoring']),severity:z.enum(['major','ordinary','unrated'])
}).strict().refine(a=>a.decision==='FAIL'||a.severity==='unrated','仅确认缺陷可定级');
const ballot=z.object({sample:key,anchor:text,sourceChecked:z.boolean(),reason:text,signature:text,answer}).strict();
const submission=z.object({batch:hash,slot:z.enum(['A','B']),reviewer:key,votes:z.array(ballot).min(1)}).strict();
const resolution=z.object({batch:hash,comparison:hash,reviewer:key,rulings:z.array(z.union([ballot,
  z.object({sample:key,anchor:text,defer:text,signature:text}).strict()])).min(1)}).strict();
const idOf=(r:{sample:string;anchor:string})=>JSON.stringify([r.sample,r.anchor]);
function fingerprint(raw:unknown):string {
  return digest(JSON.stringify(raw,(_k,v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v));
}
function load(raw:unknown){
  const s=schema.parse(raw);
  const entries=s.samples.map(({anchors,...sample})=>{
    if(sample.split==='blind'&&exposedHashes.has(sample.sha256))throw Error('public corpus is development-only');
    return {...sample,items:anchors.map(anchor=>({anchor,verified:false,votes:[]}))};
  });
  assess(entries); // also checks organization, split, funding/permission references, duplicate anchors and times
  return {batch:fingerprint(s),meta:s,entries};
}
export const blankBatch={revision:'',rulesHash:'',samples:[{id:'',enterprise:'',family:'',sha256:'',split:'dev',exposed:true,permit:'',redactionSignoff:'',anchors:['']}]};
export function reviewQueue(){
  return [...mappings.map(m=>({task:'field:'+m.key,anchor:m.refs.map(position).join('；')})),
    ...links.map(r=>({task:'edge:'+r.id,anchor:r.anchors.map(position).join('；')}))];
}
const emptyAnswer=()=>({relation:'',criterion:'',decision:'',category:'',severity:'unrated'});
export function sheets(raw:unknown){
  const {batch,entries}=load(raw);
  return (['A','B'] as const).map(slot=>({batch,slot,reviewer:'',votes:entries.flatMap(s=>s.items.map(i=>({
    sample:s.id,anchor:i.anchor,sourceChecked:false,reason:'',signature:'',answer:emptyAnswer()
  })))}));
}
function index<T extends {sample:string;anchor:string}>(list:T[],expected:Set<string>,exact=true){
  const map=new Map(list.map(row=>[idOf(row),row]));
  if(map.size!==list.length || (exact&&map.size!==expected.size)||Array.from(map.keys()).some(k=>!expected.has(k)))throw Error('missing, duplicate or unexpected task');
  return map;
}
export function compare(raw:unknown,left:unknown,right:unknown,third?:unknown){
  const {batch,entries,meta}=load(raw);
  const a=submission.parse(left),b=submission.parse(right);
  if(a.batch!==batch||b.batch!==batch||a.slot!=='A'||b.slot!=='B'||a.reviewer===b.reviewer)throw Error('assignment mismatch or same reviewer');
  const expected=new Set(entries.flatMap(s=>s.items.map(i=>idOf({sample:s.id,anchor:i.anchor}))));
  const aa=index(a.votes,expected),bb=index(b.votes,expected);
  const signatures=new Set<string>();
  const conflicts=[];
  const comparison=fingerprint([batch,a,b]);
  for(const k of expected){
    const x=aa.get(k)!,y=bb.get(k)!;
    const fields=(Object.keys(x.answer) as Array<keyof typeof x.answer>).filter(key=>x.answer[key]!==y.answer[key]);
    if(fields.length)conflicts.push({sample:x.sample,anchor:x.anchor,fields,left:{answer:x.answer,reason:x.reason},right:{answer:y.answer,reason:y.reason}});
  }
  const c=third===undefined?undefined:resolution.parse(third);
  if(c&&(c.batch!==batch||c.comparison!==comparison||[a.reviewer,b.reviewer].includes(c.reviewer)))throw Error('invalid adjudicator or stale comparison');
  const rulings=index(c?.rulings??[],new Set(conflicts.map(idOf)),false);
  for(const v of [...a.votes,...b.votes,...(c?.rulings??[])]){
    if(signatures.has(v.signature))throw Error('duplicate signature reference');
    signatures.add(v.signature);
  }
  const vote=(v:z.infer<typeof ballot>,reviewer:string)=>({reviewer,signature:v.signature,reason:v.reason,answer:v.answer});
  const assembled=entries.map(s=>({...s,items:s.items.map(i=>{
    const k=idOf({sample:s.id,anchor:i.anchor});
    const x=aa.get(k)!,y=bb.get(k)!,t=rulings.get(k);
    const ruling=t&&'answer' in t?t:null;
    return {anchor:i.anchor,verified:x.sourceChecked&&y.sourceChecked&&(!ruling||ruling.sourceChecked),
      votes:[vote(x,a.reviewer),vote(y,b.reviewer)],...(ruling?{arbitration:vote(ruling,c!.reviewer)}:{})};
  })}));
  const rows=assess(assembled);
  const blockers:string[]=[];
  for(const sample of rows){
    if(!sample.manualMinutes)blockers.push(`${sample.id}:缺五段实测工时`);
    for(const i of sample.items){
      if(!i.candidate)blockers.push(`${sample.id}:${i.anchor}:${i.state}`);
      if(i.candidate?.decision==='FAIL'&&i.candidate.severity==='unrated')blockers.push(`${sample.id}:${i.anchor}:待定级`);
    }
  }
  return {batch,comparison,meta,rows,assembled,submissions:[a,b],conflicts,rulings:c??null,blockers,
    arbitrationTemplate:{batch,comparison,reviewer:'',rulings:conflicts.map(({sample,anchor})=>({sample,anchor,sourceChecked:false,reason:'',signature:'',answer:emptyAnswer()}))}};
}
export function freeze(raw:unknown,left:unknown,right:unknown,third?:unknown){
  const review=compare(raw,left,right,third);
  if(review.blockers.length)throw Error('unresolved: '+review.blockers.join('; '));
  const major=review.rows.flatMap(s=>s.items.filter(i=>i.candidate?.severity==='major').map(i=>({id:s.id,anchor:i.anchor})));
  const payload={schema:'m0.3',status:'CANDIDATE_LOCKED',approval:false,major,review};
  return {...payload,sha256:fingerprint(payload)};
}
export function verifyLock(input:unknown,expectedHash:string){
  const {review}=z.object({review:z.object({meta:z.unknown(),submissions:z.tuple([z.unknown(),z.unknown()]),rulings:z.unknown()})}).parse(input);
  const built=freeze(review.meta,...review.submissions,review.rulings??undefined);
  if(built.sha256!==hash.parse(expectedHash)||fingerprint(input)!==fingerprint(built))throw Error('snapshot mismatch');
  return true;
}
// The coordinator uses a private folder. Files are exclusive-create; never replace a previous review.
const read=(path:string)=>JSON.parse(readFileSync(resolve(path),'utf8').replace(/^\uFEFF/,''));
const put=(path:string,value:unknown)=>writeFileSync(resolve(path),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
export function runReview(args:string[]){
  const [cmd,...argv]=args;
  if(cmd==='template'&&argv.length===1)return put(argv[0],blankBatch);
  if(cmd==='issue'&&argv.length===3){const [a,b]=sheets(read(argv[0]));put(argv[1],a);put(argv[2],b);return;}
  if(cmd==='verify'&&argv.length===2){verifyLock(read(argv[0]),argv[1]);console.log('候选快照一致，签署真实性须另验。');return;}
  if((cmd==='compare'||cmd==='lock')&&[4,5].includes(argv.length)){
    const [meta,a,b,out,c]=argv;const inputs=[read(meta),read(a),read(b),c?read(c):undefined] as const;
    if(cmd==='compare'){
      const {batch,comparison,conflicts,blockers,arbitrationTemplate,rulings}=compare(...inputs);
      put(out,{batch,comparison,conflicts,blockers,arbitrationTemplate,rulings});
      console.log({分歧:conflicts.length,阻断:blockers.length});return;
    }
    const snapshot=freeze(...inputs);put(out,snapshot);
    console.log('候选锁定，摘要须独立保管，非专业批准：',snapshot.sha256);return;
  }
  throw Error('template batch | issue batch A B | compare/lock batch A B out [third] | verify snapshot sha256');
}
if(require.main===module)runReview(process.argv.slice(2));
