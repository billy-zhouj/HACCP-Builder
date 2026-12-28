// Private development fixtures, never independent blind tests.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
process.chdir(require('node:path').resolve(__dirname,'../..'));
process.env.TSX_TSCONFIG_PATH=process.cwd()+'/tsconfig.json';require('tsx/cjs');
const {screenPlan}=require('../../src/modules/professional/professionalEngine.ts');
const dir=__dirname+'/private/c-v1/', parent=__dirname+'/private/four-v1/';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const init=process.argv[2]==='--freeze';
const files=['input.json','F05.docx','F06.docx','before.json'];
const write=(n,v)=>fs.writeFileSync(dir+n,JSON.stringify(v),{flag:'wx'});
assert.equal(sha(parent+'input.json'),read(parent+'manifest.json')['input.json']);
if(init){
 assert.equal(process.argv.length,5);fs.mkdirSync(dir);
 [__dirname+'/private/c-input.json',...process.argv.slice(3)].forEach((p,i)=>fs.copyFileSync(p,dir+files[i],fs.constants.COPYFILE_EXCL));
}else{
 const m=read(dir+'manifest.json');for(const n of files)assert.equal(sha(dir+n),m[n]);assert.equal(m.parent,sha(parent+'input.json'));
}
const {F05:a,F06:b}=read(dir+'input.json');assert.equal(a.parent,'F02');assert.equal(b.parent,null);assert.equal(b.kind,'template');
const pp=read(parent+'input.json')[a.parent];assert.equal(pp.length,12);
const F05=a.probe.map(k=>[k,pp.filter(p=>p.processSteps.some(s=>s.name.includes(k))).map(p=>p.id)]);
const F06=['A','B','C','D','E','F'].map((scenario,i)=>{
 const [title,packagingType,...steps]=i===0?b.en:b.zh;
 const name=i>=4?b.hypothesis:title;
 const p={id:'a',name,packagingType,ingredients:i<2?[]:[{id:'m',name}],processSteps:([3,5].includes(i)?b.simple:steps).map((name,j)=>({id:'s'+(j+1),name,stepNumber:j+1,hazards:[]}))};
 const output=screenPlan([p],undefined,[])[0].steps.map(s=>s.candidates.map(c=>c.description));
 return {scenario,p,output};
});
const counts=F06.map(x=>x.output.flat().length);console.log('F05 linked products',F05.map(([k,v])=>[k,v.length]),'F06 probes',counts);
assert.deepEqual(counts,[0,0,3,7,0,9]);assert.deepEqual(F05.map(x=>x[1].length),[12,0,12]);
if(init){write('before.json',{F05,F06});write('manifest.json',{revision:require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),parent:sha(parent+'input.json'),...Object.fromEntries(files.map(n=>[n,sha(dir+n)]))});}
else assert.deepEqual({F05,F06},read(dir+'before.json'));
if(process.argv.includes('--k0')){
 const {bindSource,resolveK0}=require('../../src/modules/professional/facts/k0.ts');
 for(const [document,data] of [['F05',a],['F06',b]]){
  const owner={tenant:'local',enterprise:data.parent||'template-only'};
  const blocks=Object.entries(data.anchors).map(([locator,text])=>({locator,text}));
  const source={...owner,document,kind:data.kind,title:document,version:'snapshot-1',sha256:sha(dir+document+'.docx'),status:'current',blocks};
  const claims=blocks.map(({locator,text})=>({locator,quote:text,offset:0,subject:document,predicate:'摘录',value:text,intent:'statement',polarity:'positive',applies:'enterprise',range:{},mode:'multiple'}));
  const entry=bindSource(fs.readFileSync(dir+document+'.docx'),{source,claims});
  for(const product of data.parent?pp.map(p=>p.id):['probe']){
   const r=resolveK0({...owner,product},[entry]);assert.equal(r.facts.length,0);assert.equal(r.reference.length,blocks.length);
  }
  console.log(document,'K0 references',blocks.length,'product facts 0');
 }
}
