import {createHash,verify,KeyObject} from 'node:crypto';
import {z} from 'zod';
import manifest from './samples/manifest.json';

// Roster and exposure register are supplied by the custodian, not by the submission.
export type Roster=ReadonlyMap<string,{role:'custodian'|'author'|'reviewer'|'arbiter'|'runner';key:KeyObject}>;
const id=z.string().trim().min(1);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const vote=z.object({label:z.boolean(),reason:id}).strict();
const labels=z.record(id,vote);
const signature=z.object({actor:id,signature:id}).strict();
const packet=z.object({
  scope:z.object({protocol:hash,model:hash,samples:z.array(hash).min(1),cases:z.array(z.object({id,sample:hash,relation:id,proof:z.array(id).min(2)}).strict()).min(2)}).strict(),
  author:labels,reviewer:labels,arbiter:labels,
  signatures:z.object({author:signature,reviewer:signature,arbiter:signature.optional(),custodian:signature}).strict()
}).strict();
export const digest=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function admit(input:unknown,roster:Roster,exposed:ReadonlySet<string>){
  const p=packet.parse(input),{scope:s,signatures:sig}=p;
  const used=new Set<string>();
  function check(role:string,sign:z.infer<typeof signature>|undefined,body:unknown){
    if(!sign)throw Error('missing '+role);
    const actor=roster.get(sign.actor);
    if(!actor||actor.role!==role||actor.key.type!=='public'||actor.key.asymmetricKeyType!=='ed25519')throw Error('not authorized');
    const fingerprint=actor.key.export({type:'spki',format:'der'}).toString('hex');
    if(used.has(fingerprint)||!verify(null,Buffer.from(digest([role,body])),actor.key,Buffer.from(sign.signature,'base64')))throw Error('invalid or repeated signer');
    used.add(fingerprint);
  }
  const known=new Set([...exposed,...manifest.samples.flatMap(x=>Object.values(x.sha256))]);
  if(s.samples.some(x=>known.has(x))||new Set(s.samples).size!==s.samples.length)throw Error('not blind');
  const ids=s.cases.map(c=>c.id);
  if(new Set(ids).size!==ids.length||s.cases.some(c=>!s.samples.includes(c.sample)||new Set(c.proof).size<2)||s.samples.some(h=>!s.cases.some(c=>c.sample===h)))throw Error('invalid scope');
  function complete(obj:Record<string,unknown>,keys:string[]){
    if(Object.keys(obj).length!==keys.length||keys.some(k=>!Object.hasOwn(obj,k)))throw Error('incomplete or extra cases');
  }
  complete(p.author,ids);complete(p.reviewer,ids);
  const scope=digest(s);
  for(const role of ['author','reviewer'] as const)check(role,sig[role],[scope,p[role]]);
  const disputed=ids.filter(k=>p.author[k].label!==p.reviewer[k].label);
  complete(p.arbiter,disputed);
  const decision=[scope,p.author,p.reviewer,p.arbiter];
  if(disputed.length)check('arbiter',sig.arbiter,decision);
  else if(sig.arbiter)throw Error('unexpected arbitration');
  const truth=ids.map(k=>(p.arbiter[k]??p.author[k]).label);
  if(new Set(truth).size!==2)throw Error('both classes required');
  const seal=digest(decision);
  check('custodian',sig.custodian,seal);
  // Only the seal and case scope go to the runner, never the answers.
  let scored=false;
  return {seal,score(run:unknown){
    if(scored)throw Error('already scored');
    const {predictions,sign}=z.object({predictions:z.record(id,z.boolean()),sign:signature}).strict().parse(run);
    complete(predictions,ids);check('runner',sign,[seal,predictions]);scored=true;
    let tp=0,fp=0,tn=0,fn=0;
    ids.forEach((k,i)=>{if(predictions[k]){if(truth[i])tp++;else fp++;}else if(truth[i])fn++;else tn++;});
    return {seal,tp,fp,tn,fn,accuracy:(tp+tn)/ids.length,precision:tp+fp?tp/(tp+fp):null,recall:tp/(tp+fn),fpr:fp/(fp+tn)};
  }};
}
