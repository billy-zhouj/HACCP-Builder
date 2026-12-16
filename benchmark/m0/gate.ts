import {z} from 'zod';
import catalog from './catalog.json';
const text=z.string().trim().min(1);
const key=text.regex(/^[A-Za-z0-9_.-]+$/).transform(x=>x.toUpperCase());
const answer=z.object({relation:text,criterion:text,decision:z.enum(['PASS','FAIL','UNKNOWN','NOT_APPLICABLE']),
  category:text.refine(x=>Object.prototype.hasOwnProperty.call(catalog.defects,x)&&x!=='technical'),severity:z.enum(['major','ordinary','unrated'])}).strict();
const vote=z.object({reviewer:key,signature:text,reason:text,answer}).strict();
const time=z.number().finite().nonnegative();
const sample=z.object({id:key,enterprise:key,family:key,sha256:z.string().regex(/^[a-f0-9]{64}$/),
  split:z.enum(['dev','blind']),permit:text,redactionSignoff:text,exposed:z.boolean(),
  items:z.array(z.object({anchor:text,verified:z.boolean(),votes:z.array(vote).max(2),arbitration:vote.optional()}).strict()),
  minutes:z.tuple([time,time,time,time,time]).optional()}).strict();
export function assess(raw:unknown){
  const samples=z.array(sample).parse(raw);
  const seen=new Set<string>();const groups=new Map<string,string>();
  for(const [id,family] of catalog.references){groups.set('id:'+id,'dev');groups.set('family:'+family,'dev');}
  const result=samples.map(s=>{
    if(seen.has(s.id)||seen.has(s.sha256)) throw Error('duplicate sample');
    seen.add(s.id);seen.add(s.sha256);
    if(s.split==='blind'&&s.exposed)throw Error('exposed');
    for(const k of ['id:'+s.id,'family:'+s.family,'enterprise:'+s.enterprise]){
      if(groups.has(k)&&groups.get(k)!==s.split) throw Error('split leakage');groups.set(k,s.split);
    }
    const anchors=new Set<string>();
    const items=s.items.map(i=>{
      if(anchors.has(i.anchor))throw Error('duplicate item');anchors.add(i.anchor);
      const all=i.arbitration?[...i.votes,i.arbitration]:i.votes;
      if(new Set(all.map(x=>x.reviewer)).size!==all.length||new Set(all.map(x=>x.signature)).size!==all.length)throw Error('independence');
      const [a,b]=i.votes;
      const conflict=b&&JSON.stringify(a.answer)!==JSON.stringify(b.answer);
      if(i.arbitration&&!conflict)throw Error('unexpected arbitration');
      const consensus=conflict?i.arbitration:b;
      return {anchor:i.anchor,state:!i.verified?'unverified':!b?'pending':!consensus?'disputed':'agreed',
        candidate:i.verified&&consensus?consensus.answer:null};
    });
    const total=s.minutes?.reduce((a,b)=>a+b,0);
    return {id:s.id,split:s.split,items,manualMinutes:total||null};
  });
  return result;
}
