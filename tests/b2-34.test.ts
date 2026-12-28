import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parseEvidence,extractEvidence} from '../src/modules/professional/facts/documents';
import {initialDraft,taskProjection} from '../src/modules/professional/facts/initialDraft';
import {separateInformation,inputDigestOf} from '../src/modules/professional/facts/infoIdentity';
import type {StudyParsedAnchor} from '../src/lib/studyParsers';
import {safeCallbackUrl,withCallback} from '../src/shared/authRedirect';
import {buildPrefill} from '../src/modules/professional/facts/prefill';

const scope={tenant:'local',enterprise:'local',plan:'b2-plan'};
function anchor(at:string,raw:string,hold:string|null=null):StudyParsedAnchor{
  return {at,raw,position:0,heading:'',field:null,hold,contentRole:null,valueState:null,locatorKind:at.startsWith('T')?'TABLE_CELL':'PARAGRAPH',locator:{}};
}
function wrap(payload:Awaited<ReturnType<typeof extractEvidence>>,over:Record<string,unknown>={}){
  return {id:'e1',series:'D1',planId:scope.plan,current:true,eligible:true,revision:1,productId:null,payload,excluded:[] as string[],...over};
}
const assertAnchors=(r:{batch:{source:{blocks:{locator:string;text:string}[]}}},items:{locator:string;quote:string;offset:number;basis?:string}[])=>{
  const map=new Map(r.batch.source.blocks.map(b=>[b.locator,b.text]));
  for(const x of items){
    assert.equal(map.get(x.locator)?.slice(x.offset,x.offset+x.quote.length),x.quote,`anchor mismatch at ${x.locator}`);
    if(x.basis)assert.ok(map.has(x.basis),`missing basis ${x.basis}`);
  }
};

test('B2-3 横向合并键值表、多级表头父子列与表头 hold 清理',()=>{
  const anchors:StudyParsedAnchor[]=[
    anchor('p1','5终产品描述'),
    anchor('T1R1C1','产品名称','表头'),anchor('T1R1C2','抹茶粉'),
    anchor('p2','8.危害控制计划'),
    anchor('T2R1C1','关键控制点名称','表头'),anchor('T2R1C2','显著危害','表头'),anchor('T2R1C3','关键限值','表头'),anchor('T2R1C4','监 控','表头'),anchor('T2R1C8','纠正措施','表头'),
    anchor('T2R2C4','监控项目','表头'),anchor('T2R2C5','监控方法','表头'),anchor('T2R2C6','监控频次','表头'),anchor('T2R2C7','监控人','表头'),
    anchor('T2R3C1','CCP1：杀菌'),anchor('T2R3C2','致病菌'),anchor('T2R3C3','温度≥80℃'),anchor('T2R3C4','温度'),anchor('T2R3C5','测温'),anchor('T2R3C6','每小时'),anchor('T2R3C7','操作员'),anchor('T2R3C8','停机'),
  ];
  const r=extractEvidence(Buffer.from('b2-structure'),{tenant:scope.tenant,enterprise:scope.enterprise,plan:scope.plan,title:'HACCP计划.docx',version:'1',document:'D1'},{status:'PARSED',issues:[],parser:'fixture',anchors});
  const c5=r.contexts[r.batch.source.blocks.findIndex(b=>b.text==='测温')];
  assert.equal(c5.column,'监 控 / 监控方法');assert.equal(c5.hold,'');
  const info=separateInformation('REVIEW',[wrap(r)],scope);
  assert.ok(info.facts.some(x=>x.kind==='产品名称'&&x.value==='抹茶粉'));
  assert.ok(info.judgments.some(x=>x.kind==='CCP判定'&&x.code==='CCP1'&&x.subject==='杀菌'));
  assert.ok(info.judgments.some(x=>x.kind==='监控方法'&&x.value==='测温'&&x.subject==='杀菌'&&x.code==='CCP1'));
  assert.ok(info.judgments.some(x=>x.kind==='关键限值'&&x.value==='温度≥80℃'));
  assertAnchors(r,info.facts);assertAnchors(r,info.judgments);
});

