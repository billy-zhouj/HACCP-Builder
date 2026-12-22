import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,KeyObject} from 'node:crypto';
import {admit,digest, type Roster} from '../benchmark/m1-admission';
import manifest from '../benchmark/samples/manifest.json';

// Ephemeral test identities only; not expert signatures.
function fixture(){
 const roster=new Map<string,{role:'author'|'reviewer'|'arbiter'|'custodian'|'runner',key:KeyObject}>();
 const keys=new Map<string,KeyObject>();
 for(const role of ['author','reviewer','arbiter','custodian','runner'] as const){
   const pair=generateKeyPairSync('ed25519');roster.set(role,{role,key:pair.publicKey});keys.set(role,pair.privateKey);
 }
 const stamp=(actor:string,body:unknown)=>({actor,signature:sign(null,Buffer.from(digest([actor,body])),keys.get(actor)!).toString('base64')});
 const sample=digest('fixture');
 const scope={protocol:digest('protocol'),model:digest('model'),samples:[sample],cases:['a','b'].map(id=>({id,sample,relation:'APPLIED_AT',proof:['origin',id]}))};
 const yes={label:true,reason:'explicit'},no={label:false,reason:'wrong row'};
 const author={a:yes,b:no},reviewer={a:no,b:no},arbiter={a:yes};
 const h=digest(scope),decision=[h,author,reviewer,arbiter],seal=digest(decision);
 const signatures={author:stamp('author',[h,author]),reviewer:stamp('reviewer',[h,reviewer]),arbiter:stamp('arbiter',decision),custodian:stamp('custodian',seal)};
 const packet={scope,author,reviewer,arbiter,signatures};
 const predictions={a:false,b:true};
 const run={predictions,sign:stamp('runner',[seal,predictions])};
 return {packet,roster:roster as Roster,run,sample};
}
test('separate signatures, arbitration, sealed scoring and no repeat within session',()=>{
 const {packet,roster,run}=fixture();const gate=admit(packet,roster,new Set());
 assert.throws(()=>gate.score({...run,predictions:{a:true,b:true}}));
 assert.throws(()=>gate.score({...run,predictions:{a:true}}));
 assert.deepEqual(gate.score(run),{seal:gate.seal,tp:0,fp:1,tn:0,fn:1,accuracy:0,precision:0,recall:0,fpr:1});
 assert.throws(()=>gate.score(run));
});
test('reject exposed samples, substitution, unreviewed disputes and self-review',()=>{
 const {packet:p,roster:r,sample}=fixture();
 assert.throws(()=>admit(p,r,new Set([sample])),/not blind/);
 assert.throws(()=>admit({...p,scope:{...p.scope,samples:[Object.values(manifest.samples[0].sha256)[0]]}},r,new Set()),/not blind/);
 assert.throws(()=>admit({...p,arbiter:{}},r,new Set()),/incomplete/);
 assert.throws(()=>admit({...p,signatures:{...p.signatures,reviewer:p.signatures.author}},r,new Set()),/authorized/);
 assert.throws(()=>admit({...p,scope:{...p.scope,model:digest('other')}},r,new Set()),/signer/);
 assert.throws(()=>admit({...p,signatures:{...p.signatures,arbiter:undefined}},r,new Set()),/missing/);
});
