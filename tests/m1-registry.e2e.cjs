const {generateKeyPairSync,sign}=require('node:crypto');
const assert=require('node:assert/strict');
const {digest}=require('../benchmark/m1-admission');
const {sealBenchmark,scoreBenchmark}=require('../benchmark/m1-registry');
module.exports=async(p,organizationId,site,t)=>{
 const ids={},keys={};
 for(const [role,permission] of Object.entries({author:'AUTHOR',reviewer:'REVIEWER',arbiter:'APPROVER',custodian:'ORG_ADMIN',runner:'AUTHOR'})){
  const user=await p.user.create({data:{email:`blind-${role}-${t}@example.test`,passwordHash:'disabled'}});
  ids[role]=user.id;keys[role]=generateKeyPairSync('ed25519');
  await p.membership.create({data:{organizationId,siteId:site,userId:user.id,role:permission}});
  await p.blindSigner.create({data:{site,actor:user.id,role,pem:keys[role].publicKey.export({type:'spki',format:'pem'})}});
 }
 const stamp=(role,data)=>({actor:ids[role],signature:sign(null,Buffer.from(digest([role,data])),keys[role].privateKey).toString('base64')});
 const sample=digest(t),scope={protocol:digest('fixture'),model:digest('test'),samples:[sample],cases:['a','b'].map(id=>({id,sample,relation:'APPLIED_AT',proof:['origin',id]}))};
 const yes={label:true,reason:'yes'},no={label:false,reason:'no'},author={a:yes,b:no},reviewer={a:no,b:no},arbiter={a:yes};
 const h=digest(scope),decision=[h,author,reviewer,arbiter],seal=digest(decision);
 const packet={scope,author,reviewer,arbiter,signatures:{author:stamp('author',[h,author]),reviewer:stamp('reviewer',[h,reviewer]),arbiter:stamp('arbiter',decision),custodian:stamp('custodian',seal)}};
 const predictions={a:true,b:false},run={predictions,sign:stamp('runner',[seal,predictions])};
 const once=async fn=>{const result=await Promise.allSettled([fn(),fn()]);if(result.every(x=>x.status==='rejected'))throw result[0].reason;assert.equal(result.filter(x=>x.status==='fulfilled').length,1);};
 await assert.rejects(sealBenchmark(p,site,ids.runner,packet),/custodian/);
 await once(()=>sealBenchmark(p,site,ids.custodian,packet));
 await assert.rejects(scoreBenchmark(p,site,ids.author,seal,run),/runner/);
 await once(()=>scoreBenchmark(p,site,ids.runner,seal,run));
 assert.equal(await p.blindEvent.count({where:{seal}}),2);
 await assert.rejects(p.blindEvent.updateMany({where:{seal},data:{body:'changed'}}),/append only/);
 console.log('PASS semantic freeze, blind signatures, concurrent seal/score and audit immutability');
};