test('B2-3 编号工序 CCP 标注与净工序事实精确锚定分离',()=>{
  const anchors:StudyParsedAnchor[]=[anchor('p0','HACCP计划'),anchor('p1','6.2生产工艺流程描述'),anchor('p2','（1）收料'),anchor('p3','（2）气流灭菌（CCP1）'),anchor('p4','1.1 子条款不是工序')];
  const r=extractEvidence(Buffer.from('b2-mark'),{tenant:scope.tenant,enterprise:scope.enterprise,plan:scope.plan,title:'HACCP计划.docx',version:'1',document:'D1'},{status:'PARSED',issues:[],parser:'fixture',anchors});
  const file=wrap(r),d=initialDraft([file],scope),info=separateInformation('CREATE',[file],scope);
  assert.deepEqual(d.documents[0].steps.map(s=>s.items[0]),['收料','气流灭菌']);
  assert.deepEqual(info.facts.filter(x=>x.kind==='工序').map(x=>x.value),['收料','气流灭菌']);
  assert.equal(info.judgments.filter(x=>x.kind==='工序CCP标注'&&x.code==='CCP1'&&x.subject==='气流灭菌').length,1);
  assert.ok(!info.facts.some(x=>/CCP/i.test(x.value)));
  assertAnchors(r,info.facts);assertAnchors(r,info.judgments);
});

let f07Payload:Awaited<ReturnType<typeof parseEvidence>>|undefined;
async function loadF07(){
  if(f07Payload)return f07Payload;
  const file=path.join(process.cwd(),'benchmark/samples/CN04/CN04_matcha_hazard_control_plan.docx');
  f07Payload=await parseEvidence(fs.readFileSync(file),{...scope,title:'CN04_matcha_hazard_control_plan.docx',version:'1',document:'D1'});
  return f07Payload;
}

test('F07 抹茶原件：分类辅助、2 原料、20 净工序与三类身份完整还原',{timeout:180000},async t=>{
  const payload=await loadF07();
  assert.equal(payload.batch.source.kind,'plan');
  const file=wrap(payload),draft=initialDraft([file],scope);
  assert.equal(draft.products.length,1);assert.equal(draft.products[0].name,'抹茶粉');
  assert.deepEqual(draft.materials,['茶鲜叶','碾茶']);assert.equal(draft.packagingMaterials.length,4);
  assert.equal(draft.documents[0].steps.length,20);
  assert.ok(draft.documents[0].steps.every(s=>(s.items[0]||'').indexOf('CCP')<0));
  assert.equal(draft.batch.length,0);
  assert.ok(draft.products[0].holds.some(h=>h.includes('抹茶粉')&&h.includes('抹茶')));

  for(const mode of ['CREATE','REVIEW','UPDATE']){
    const proj=taskProjection(mode,[file],scope),info=separateInformation(mode,[file],scope);
    if(mode==='CREATE'){
      assert.equal(proj.draft?.products[0]?.name,'抹茶粉');
      assert.ok(!info.facts.some(x=>/CCP判定|OPRP判定|关键限值|工序CCP标注|显著危害|监控方法/.test(x.kind)));
      assert.ok(!info.facts.some(x=>x.value.includes('125-140')));
    }else{
      assert.equal(proj.draft,null);assert.equal(proj.sources.length,1);
      assert.equal(proj.sources[0].role,mode==='REVIEW'?'待审原文':'更新基准候选');
    }
    assert.equal(info.judgments.filter(x=>x.kind==='CCP判定').length,2);
    assert.equal(info.judgments.filter(x=>x.kind==='OPRP判定').length,3);
    assert.equal(info.judgments.filter(x=>x.kind==='关键限值').length,2);
    assert.equal(info.judgments.filter(x=>x.kind==='工序CCP标注').length,2);
    assert.ok(info.facts.every(x=>x.identity==='ENTERPRISE_FACT'&&x.adoptable));
    assert.ok(info.judgments.every(x=>x.identity==='ENTERPRISE_JUDGMENT'&&!x.adoptable));
    assertAnchors(payload,info.facts);assertAnchors(payload,info.judgments);
    assert.equal(new Set([...info.facts,...info.judgments].map(x=>x.id)).size,info.facts.length+info.judgments.length);
    const factIds=new Set(info.facts.map(x=>x.id)),judIds=new Set(info.judgments.map(x=>x.id));
    for(const a of info.assessments){
      assert.equal(a.identity,'SYSTEM_ASSESSMENT');assert.equal(a.adopted,false);assert.equal(a.inputDigest,info.inputDigest);
      assert.ok(a.basedOn.every(id=>factIds.has(id)));assert.ok(a.comparedWith.every(id=>judIds.has(id)));
    }
  }
  const info=separateInformation('REVIEW',[file],scope);
  const cross=info.assessments.find(a=>a.subject.includes('交叉核对'));
  assert.ok(cross);
  const pages=draft.documents[0].drawing.pages;
  if(pages.length){
    assert.equal(pages[0].derived?.image,true);assert.equal(pages[0].raster?.boxes.length,22);assert.equal(pages[0].raster?.links.length,21);
    assert.equal(pages[0].image?.nodes.filter(n=>n.scoreHold).length,2);
    const rep=cross!.report as {diagramOnly:{label:string}[];descriptionOnly:{label:string}[]};
    assert.ok(rep.diagramOnly.some(x=>x.label==='紫外杀菌'));
    assert.ok(rep.descriptionOnly.some(x=>x.label==='原料、包材验收'));
  }else t.diagnostic('本地 OCR 版面环境不可用：已验证结构与原判断还原，跳过位图图面数值断言');
});

