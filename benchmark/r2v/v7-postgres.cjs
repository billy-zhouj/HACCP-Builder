// tsx --env-file=.env benchmark/r2v/v7-postgres.cjs
const {PrismaClient}=require('@prisma/client'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {eventSchema,analyzeEvent,compareRecord}=require('../../src/modules/reanalysis/reanalysis.ts');
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,'localhost');assert.equal(url.pathname,'/haccp_builder');
const db=new PrismaClient(),rollback=new Error('rollback-v7'),email=randomUUID()+'@example.test';
(async()=>{
 let reports=0,linked=0,stepOnly=0;
 try{await db.$transaction(async tx=>{
  const user=await tx.user.create({data:{email,passwordHash:'disabled'}});
  for(const {id,plan} of require('./v4-fix-output/results.json')){
   const {id:planId}=await tx.plan.create({data:{userId:user.id,name:plan.name}});
   const {ingredients,processSteps,...product}=plan.products[0];
   await tx.product.create({data:{...product,planId,ingredients:{create:ingredients},processSteps:{create:processSteps.map(({hazards,...s})=>({...s,hazards:{create:hazards}}))}}});
   const read=()=>tx.product.findMany({where:{planId},include:{ingredients:{orderBy:{order:'asc'}},processSteps:{orderBy:{order:'asc'},include:{hazards:true}}}});
   const products=await read();
   for(const r of require('./v5-results.json').rows.filter(x=>x.e.productId===id)){
    const input=eventSchema.parse(r.e),report=analyzeEvent(input,products);assert(report);
    const saved=await tx.planReanalysis.create({data:{input,report,planId}});
    const record=await tx.planReanalysis.findUniqueOrThrow({where:{id:saved.id}});
    assert.deepEqual(record.report,JSON.parse(JSON.stringify(report)));assert.deepEqual(compareRecord(record.report,record.input,await read()),[]);
    assert.deepEqual(record.report.impacts.map(x=>x.stepId).sort(),r.expected.map(i=>processSteps[i-1].id).sort());
    for(const x of record.report.impacts)x.hazards.length?linked++:stepOnly++;
    reports++;
   }
   assert.deepEqual(products,await read());
  }
  assert.equal(reports,24);assert.equal(linked,33);assert.equal(stepOnly,5);throw rollback;
 },{timeout:60000});}catch(e){if(e!==rollback)throw e;}
 assert.equal(await db.user.count({where:{email}}),0);console.log({reports,linked,stepOnly,rolledBack:true});
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect());
