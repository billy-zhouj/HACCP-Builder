// From repo root: node --require tsx/cjs benchmark/r3/replay.cjs <private fixture directory>
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]||path.join(__dirname,'private'));
const read=f=>fs.readFileSync(path.join(dir,f));
const json=f=>JSON.parse(read(f));
const sha=f=>require('node:crypto').createHash('sha256').update(read(f)).digest('hex');
const {product:p,sops}=json('input.json'),o=json('oracle.json');
const ids=p.processSteps.flatMap(s=>s.hazards.map(h=>h.id));
assert.equal(p.ingredients.length,2);assert.equal(p.processSteps.length,12);assert.equal(ids.length,28);
assert.deepEqual(Object.keys(o.steps),p.processSteps.map(s=>s.id));assert.deepEqual(Object.keys(o.hazards),ids);
assert.equal(new Set(ids).size,28);assert.ok(Object.values(o.hazards).every(x=>x.trim()));
const {screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
function run(empty){const q=structuredClone(p);if(empty)q.processSteps.forEach(s=>s.hazards=[]);
 const [r]=screenPlan([q],undefined,structuredClone(sops));
 return r.steps.map(({stepId,candidates,questions})=>({stepId,candidates,questions}));}
const actual={recorded:run(false),blank:run(true)};
const save=(f,v)=>fs.writeFileSync(path.join(dir,f),JSON.stringify(v,null,2),{flag:'wx'});
if(process.argv[3]==='--freeze'){
 const git=(...args)=>require('child_process').execFileSync('git',args,{cwd:__dirname,encoding:'utf8'}).trim();
 const base='b2e6d96efbdc497486c7657a8e0c139504baebbb';assert.equal(git('rev-parse','HEAD'),base);assert.equal(git('status','--porcelain','--','../../src','../m0'),'');
 save('r2.json',actual);save('manifest.json',{base,node:process.version,files:Object.fromEntries(['input.json','oracle.json','r2.json'].map(f=>[f,sha(f)]))});}
const manifest=json('manifest.json');for(const f of ['input.json','oracle.json','r2.json'])assert.equal(sha(f),manifest.files[f]);
assert.deepEqual(JSON.parse(JSON.stringify(actual)),json('r2.json'));
for(const [mode,rows] of Object.entries(actual))console.log(mode,rows.map(s=>s.candidates.length).join(','),'covered',rows.filter(s=>s.candidates.length).length);
console.log('oracle IDs 12+28; manifest',sha('manifest.json'));