test('B2-4 inputDigest 随事实变化并驱动快照过期识别',async()=>{
  const payload=await loadF07(),file=wrap(payload);
  const before=separateInformation('UPDATE',[file],scope);
  const target=before.facts.find(x=>x.kind==='工序')!;
  const after=separateInformation('UPDATE',[wrap(payload,{excluded:[target.locator]})],scope);
  assert.notEqual(after.inputDigest,before.inputDigest);
  assert.ok(after.facts.filter(x=>x.kind==='工序').length<before.facts.filter(x=>x.kind==='工序').length);
  const tampered=inputDigestOf(before.facts.map((f,i)=>i===0?{...f,value:f.value+'x'}:f),before.judgments);
  assert.notEqual(tampered,before.inputDigest);
});

test('B2 反例：跨计划、跨企业、非现行版本、模板与示例全部隔离',async()=>{
  const payload=await loadF07(),base=wrap(payload);
  assert.equal(separateInformation('REVIEW',[wrap(payload,{planId:'other-plan'})],scope).facts.length,0);
  const foreignBatch={...payload.batch,source:{...payload.batch.source,tenant:'other-tenant'}};
  assert.equal(separateInformation('REVIEW',[wrap({...payload,batch:foreignBatch})],scope).facts.length,0);

  const old=wrap(payload,{id:'v1',revision:1,current:false});
  const latestPayload={...payload,batch:{...payload.batch,source:{...payload.batch.source,version:'2'}}};
  const latest=wrap(latestPayload,{id:'v2',revision:2});
  const versions=separateInformation('REVIEW',[old,latest],scope);
  assert.ok(versions.facts.length>0&&versions.facts.every(x=>x.revision===2));

  for(const title of ['HACCP计划模板.docx','HACCP计划示例.docx','作废HACCP计划.docx']){
    const r=extractEvidence(Buffer.from(title),{...scope,title,version:'1',document:'T1'},{status:'PARSED',issues:[],parser:'fixture',anchors:[anchor('p1',title),anchor('p2','产品名称：不该出现'),anchor('p3','（1）杀菌（CCP1）')]});
    assert.equal(separateInformation('REVIEW',[wrap(r,{series:'T1'})],scope).facts.length,0);
  }
});

test('B2 入口业务意图不随文件辅助分类改变，原判断不进入 CREATE 草稿',async()=>{
  const payload=await loadF07();
  for(const kind of ['plan','record'] as const){
    const cloned={...payload,batch:{...payload.batch,source:{...payload.batch.source,kind}}};
    const file=wrap(cloned),d=initialDraft([file],scope),info=separateInformation('CREATE',[file],scope);
    assert.equal(d.products.length,1);assert.equal(d.documents[0].steps.length,20);
    assert.equal(info.facts.filter(x=>x.kind==='工序').length,20);
    assert.equal(taskProjection('REVIEW',[file],scope).draft,null);
    assert.ok(!('judgments' in (d as object)));
    assert.ok(info.judgments.every(j=>!j.adoptable));
  }
});

