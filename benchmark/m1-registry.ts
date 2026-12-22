import type {PrismaClient,Prisma} from '@prisma/client';
import {createPublicKey} from 'node:crypto';
import {admit,type Roster} from './m1-admission';
import {z} from 'zod';
// Signer public keys must be provisioned separately by a trusted site administrator.
async function roster(tx:Prisma.TransactionClient,site:string){
 const s=await tx.site.findUniqueOrThrow({where:{id:site}}),now=new Date();
 const memberships=await tx.membership.findMany({where:{organizationId:s.organizationId,activeFrom:{lte:now},AND:[{OR:[{siteId:null},{siteId:site}]},{OR:[{activeTo:null},{activeTo:{gt:now}}]}]}});
 const roles={author:'AUTHOR',reviewer:'REVIEWER',arbiter:'APPROVER',custodian:'ORG_ADMIN',runner:'AUTHOR'} as const;
 const signers=await tx.blindSigner.findMany({where:{site,enabled:true}});
 const result=new Map<string,{role:keyof typeof roles,key:ReturnType<typeof createPublicKey>}>();
 for(const {actor,role,pem} of signers){const r=role as keyof typeof roles;
  if(memberships.some(m=>m.userId===actor&&m.role===roles[r]))result.set(actor,{role:r,key:createPublicKey(pem)});
 }
 return result satisfies Roster;
}
export async function sealBenchmark(db:PrismaClient,site:string,user:string,input:unknown){
 const body=JSON.stringify(input),packet=JSON.parse(body);
 return db.$transaction(async tx=>{
  const keys=await roster(tx,site);
  if(keys.get(user)?.role!=='custodian'||packet.signatures?.custodian?.actor!==user)throw Error('custodian required');
  const {seal}=admit(packet,keys,new Set());
  const samples:string[]=packet.scope.samples;
  await tx.blindExposure.createMany({data:samples.map(hash=>({hash,seal}))});
  const signers=Object.values(packet.signatures).map(x=>z.object({actor:z.string()}).parse(x).actor);
  const publicKeys=signers.map(actor=>({actor,pem:keys.get(actor)!.key.export({type:'spki',format:'pem'}).toString()}));
  await tx.blindEvent.create({data:{site,seal,actor:user,phase:'SEALED',body:JSON.stringify({packet,publicKeys})}});
  return seal;
 },{isolationLevel:'Serializable'});
}
export async function scoreBenchmark(db:PrismaClient,site:string,user:string,seal:string,input:unknown){
 const run=JSON.parse(JSON.stringify(input));
 return db.$transaction(async tx=>{
  const keys=await roster(tx,site);
  if(keys.get(user)?.role!=='runner'||run.sign?.actor!==user)throw Error('runner required');
  const sealed=await tx.blindEvent.findFirstOrThrow({where:{site,seal,phase:'SEALED'}});
  const {packet}=JSON.parse(sealed.body);
  const gate=admit(packet,keys,new Set());if(gate.seal!==seal)throw Error('wrong seal');
  const result=gate.score(run);
  const pem=keys.get(user)!.key.export({type:'spki',format:'pem'}).toString();
  await tx.blindEvent.create({data:{site,seal,actor:user,phase:'SCORED',body:JSON.stringify({run,result,pem})}});
  return result;
 },{isolationLevel:'Serializable'});
}
