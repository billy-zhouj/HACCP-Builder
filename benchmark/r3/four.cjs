// Local development cases only. Never ship private inputs or answers.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
process.chdir(require('node:path').resolve(__dirname,'../..'));
process.env.TSX_TSCONFIG_PATH=process.cwd()+'/tsconfig.json';require('tsx/cjs');
const {project}=require('../../src/modules/professional/facts/index.ts'),{screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
const root=__dirname+'/private/four-v1/',read=n=>fs.readFileSync(root+n,'utf8'),write=(n,x)=>fs.writeFileSync(root+n,JSON.stringify(x),{flag:'wx'});
const hash=n=>crypto.createHash('sha256').update(read(n)).digest('hex');
const init=process.argv[2]==='--freeze', input=JSON.parse(read('input.json')),result={};
assert.deepEqual(Object.keys(input),['F01','F02','F03','F04']);
if(!init){const manifest=JSON.parse(read('manifest.json'));for(const n of ['input.json','before.json'])assert.equal(hash(n),manifest[n]);}
const baseline=init?null:JSON.parse(read('before.json'));
for(const [id,ps] of Object.entries(input)){
 const steps=ps.flatMap(p=>p.processSteps);assert(steps.every(s=>s.hazards.length===0));
 const f=ps.map(p=>project(p,{tenant:'local',plan:id,product:p.id,scenario:'empty'},'v1'));
 const screening=screenPlan(ps,undefined,[]).map(r=>r.steps.map(s=>[s.stepId,s.candidates.map(c=>[c.description,c.materialIds])]));
 const ms=f.flatMap(x=>x.materials.filter(m=>m.registered));const roles=ms.filter(m=>m.role!=='待辨识').length;
 const stats=[ps.length,ms.length,steps.length,screening.flat().filter(s=>s[1].length).length,screening.flat().reduce((a,s)=>a+s[1].length,0)];
 console.log(id,stats,'roles',roles,'pack',Array.from(new Set(f.flatMap(x=>x.packaging))),'questions',f.flatMap(x=>x.questions).length,'edges',f.flatMap(x=>x.edges).length);
 assert.deepEqual(stats,{F01:[1,2,12,5,10],F02:[12,82,192,60,122],F03:[1,7,14,6,12],F04:[7,39,133,26,48]}[id]);
 if(process.argv.includes('--check-b')){
  assert.equal(roles,ms.length);assert(!f.some(x=>x.edges.some(e=>e.confirmed)));
  assert.equal(new Set(f.flatMap(x=>x.packaging)).size,{F01:3,F02:4,F03:3,F04:3}[id]);
  if(id==='F01')assert.deepEqual(f[0].edges.map(e=>e.to).sort(),['S1','S6','S7','S8']);
  if(id==='F02')assert.deepEqual(['小麦','乳','蛋','坚果'].map(g=>f.filter(x=>x.allergens.some(a=>a.group===g)).length),[11,11,5,3]);
  if(id==='F03'){assert(f[0].allergens.some(a=>a.group==='鱼'));assert.equal(f[0].pair,null);}
  if(id==='F04'){
   assert.deepEqual(f.map(x=>x.issues.filter(i=>i.code==='source').length),[0,0,0,0,0,0,2]);
   assert.equal(f.filter(x=>x.people.exclude.length).length,4);
   assert.equal(f.filter(x=>x.people.include.length).length,7);
  }
 }
 result[id]=JSON.parse(JSON.stringify({f,screening}));
 if(init)assert.equal(roles,{F01:2,F02:82,F03:2,F04:0}[id]);
 else {assert.deepEqual(result[id].screening,baseline[id].screening);if(process.argv.includes('--exact'))assert.deepEqual(result[id].f,baseline[id].f);}
}
if(init){const git=(...args)=>require('node:child_process').execFileSync('git',args,{encoding:'utf8'}).trim();assert.equal(git('rev-parse','--short=7','HEAD'),'2e62900');assert.equal(git('status','--porcelain','--','src'),'');write('before.json',result);write('manifest.json',{commit:git('rev-parse','HEAD'),origin:['F01 private input, hazards cleared','F02 prior simulation','F03 reconstructed simulation','F04 reconstructed simulation'],node:process.version,'input.json':hash('input.json'),'before.json':hash('before.json')});}
