// node --require tsx/cjs benchmark/r3/c5-replay.cjs <pdf> <converted F03 docx> <converted F04 docx>
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseEvidence}=require('../../src/modules/professional/facts/documents');
const {resolveK0}=require('../../src/modules/professional/facts/k0');
const frozen=require('./private/four-v1/input.json');
const [, ,pdf,doc3,doc4]=process.argv;
assert.ok(pdf&&doc3&&doc4,'需指定 PDF、F03 和 F04 转换副本');
const norm=x=>x.replace(/\s+/g,'');
function diff(actual,expected){
  const pending=expected.map(norm),extra=[];
  for(const raw of actual){const i=pending.indexOf(norm(raw));if(i<0)extra.push(raw);else pending.splice(i,1);}
  return {matched:expected.length-pending.length,expected:expected.length,extra:extra.length};
}
(async()=>{
 const {initialDraft}=require('../../src/modules/professional/facts/initialDraft');
 const scope={tenant:'local',enterprise:'demo',plan:'trial'},inputs={};
 for(const [id,file] of Object.entries({F02:pdf,F03:doc3,F04:doc4,F05:path.join(__dirname,'private/c-v1/F05.docx'),F06:path.join(__dirname,'private/c-v1/F06.docx')})){
  const ctx={tenant:'local',enterprise:'demo',plan:'trial',product:'demo'};
  const title=id==='F05'?'质量和食品安全管理手册.docx':path.basename(file);
  const r=await parseEvidence(fs.readFileSync(file),{...ctx,title,version:'1',document:id});
  const payload=await parseEvidence(fs.readFileSync(file),{...scope,title,version:'1',document:id});
  inputs[id]={id,series:id,planId:scope.plan,current:true,eligible:true,revision:1,productId:null,payload};
  const blocks=new Map(r.batch.source.blocks.map(x=>[x.locator,x.text])),items=r.professional.items;
  for(const p of items){
    for(const x of [p,...p.refs||[]])assert.equal(blocks.get(x.locator)?.slice(x.offset,x.offset+x.quote.length),x.quote);
    if(p.basis)assert.ok(blocks.has(p.basis));
  }
  const resolved=resolveK0(ctx,[r.batch]);assert.equal(resolved.facts.length,0);
  if(id==='F06')assert.equal(r.batch.source.kind,'template');
  const recipes=items.filter(x=>x.label==='配方行');
  const stats={kind:r.batch.source.kind,blocks:blocks.size,items:items.length,recipes:recipes.length,fragments:items.filter(x=>x.label==='配方片段').length,links:items.filter(x=>x.label==='表单关联候选').length};
  if(frozen[id]){
    const products=frozen[id];
    // Compare printed labels separately; never use the oracle to assign a product.
    const key=x=>norm(x||'').replace(/^X{2,}牌?/i,'');
    stats.names=diff(recipes.map(x=>key(x.productLabel)),products.map(x=>x.name));
    stats.materials=diff(recipes.flatMap(x=>x.items.map(v=>(id==='F03'?'':key(x.productLabel)+':')+v)),products.flatMap(x=>x.ingredients.map(v=>(id==='F03'?'':x.name+':')+v.name)));
    const steps=items.filter(x=>['工序行','工序标题','工序'].includes(x.label)).map(x=>x.label==='工序'?x.quote:x.items[0]||x.quote);
    stats.steps=diff(steps,products[0].processSteps.map(x=>x.name));
    stats.multi=items.filter(x=>x.label==='流程图同行'&&x.items.length>1).length;
    if(process.env.C5_DEBUG)console.log(steps,recipes.map(x=>[x.productLabel,x.items.length]),items.filter(x=>x.label==='流程图同行').map(x=>x.items));
  }
  stats.review=r.batch.claims.filter(c=>/候选$/.test(c.predicate)).length;
  console.log(id,JSON.stringify(stats));
  if(frozen[id]){
    for(const field of ['steps','materials',...(id==='F03'?[]:['names'])]){
      assert.equal(stats[field].matched,stats[field].expected,id+field);assert.equal(stats[field].extra,0,id+field);
    }
    assert.equal(stats.recipes,frozen[id].length);
    assert.equal(stats.fragments,0);
  }
 }
 for(const ids of [['F02','F05'],['F03'],['F04'],['F06']]){
  const id=ids[0],draft=initialDraft(ids.map(k=>inputs[k]),scope);
  if(id==='F06'){assert.equal(draft.documents.length,0);assert.equal(draft.products.length,0);assert.equal(draft.batch.length,0);continue;}
  const expected=frozen[id],doc=draft.documents[0];
  console.log('drawing',id,JSON.stringify([doc.drawing.lines,doc.drawing.pages.map(p=>[p.page,p.vector?.edges.length,p.image?.edges.length,p.image?.held.length]),doc.drawing.charts.map(c=>[c.edges.map(e=>e.from+'→'+e.to),c.unresolved,c.joins,c.diagramOnly,c.descriptionOnly])]));
  const key=x=>id==='F03'?'':norm(x).replace(/^X{2,}牌?/i,'')+':';
  const materials=diff(draft.products.flatMap(p=>p.recipes.flatMap(r=>r.items.map(v=>key(p.name)+v))),expected.flatMap(p=>p.ingredients.map(i=>key(p.name)+i.name)));
  assert.equal(draft.products.length,expected.length);assert.equal(materials.extra,0);assert.equal(materials.matched,materials.expected);
  assert.equal(doc.steps.length,expected[0].processSteps.length);assert.equal(draft.products.flatMap(p=>p.parameters).length,0);
  assert.equal(draft.batch.length,id==='F02'?12:0);
  if(id==='F03'){
   assert.ok(draft.products[0].aliases.length>0);
   const [chart]=doc.drawing.charts;
   const expectedLinks=['原料验收→预处理','预处理→称料、分装','称料、分装→灌装','灌装→封口','封口→杀菌','杀菌→包装','包装→成品检验','成品检验→入库','内包材验收→清洗','清洗→灌装','盖、膜验收→消毒','消毒→封口','冰糖验收→调配','调配→灌装','水处理→调配','水处理→预处理','水处理→清洗'];
   assert.deepEqual(chart.edges.map(e=>e.from+'→'+e.to).sort(),expectedLinks.sort());
   assert.deepEqual(chart.splits,['水处理']);assert.equal(chart.joins.length,5);
   assert.equal(chart.edges.filter(e=>e.path.length>1).length,2);
   assert.ok(chart.descriptionOnly.includes('杀菌、冷却'));assert.ok(chart.diagramOnly.includes('杀菌'));
  }
  if(id==='F02'){
   const image=doc.drawing.pages.find(p=>p.page===24&&p.images>0).raster;
   assert.equal(image.boxes.length,18);
   const aligned=doc.drawing.pages.find(p=>p.page===24).image;
   assert.ok(aligned,'需配置本地 C5 OCR 模型与 Python 运行环境');
   assert.equal(aligned.nodes.length,18);assert.equal(aligned.held.length,2);
   assert.ok(aligned.held.some(a=>a.from==='P24:B16'&&a.to==='P24:B15'&&a.direction==='向右'));
   assert.deepEqual(aligned.nodes.filter(n=>n.role==='异常处置').map(n=>n.label),['不合格','拒收/让步接收']);
   assert.equal(aligned.nodes.filter(n=>n.role==='控制说明').length,2);
   const named=['原料验收→原料存放→生产领料→过筛→黄油融化→配料→打料、搅拌→成型→烘烤→冷却→包装','包材验收→包材存放→包材领用'].flatMap(s=>{const a=s.split('→');return a.slice(1).map((v,i)=>a[i]+'→'+v);});
   assert.deepEqual(aligned.edges.map(e=>e.from+'→'+e.to).sort(),named.sort());
   assert.equal(aligned.edges.filter(e=>e.aligned).length,6);
   const pairs=seq=>seq.slice(1).map((to,i)=>`P24:B${seq[i]}→P24:B${to}`);
   assert.deepEqual(image.links.map(a=>a.from+'→'+a.to).sort(),[...pairs([1,4,7,9,11,12,13,14,16,17,18]),...pairs([3,5,8,10]),...pairs([16,15])].sort());
  }
  if(id==='F04'){
   const witness=inputs.F04;
   const [page]=doc.drawing.pages;
   assert.ok(page?.derived,'DOCX 自动版面未还原，检查 LibreOffice');
   assert.equal(page.derived.refs.length,19);assert.equal(page.derived.sha256.length,64);
   assert.equal(doc.drawing.sheets.filter(x=>x.onDiagram&&x.descriptions.length&&x.cells.length).length,13);
   assert.ok(page.review.routes.some(r=>r.downstream.some(e=>e.to==='运输')));
   const chain=s=>{const a=s.split('→');return a.slice(1).map((v,i)=>a[i]+'→'+v);};
   const oracle=['原辅料验收→原辅料储存→原辅料处理→称量/溶胶→制丸→定型→干燥→洗丸→挑选→装瓶→外包装→入库→运输','原辅料处理→称量/配液→制丸','内包装材料验收→内包装材料储存→内包装材料消毒→装瓶','外包装材料验收→外包装材料储存→外包装'].flatMap(chain);
   assert.deepEqual(page.vector.edges.map(e=>e.from+'→'+e.to).sort(),oracle.sort());
   assert.equal(page.vector.edges.filter(e=>e.junction).length,4);
   assert.equal(page.review.components,1);assert.equal(page.review.cycle,false);assert.equal(page.review.joins.length,3);
   assert.equal(page.vector.unresolved.length,0);assert.equal(page.review.isolated.length,0);
   assert.equal(initialDraft([{...witness,excluded:[page.derived.refs[0].locator]}],scope).documents[0].drawing.pages.length,0);
   console.log('layout witness',oracle.length,'matched');
  }
  if(id==='F04'){assert.equal(doc.drawing.lines,25);assert.equal(doc.drawing.charts.length,0);}
  assert.ok(draft.batch.every(p=>!('drawing' in p)&&!('flow' in p)));
  if(id==='F04')assert.equal(doc.peers.filter(p=>p.items.length>1).length,3);
  if(id==='F02'){
   assert.equal(doc.settings.length,15);assert.equal(new Set(doc.settings.map(x=>x.product)).size,9);
   assert.equal(doc.pending.length,3);assert.equal(doc.settings.filter(x=>x.spec).length,12);
   assert.ok(doc.settings.every(x=>x.quote.replace(/\s/g,'').includes(x.value)&&x.quote.startsWith(x.product+' ')));
   assert.ok(draft.batch.every(p=>!('parameters' in p)&&!('settings' in p)));
   assert.ok(draft.documents[1].management.length);assert.ok(draft.products.every(p=>p.sources.length===1&&p.sources[0]==='F02'));}
  console.log('blank',ids.join('+'),JSON.stringify({products:draft.products.length,materials,steps:doc.steps.length,textEdges:doc.flow.edges.length,drawingEdges:doc.drawing.charts.reduce((n,c)=>n+c.edges.length,0)+doc.drawing.pages.reduce((n,p)=>n+(p.image?.edges.length||0)+(p.vector?.edges.length||0),0),parameters:doc.parameters.length,batch:draft.batch.length,management:draft.documents.flatMap(d=>d.management).length}));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