test('PlanAssessment 模型与迁移强制 SYSTEM_ASSESSMENT 身份且独立于事实声明',()=>{
  const schema=fs.readFileSync(path.join(process.cwd(),'prisma/schema.prisma'),'utf8');
  const sql=fs.readFileSync(path.join(process.cwd(),'prisma/migrations/20261224120000_plan_assessment/migration.sql'),'utf8');
  assert.match(schema,/model PlanAssessment \{[\s\S]*identity\s+String/);
  assert.match(sql,/CHECK \("identity" = 'SYSTEM_ASSESSMENT'\)/);
  assert.match(sql,/ON DELETE CASCADE/);
  const route=fs.readFileSync(path.join(process.cwd(),'src/app/api/plans/[id]/assessments/route.ts'),'utf8');
  assert.ok(!route.includes('db.product.create')&&!route.includes('db.product.update')&&!route.includes('db.planEvidence.update'));
  assert.match(route,/identity:'SYSTEM_ASSESSMENT'/);
});

test('登录注册回跳保留三个入口路径且拦截外站开放重定向',()=>{
  for(const p of ['/plans/new','/plans/review','/plans/update']){
    assert.equal(safeCallbackUrl(p),p);
    assert.equal(withCallback('/login',p),`/login?callbackUrl=${encodeURIComponent(p)}`);
  }
  assert.equal(safeCallbackUrl('https://evil.example/x'),'/dashboard');
  assert.equal(safeCallbackUrl('//evil.example'),'/dashboard');
  assert.equal(safeCallbackUrl('/\\evil.example'),'/dashboard');
  assert.equal(safeCallbackUrl(null),'/dashboard');
});

test('预填只带客观事实：产品级字段与原料级分离、包材不进配方、不带原 CCP/CL',()=>{
  const anchors:StudyParsedAnchor[]=[
    anchor('p2','4.1原料描述'),
    anchor('T4R1C1','物料名称','表头'),anchor('T4R1C3','茶鲜叶'),
    anchor('p3','5.2 包装材料描述'),
    anchor('T5R1C1','物料名称','表头'),anchor('T5R1C2','食品级复合膜袋/卷膜'),
    anchor('T9R1C1','产品名称','表头'),anchor('T9R1C2','抹茶粉'),
    anchor('T9R2C1','主要原料及辅料','表头'),anchor('T9R2C2','遮阴栽培的茶树鲜叶，无添加辅料。'),
    anchor('T9R9C1','保质期','表头'),anchor('T9R9C2','12个月'),
    anchor('T9R10C1','预期用途','表头'),anchor('T9R10C2','直接冲泡饮用'),
    anchor('p20','6.2生产工艺流程描述'),
    anchor('p21','（1）原料验收'),anchor('p22','（2）蒸汽杀青'),anchor('p23','（3）气流灭菌（CCP1）'),
    anchor('T11R1C1','关键控制点名称','表头'),anchor('T11R3C1','CCP1：灭菌'),anchor('T11R3C3','灭菌温度：125-140℃'),
  ];
  const r=extractEvidence(Buffer.from('x'),{...scope,title:'HACCP计划.docx',version:'1',document:'D1'},{status:'PARSED',issues:[],parser:'fixture',anchors});
  const file=wrap(r);
  const b=buildPrefill([file],scope);
  assert.equal(b.product.name?.value,'抹茶粉');
  assert.equal(b.product.productDescription?.value,'遮阴栽培的茶树鲜叶，无添加辅料。');
  assert.equal(b.product.intendedUse?.value,'直接冲泡饮用');
  assert.equal(b.product.shelfLifeAndStorage?.value,'12个月');
  assert.match(b.product.shelfLifeAndStorage?.source.locator||'',/^T9R9/);
  assert.ok(b.product.packagingType?.value.includes('食品级复合膜袋/卷膜'));
  assert.deepEqual(b.ingredients.map(x=>x.value),['茶鲜叶']);
  assert.deepEqual(b.steps.map(x=>x.value),['原料验收','蒸汽杀青','气流灭菌']);
  assert.match(b.steps[0].source.locator,/^p21\b/);
  assert.ok(b.excludedJudgments.some(x=>x.includes('CCP')));
  assert.ok(b.notes.some(x=>x.includes('CCP/OPRP')));
  assert.ok(!JSON.stringify(b).includes('125-140℃'));
});
