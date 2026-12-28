import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {initialDraft,taskProjection} from '../src/modules/professional/facts/initialDraft';
import {taskInput} from '../src/domain/plan/planIntent';
test('B2：仅更新允许选择基准，未知入口拒绝，旧客户端不改写历史模式',()=>{
 assert.equal(taskInput('REVIEW','id'),null);assert.equal(taskInput('CREATE','id'),null);
 assert.equal(taskInput('UPDATE','id')?.base,'id');assert.equal(taskInput('record',undefined),null);
 assert.equal(taskInput(undefined,undefined)?.mode,null);
});
test('B2：同一份误标记录按任务投影，不能跨模式继承或覆盖原文',()=>{
 const scope={tenant:'t',enterprise:'e',plan:'plan'};
 const payload=fixture([['p1','监控记录'],['p2','产品名称：甲产品'],['p3','原计划CCP2']]);
 const f={id:'d',series:'d',revision:1,current:true,eligible:true,planId:scope.plan,productId:null,payload};
 assert.equal(payload.batch.source.kind,'record');
 const original=JSON.stringify(payload);
 const d=taskProjection('CREATE',[f],scope).draft!;
 assert.equal(d.products[0].name,'甲产品');assert.equal(d.batch.length,0);
 for(const mode of ['REVIEW','UPDATE']){
  const r=taskProjection(mode,[f],scope);assert.equal(r.draft,null);
  assert.equal(r.sources[0].role,mode==='REVIEW'?'待审原文':'更新基准候选');
  assert.equal(taskProjection(mode,[{...f,planId:'other'}],scope).sources.length,0);
  assert.equal(taskProjection(mode,[{...f,current:false}],scope).sources.length,0);
 }
 assert.equal(JSON.stringify(payload),original);
});
import {drawingEvidence} from '../src/modules/professional/facts/drawing';
import {compareDirections,reviewFlow} from '../src/modules/professional/facts/flowReview';
import {vectorFlow,rasterFlow} from '../src/modules/professional/facts/pdfFlow';
import {alignImage,checkSheets,relatedSteps} from '../src/modules/professional/facts/flowAlignment';
test('名称仅提示完整拆分、唯一简称，不强并歧义和否定',()=>{
 assert.deepEqual(relatedSteps('打料、搅拌',['打料','搅拌']),['打料','搅拌']);
 assert.deepEqual(relatedSteps('生产领料',['生产领用拆包']),['生产领用拆包']);
 assert.deepEqual(relatedSteps('包装',['包装/分装','包装/贴标']),[]);
 assert.deepEqual(relatedSteps('包装',['未采用/包装']),[]);
 assert.deepEqual(relatedSteps('杀菌、冷却',['杀菌']),[]);
});
test('独立合成图：左右箭头、单折线、无箭头和悬空端点',()=>{
 function sample(reverse=false,bend=false,head=true,gap=3){
  const data=new Uint8Array(220*130*3).fill(255);
  function pixel(x:number,y:number,red=false){data.set([red?255:0,0,0],3*(220*y+(reverse?219-x:x)));}
  function box(x:number,y:number){for(let i=0;i<=60;i++){pixel(x+i,y);pixel(x+i,y+24);}for(let i=0;i<=24;i++){pixel(x,y+i);pixel(x+60,y+i);}}
  box(10,bend?10:70);box(145,70);
  if(bend)for(let y=37;y<=82;y++)pixel(40,y,true);
  for(let x=bend?40:70+gap;x<=142;x++)pixel(x,82,true);
  if(head)for(let i=1;i<=6;i++){pixel(142-i,82-i,true);pixel(142-i,82+i,true);}
  return rasterFlow(3,{width:220,height:130,kind:2,data});
 }
 assert.equal(sample()?.links[0].from,'P3:B1');assert.equal(sample(true)?.links[0].from,'P3:B2');
 assert.equal(sample(false,true)?.links[0].to,'P3:B2');
 assert.equal(sample(false,false,false),undefined);assert.equal(sample(false,false,true,18),undefined);
});
test('框中文字低分、处置、限值、否定不得接入工序；无模型只保留几何',()=>{
 const box={x:1,y:1,right:30,bottom:20};
 const boxes=['a','b'].map(id=>({...box,id}));
 const page={page:1,images:1,paths:0,raster:{width:120,height:120,boxes,links:[{id:'arrow',from:'a',to:'b',x:4,y:30,bottom:50}]}};
 assert.equal(alignImage(page,[],[]),undefined);
 const image=(text:string,score=1)=>alignImage({...page,ocr:[{...boxes[0],text,score},{...boxes[1],text:'包装',score:1}]},['冷却','包装'],[])!;
 for(const name of ['拒收','返工包装','CCP温度','未采用冷却','是否包装？'])assert.equal(image(name).edges.length,0);
 const low=image('冷却',0.6);assert.equal(low.held.length,0);assert.equal(low.edges.length,1);assert.equal(low.edges[0].scoreHold,true);assert.equal(low.edges[0].aligned,false);
 assert.equal(image('冷部',0.6).held.length,1);assert.equal(image('冷却').edges[0].aligned,true);
});
test('控制点列不跨表继承，不将简写强并为描述工序',()=>{
 const rows=checkSheets([{locator:'T1R1C1 #1',text:'关键控制点'},{locator:'T1R3C1 #3',text:'杀菌\nCCP1'},{locator:'T2R3C1 #4',text:'冷却'}],[{name:'杀菌、冷却',locator:'段落8'}],['杀菌']);
 assert.equal(rows.length,2);assert.equal(rows[0].cells.length,1);assert.equal(rows[0].descriptions.length,0);
});
test('同名异节点、孤点、回路和物料身份边界',()=>{
 const nodes=['糖验收','称量','称量','混合','冷却','待查'].map((label,i)=>({label,locator:String(i)}));
 const edges=[[0,1],[1,3],[2,3],[3,4]].map(([a,b])=>({from:nodes[a].label,to:nodes[b].label,start:String(a),end:String(b)}));
 const r=reviewFlow(nodes,edges,['糖']);assert.equal(r.components,2);assert.deepEqual(r.isolated,['待查']);assert.equal(r.cycle,false);
 assert.equal(r.routes[0].material,'糖');assert.deepEqual(r.routes[0].ids,['0','1','3']);assert.deepEqual(r.joins,['混合']);
 assert.equal(reviewFlow(nodes,[...edges,{from:'冷却',to:'混合',start:'4',end:'3'}]).cycle,true);
});
test('跨文档仅对照同范围明确主线，不替企业判错',()=>{
 const doc=(source:string,from:string,to:string,owner='A',kind='主线')=>({source,owner,needsReview:false,flow:{edges:[{from,to,kind,locator:'L1'}]}});
 const a=doc('a','加热','冷却'),b=doc('b','冷却','加热');
 assert.equal(compareDirections([a,b]).length,1);
 assert.equal(compareDirections([a,{...b,needsReview:true},{...b,owner:'B'},doc('c','冷却','加热','A','返工')]).length,0);
});
test('无箭头、仅文本排列及全白图片不生成连接',()=>{
 const runs=['工艺流程图','验收','混合','包装'].map((str,i)=>({str,x:100,y:200-40*i,width:30,height:10}));
 assert.equal(vectorFlow(1,runs,[{id:'L1',ops:[13,14],v:[115,158,115,139]}]),undefined);
 assert.equal(rasterFlow(1,{width:120,height:120,kind:2,data:new Uint8Array(43200).fill(255)}),undefined);
});
import {xml2js} from 'xml-js';
test('4A 图形反向、歧义分支、双向箭头和同名节点不混用',()=>{
 const shape=(x:number,w:number,name:string,arrow='')=>`<wps:wsp><wps:spPr><a:xfrm><a:off x="${x}" y="0"/><a:ext cx="${w}" cy="${name?100000:0}"/></a:xfrm><a:prstGeom prst="${name?'rect':'line'}"/><a:ln>${arrow}</a:ln></wps:spPr><w:t>${name}</w:t></wps:wsp>`;
 const head='<a:headEnd type="triangle"/>',tail='<a:tailEnd type="triangle"/>';
 const parse=(s:string)=>drawingEvidence(xml2js(`<wpg:wgp>${shape(0,100000,'混合')}${s}${shape(300000,100000,'混合')}</wpg:wgp>`,{compact:false}) as import('xml-js').Element).charts[0].edges;
 const one=parse(shape(100000,200000,'',head));assert.equal(one[0].start,'word/document.xml:G1:S3');assert.notEqual(one[0].end,one[0].start);
 assert.equal(parse(shape(100000,200000,'',head+tail)).length,0);
 const leg=shape(100000,100000,''),end=shape(200000,100000,'',tail);
 assert.equal(parse(leg+end).length,1);assert.equal(parse(leg+leg+end).length,0);
});
test('空白计划：同名不同规格不串参，显式分流、投入和汇合有原文',()=>{
 const scope={tenant:'t',enterprise:'e',plan:'plan'};
 const file=(series:string,text:string[],revision=1)=>{
  const payload=fixture(text.map((s,i)=>['p'+i,s]));Object.assign(payload.batch.source,{document:series,version:String(revision)});
  return {id:series+revision,series,revision,current:true,eligible:true,planId:scope.plan,productId:null,payload};
 };
 const make=(id:string,spec:string,value:string)=>file(id,['HACCP计划','产品名称：甲产品','规格：'+spec,'主线：投料→加热→包装','支线：投料→冷混→包装','投入：包材→包装','加热：'+value]);
 const a=make('a','10g','80℃'),b=make('b','20g','70℃'),c=make('c','10g','90℃');
 const r=initialDraft([a,b,c,{...make('d','10g','10℃'),planId:'其他'},file('tpl',['模板','产品名称：乙产品']),file('manual',['管理手册','车间：A车间','产品名称：乙产品'])],scope);
 assert.equal(r.products.length,2);assert.deepEqual(r.products[0].parameters.map(p=>p.value),['80℃','90℃']);assert.equal(r.products[0].conflicts.length,1);assert.equal(r.products[1].conflicts.length,0);
 assert.deepEqual(r.documents[0].flow.splits,['投料']);assert.deepEqual(r.documents[0].flow.joins,['包装']);assert.equal(r.documents[0].flow.edges.length,5);assert.equal(r.documents[3].range.level,'场所');assert.equal(r.batch.length,0);
 assert.equal(initialDraft([a,file('a',['模板'],2)],scope).products.length,0);
 assert.equal(initialDraft([{...a,excluded:[a.payload.batch.source.blocks[1].locator]}],scope).products.length,0);
 const detail=initialDraft([make('equipment','10g','设备甲机，设定80℃')],scope).documents[0];
 assert.equal(detail.parameters[0].device,'甲机');assert.equal(detail.parameters[0].role,'设定');assert.equal(detail.inputs[0].matched,false);
 assert.equal(initialDraft([make('mixed','10g','设定80℃，实测79℃')],scope).documents[0].parameters[0].role,'性质待核');
 const multi=initialDraft([file('m',['产品名称：甲产品','产品名称：乙产品','规格：10g','工艺流程：投料→加热','加热：70℃'])],scope);
 assert.equal(multi.products.length,2);assert.equal(multi.products.flatMap(p=>p.parameters).length,0);
});
import {parseEvidence,extractEvidence} from '../src/modules/professional/facts/documents';
import type {StudyParsedAnchor} from '../src/lib/studyParsers';
function fixture(rows:[string,string,string?,number?][]){
 const anchors:StudyParsedAnchor[]=rows.map(([at,raw,hold,page],position)=>({at,raw,position,heading:'',hold:hold||null,field:null,contentRole:null,valueState:null,locatorKind:page?'PDF_LINE':at.startsWith('T')?'TABLE_CELL':'PARAGRAPH',locator:{page}}));
 return extractEvidence(Buffer.from('test'),{...ctx,document:'d',title:'企业声明.docx',version:'1'},{status:'PARSED',issues:[],parser:'fixture',anchors});
}
test('3A-3F：跨文件对象只合并当前精确产品范围，版本、记录与相似产品隔离',()=>{
 const p={id:ctx.product,name:'甲产品',ingredients:[{id:'m1',name:'米'},{id:'m2',name:'糖'}],processSteps:[{id:'s',name:'加热'}]};
 const scope={tenant:'t',enterprise:'e',plan:'plan'};
 function file(series:string,rows:Parameters<typeof fixture>[0],revision=1,productId:string|null=p.id){
  const payload=fixture(rows);Object.assign(payload.batch.source,{document:series,version:String(revision)});
  return {id:series+revision,series,revision,productId,current:true,eligible:true,payload};
 }
 const recipe=file('配方',[['a','HACCP计划'],['T1R1C1','成分'],['T1R1C2','1.甲产品：米、糖；']],2);
 const obj=buildObjects([p],[recipe,file('配方',[['a','企业声明'],['b','加热：70℃']]),file('乙',[['a','HACCP计划'],['b','加热：85℃']],1,'乙'),file('混',[['a','产品名称：乙产品'],['b','加热：95℃']]),file('模板',[['a','模板'],['b','加热：90℃']])],scope)[0];
 assert.deepEqual(obj.sources.map(x=>[x.series,x.revision]),[['配方',2]]);assert.equal(obj.ingredients.exactNameOverlap,2);assert.equal(obj.ingredients.extracted.length,1);assert.equal(obj.process.candidates.length,0);assert.equal(obj.conflicts.length,1);
 const c=buildObjects([p],[file('one',[['a','企业声明'],['b','包装方式：瓶装']]),file('two',[['a','企业声明'],['b','包装方式：袋装']]),file('步骤',[['a','HACCP计划'],['b','工艺流程：投料→加热→包装'],['c','加热：80℃']])],scope)[0];
 assert.equal(c.conflicts.length,1);assert.equal(c.declarations.length,2);assert.deepEqual(c.process.candidates.map(x=>x.values),[['投料','加热'],['加热','包装'],['加热','80℃']]);
 const a=tableDoc('a','管理手册',reqRows),b=tableDoc('b','检查记录',logRows);
 const links=buildObjects([p],[a,b].map(batch=>({id:batch.source.document,series:batch.source.document,productId:p.id,current:true,eligible:true,revision:1,payload:{batch}})),scope)[0].controls;
 assert.equal(links[0].records,2);assert.equal(links[0].gaps.filter(g=>g.includes('缺少')).length,2);
});
test('专项：并列节点不串线，工序标题不吸收子条款',()=>{
 const r=fixture([['a','HACCP计划'],['b','加工工艺流程图'],['c','制浆     配液'],['d','混合'],['e','工艺描述'],['f','1. 制浆：'],['g','1.1检查设备'],['h','2、配液'],['i','3、混合']]);
 assert.deepEqual(r.professional.items.filter(x=>x.label==='流程图同行').map(x=>x.items),[['制浆','配液'],['混合']]);
 assert.deepEqual(r.batch.claims.filter(x=>x.predicate==='工序候选').map(x=>x.value),['制浆','配液','混合']);
 assert.equal(resolveK0(ctx,[r.batch]).facts.length,0);
});
test('专项：有明确填表动作才提示，不生成执行事实',()=>{
 for(const [title,verb,n] of [['管理手册','应',1],['管理手册','不应',0],['管理手册','无需',0],['模板','应',0],['管理手册','可选',0]] as const){
 const r=fixture([['a',title],['b',`库管员${verb}检查库温并填写《库温检查表》。`]]);
 assert.equal(r.professional.items.filter(x=>x.label==='表单关联候选').length,n);assert.equal(resolveK0(ctx,[r.batch]).controls.length,0);
 }
});
test('专项：配方候选不使用当前产品身份，否定及模板不进入候选',()=>{
 for(const [title,text,n] of [['HACCP计划','米、糖',1],['HACCP计划','米、不含糖',0],['模板','米、糖',0]] as const){
 const r=fixture([['p',title],['T1R1C1','成分'],['T1R1C2',`1.甲产品：${text}；`]]);
 const c=r.batch.claims.filter(x=>x.predicate==='配方候选');assert.equal(c.length,n);if(n){assert.equal(c[0].subject,'d');assert.equal(c[0].applies,'unknown');}
 assert.equal(resolveK0(ctx,[r.batch]).facts.length,0);
 }
});
test('C5 目录及表内编号不污染正文层级',()=>{
 const r=fixture([['p1','8运行'],['p2','8.8危害控制'],['p3','8.8.1预备步骤'],['p4','8.13管理\t88'],['T1R1C1','8.13管理'],['p5','正文'],['p6','9核对']]);
 assert.equal(r.stats.toc,1);assert.equal(r.stats.sections,4);assert.equal(r.contexts[5].section,'8运行 › 8.8危害控制 › 8.8.1预备步骤');assert.equal(r.contexts[6].section,'9核对');
});
test('C5 多行原文保留精确偏移，制度字段不变为声明',()=>{
 const r=fixture([['p1','文件编号：A-1\n生效日期：2026年\n包装方式：瓶装']]);
 assert.equal(r.batch.claims.length,3);assert.equal(resolveK0(ctx,[r.batch]).facts.length,1);
 for(const c of r.batch.claims)assert.equal(r.batch.source.blocks[0].text.slice(c.offset,c.offset+c.quote.length),c.quote);
});
test('C5 跨列标题与真正表头分离，换表不串列，多产品不确认',()=>{
 const r=fixture([['T1R1C1','产品描述','跨列待核'],['T1R2C1','产品名称'],['T1R2C2','包装方式'],['T1R3C1','甲'],['T1R3C2','瓶装'],['T1R4C1','乙'],['T1R4C2','袋装'],['T2R1C1','其他'],['T2R1C2','罐装'],['p1','预期用途：熟制']]);
 assert.equal(r.contexts[4].column,'包装方式');assert.equal(r.contexts[4].row,'甲');assert.equal(r.contexts[8].column,'');assert.equal(r.stats.linked,4);assert.equal(resolveK0(ctx,[r.batch]).facts.length,0);
});
test('C5 模板问题、示例段落及 PDF 跨页不能成为企业事实',()=>{
 const r=fixture([['p1','模板'],['T1R1C1','Products:'],['T1R1C2','List the final products']]);assert.equal(r.stats.prompts,1);assert.equal(r.batch.claims.length,0);
 const x=fixture([['p1','示例'],['p2','包装方式：瓶装'],['l1','预期用途：','',1],['l2','加热后食用','',2]]);assert.equal(x.batch.claims.length,1);assert.equal(resolveK0(ctx,[x.batch]).facts.length,0);
});
test('C5 相邻字段仅在同表同一行关联，公式值保留为参考',async()=>{
 const w=new ExcelJS.Workbook();const s=w.addWorksheet('声明');s.addRow(['企业声明']);s.addRow(['包装方式','袋装']);s.addRow(['预期用途',{formula:'"煮熟"',result:'煮熟'}]);
 const r=await parseEvidence(new Uint8Array(await w.xlsx.writeBuffer()),{...ctx,document:'d',title:'sample.xlsx',version:'1'});
 assert.equal(r.batch.claims.length,2);assert.match(r.origins[0].labelAt,/A2/);assert.deepEqual(resolveK0(ctx,[r.batch]).facts.map(f=>f.predicate),['packagingType']);
});
import {resolveK0} from '../src/modules/professional/facts/k0';
import {buildObjects} from '../src/modules/professional/facts/objects';
const ctx={tenant:'t',enterprise:'e',plan:'plan',product:'product'};
test('2A-C 组织、设备及复合成分分项，精确引用且不代填',()=>{
 const r=fixture([['p','管理手册'],['a','部门范围：行政部、生产部'],['b','外部过程：运输、检测'],['c','设备名称：筛粉机'],['d','品控部负责验证记录。'],['T1R1C1','2 成分'],['T1R1C2','1.甲：面粉、复配料（糖、盐）；\n2.乙：牛奶、糖。']]);
 const rows=r.professional.items;assert.deepEqual(rows.filter(x=>x.label==='配方行').map(x=>x.items),[['面粉','复配料（糖、盐）'],['牛奶','糖']]);
 for(const name of ['部门','外部过程','设备设施','职责描述','验证要求'])assert.ok(rows.some(x=>x.label===name),name);
 for(const x of rows)assert.equal(r.batch.source.blocks.find(b=>b.locator===x.locator)!.text.slice(x.offset,x.offset+x.quote.length),x.quote);
 assert.equal(resolveK0(ctx,[r.batch]).facts.length,0);
});
test('2B PDF 续行不拼配方，换页终止，隔离单值建议',()=>{
 const r=fixture([['a','产品名称 原辅料、配料','',1],['b','甲饼 糖、粉','',1],['c','干 霜、盐','',1],['d','乙饼 油、盐','',2],['e','包装方式：瓶装','',2]]);
 assert.deepEqual(r.professional.items.map(x=>x.label),['配方行','配方片段','包装方式']);assert.equal(resolveK0(ctx,[r.batch]).facts.length,0);
});
test('2B-C 跨行标签与同格成分、工艺描述分开定位，不重复拆原料',()=>{
 const r=fixture([['T1R1C1','产品名称\n及成分'],['T1R1C2','甲（米、水、糖）：以米、水、糖为原料，经调配、包装制成。']]);
 assert.deepEqual(r.professional.items.map(x=>x.items),[['米','水','糖'],['调配','包装']]);
});
function tableDoc(name:string,title:string,rows:string[][]){
 const r=fixture([['p',title],...rows.flatMap((row,i)=>row.map((v,j):[string,string]=>[`T1R${i+1}C${j+1}`,v]))]);r.batch.source.document=name;return r.batch;
}
const reqRows=[['程序编号','程序名称','控制编号','表单编号','必填字段','记录字段'],['P1','例行检查','C1','F1','时间、结果','时间']];
const logRows=[['记录编号','控制编号','表单编号','时间','结果'],['B1','C1','F1','10:00',''],['B1','C1','F1','','合格']];
test('2D-E 两份资料按显式编号关联，发现缺列，同编号不跨行凑齐',()=>{
 const a=tableDoc('a','管理手册',reqRows),b=tableDoc('b','检查记录',logRows);
 const k=resolveK0(ctx,[a,b]);assert.equal(k.controls.length,1);assert.equal(k.controls[0].procedures.length,1);
 assert.ok(k.questions.some(x=>x.includes('未见表单字段：结果')));assert.deepEqual(k.controls[0].observations.map(x=>x.missing),[['结果'],['时间']]);assert.equal(k.facts.length,0);
});
test('2E 模板、草案、未填值、其他表单不能补齐证据',()=>{
 const a=tableDoc('a','HACCP计划',reqRows);
 for(const title of ['检查记录 模板','检查记录 草案','检查记录 示例'])assert.equal(resolveK0(ctx,[a,tableDoc('b',title,logRows)]).controls[0].observations.length,0);
 const b=tableDoc('b','检查记录',[logRows[0],['B1','C1','F1','—','待填'],['B2','C1','F2','14:00','合格']]);assert.equal(resolveK0(ctx,[a,b]).controls[0].observations.length,0);
});
test('2E 英文模板表头可查但不生成运行证据',()=>{
 const r=fixture([['p','模板'],['T1R1C1','Date'],['T1R1C2','Time'],['T1R1C3','Verified By'],['T1R2C1','2020']]);assert.equal(r.professional.items.filter(x=>x.label==='表头字段').length,3);assert.equal(r.batch.claims.length,0);
});
async function parse(header:string,value='袋装',document='a',product:string|undefined='product'){
 const w=new ExcelJS.Workbook();const sheet=w.addWorksheet('说明');sheet.addRow([header]);sheet.addRow(['包装方式：'+value]);
 return (await parseEvidence(new Uint8Array(await w.xlsx.writeBuffer()),{...ctx,product:product||undefined,document,version:'1',title:'sample.xlsx'})).batch;
}
test('C5 XLSX 原文定位及跨产品隔离',async()=>{
 const batch=await parse('企业声明');const f=resolveK0(ctx,[batch]).facts[0];
 assert.equal(f.values[0],'袋装');assert.match(f.evidence[0].locator,/A2/);
 assert.equal(resolveK0({...ctx,product:'other'},[batch]).facts.length,0);
});
test('C5 参考、未定范围和否定输入不成为肯定事实',async()=>{
 for(const b of [await parse('模板 企业声明'),await parse('管理手册'),await parse('企业声明','未使用袋装'),await parse('未知来源'),await parse('企业声明','袋装','a','')])assert.equal(resolveK0(ctx,[b]).facts.length,0);
});
test('C5 计划和声明冲突；历史不覆盖现行',async()=>{
 const a=await parse('企业声明'),b=await parse('HACCP计划','瓶装','b');
 assert.equal(resolveK0(ctx,[a,b]).facts[0].state,'conflict');
 a.source.status='superseded';assert.deepEqual(resolveK0(ctx,[a,b]).facts[0].values,['瓶装']);
});
