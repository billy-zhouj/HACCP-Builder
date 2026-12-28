import {NextResponse} from 'next/server';
import {z} from 'zod';
import {Prisma} from '@prisma/client';
import {db} from '@/infra/db';
import {getCurrentUser} from '@/infra/session';
import {apiHandler} from '@/infra/apiHandler';
import {getAccessiblePlan,listActiveMemberships,membershipAllowsPlan,PLAN_CREATE_ROLES} from '@/modules/auth/access';
import {parseEvidence} from '@/modules/professional/facts/documents';
import {projectWithEvidence,resolveK0} from '@/modules/professional/facts/k0';
import {taskProjection} from '@/modules/professional/facts/initialDraft';
import {buildObjects} from '@/modules/professional/facts/objects';
import {separateInformation} from '@/modules/professional/facts/infoIdentity';

type Payload=Awaited<ReturnType<typeof parseEvidence>>;
type Params={params:{id:string}};
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
async function access(id:string){
  const user=await getCurrentUser();
  if(!user)return fail('请登录',401);
  const plan=await getAccessiblePlan(db,id,user.id);
  if(!plan)return fail('未找到计划',404);
  const writable=plan.userId===user.id||!!plan.organizationId&&(await listActiveMemberships(db,user.id,plan.organizationId)).some(m=>PLAN_CREATE_ROLES.has(m.role)&&membershipAllowsPlan(m,plan));
  const mode=plan.taskMode??'CREATE';
  const ref=plan.baselineId?await getAccessiblePlan(db,plan.baselineId,user.id):null;
  const baseline=!plan.baselineId?null:ref&&ref.siteId===plan.siteId&&ref.organizationId===plan.organizationId?
    {name:ref.name,at:plan.baselineAt,changed:ref.updatedAt.getTime()!==plan.baselineAt?.getTime(),products:await db.product.count({where:{planId:ref.id}})}:{unavailable:true};
  return {mode,baseline,actor:user.id,writable,scope:{tenant:plan.organizationId||plan.userId,enterprise:plan.organizationId||id,plan:id}};
}
export const GET=apiHandler(async (req:Request,{params:{id}}:Params)=>{
  const auth=await access(id);
  if(auth instanceof Response)return auth;
  const sourceId=new URL(req.url).searchParams.get('source');
  if(sourceId){
    const row=await db.planEvidence.findFirst({where:{id:sourceId,planId:id},select:{payload:true}});
    if(!row)return fail('资料不存在',404);
    const {batch,contexts,professional}=row.payload as Payload;
    if(new URL(req.url).searchParams.has('passages'))return NextResponse.json(professional?.items||[],{headers:{'Cache-Control':'private, no-store'}});
    return NextResponse.json(batch.source.blocks.map((b,i)=>({...b,context:contexts?.[i]})),{headers:{'Cache-Control':'private, no-store'}});
  }
  const products=await db.product.findMany({where:{planId:id},include:{ingredients:true,processSteps:true}});
  const rows=await db.planEvidence.findMany({where:{planId:id},orderBy:{revision:'desc'},include:{decisions:{orderBy:[{createdAt:'desc'},{id:'desc'}]}}});
  const seen=new Set<string>();
  const active:Payload['batch'][]=[];
  const files=rows.map(row=>{
    const {batch,status,issues,stats,origins,contexts}=row.payload as Payload;
    const contextByPosition=new Map(batch.source.blocks.map((b,i)=>[b.locator,contexts?.[i]]));
    const {blocks,...source}=batch.source;
    const current=!seen.has(row.series);
    seen.add(row.series);
    const eligible=current&&source.tenant===auth.scope.tenant&&source.enterprise===auth.scope.enterprise&&(!row.productId||products.some(p=>p.id===row.productId));
    const projection=resolveK0({...auth.scope,product:row.productId||undefined},[batch]);
    const key=(r:{locator:string;offset:number})=>JSON.stringify([r.locator,r.offset]);
    const references=new Set(projection.reference.map(key));
    const claims=batch.claims.map((c,i)=>({...c,context:contextByPosition.get(c.locator),origin:origins?.[i],reference:references.has(key(c)),decision:row.decisions.find(d=>d.position===i)?.decision}));
    if(eligible)active.push({...batch,claims:batch.claims.filter((_,i)=>claims[i].decision!=='dismiss')});
    const excerpts=(row.payload as Payload).professional?.items.length;
    return {excerpts,id:row.id,series:row.series,revision:row.revision,product:row.productId,current,eligible,source,status,issues,stats,count:blocks.length,claims};
  });
  const checks=products.map(p=>{
    const {k0,suggestions}=projectWithEvidence(p,{...auth.scope,scenario:'base',product:p.id},'C5',active);
    return {id:p.id,name:p.name,questions:k0.questions,suggestions:suggestions.map(({field,value})=>({field,value}))};
  });
  const inputs=rows.map((row,i)=>{
    const payload=row.payload as Payload;
    const {current,eligible,claims}=files[i];
    const batch={...payload.batch,claims:payload.batch.claims.filter((_,j)=>claims[j].decision!=='dismiss')};
    const excluded=claims.filter(c=>c.decision==='dismiss').map(c=>c.locator);
    const professional=payload.professional&&{...payload.professional,items:payload.professional.items.filter(x=>![x.locator,x.basis,...(x.refs||[]).map(r=>r.locator)].some(k=>excluded.includes(k)))};
    return {id:row.id,planId:row.planId,excluded,series:row.series,revision:row.revision,productId:row.productId,current,eligible,payload:{...payload,batch,professional}};
  });
  const create=auth.mode==='CREATE';
  const objects=create?buildObjects(products,inputs,auth.scope):[];
  return NextResponse.json({mode:auth.mode,baseline:auth.baseline,files,checks:create?checks:[],objects,...taskProjection(auth.mode,inputs,auth.scope),info:separateInformation(auth.mode,inputs,auth.scope),writable:auth.writable},{headers:{'Cache-Control':'private, no-store'}});
});
const review=z.object({source:z.string().min(1),position:z.number().int().nonnegative(),decision:z.enum(['confirm','dismiss','pending'])});
export const POST=apiHandler(async (req:Request,{params:{id}}:Params)=>{
  const auth=await access(id);
  if(auth instanceof Response)return auth;
  if(!auth.writable)return fail('仅可查看',403);
  if(req.headers.get('x-evidence')!=='C5')return fail('请从资料核实页操作',403);
  if(req.headers.get('content-type')?.startsWith('application/json')){
    if(auth.mode!=='CREATE')return fail('当前任务仅核对原文',403);
    const data=review.safeParse(await req.json().catch(()=>null));
    if(!data.success)return fail('核实输入无效');
    const {source,position,decision}=data.data;
    const row=await db.planEvidence.findFirst({where:{id:source,planId:id}});
    if(!row)return fail('资料不存在',404);
    const {batch}=row.payload as Payload;
    const c=batch.claims[position];
    if(!c||!row.productId||!await db.product.count({where:{id:row.productId,planId:id}}))return fail('产品范围未明确');
    const projection=resolveK0({...auth.scope,product:row.productId},[batch]);
    if(!projection.facts.some(f=>f.evidence.some(r=>r.locator===c.locator&&r.offset===c.offset)))return fail('参考资料不可确认');
    if(await db.planEvidence.count({where:{planId:id,series:row.series,revision:{gt:row.revision}}}))return fail('资料已经换版',409);
    await db.evidenceReview.create({data:{sourceId:source,actor:auth.actor,position,decision}});
    return NextResponse.json({saved:true});
  }
  const size=Number(req.headers.get('content-length'));
  if(!size||size>9*1024*1024)return fail('请上传不超过 8 MB 的文件',413);
  const form=await req.formData().catch(()=>null);
  const file=form?.get('file');
  const parsed=z.object({series:z.string().trim().min(1).max(80),product:z.string().max(100),previous:z.string().max(100)}).safeParse(Object.fromEntries(['series','product','previous'].map(k=>[k,form?.get(k)])));
  if(!parsed.success||!file||typeof file==='string'||!file.size||file.size>8*1024*1024||!/^\s*[^\\/\x00-\x1f]{1,180}\.(docx|xlsx|pdf)$/i.test(file.name))return fail('请检查资料编号和文件格式或大小');
  const {series,product,previous}=parsed.data;
  if(product&&auth.mode!=='CREATE')return fail('请上传完整计划，不绑定单一产品');
  if(product&&!await db.product.count({where:{planId:id,id:product}}))return fail('产品不属于此计划');
  const latest=await db.planEvidence.findFirst({where:{planId:id,series},orderBy:{revision:'desc'}});
  if((latest?.id||'')!==previous||latest&&latest.productId!==(product||null))return fail('资料编号已存在或范围变化，请刷新并选择换版',409);
  const revision=(latest?.revision||0)+1;
  const bytes=Buffer.from(await file.arrayBuffer());
  if(bytes.length<5)return fail('文件不完整');
  if(/\.pdf$/i.test(file.name)?bytes.toString('ascii',0,5)!=='%PDF-':bytes.readUInt16LE(0)!==0x4b50)return fail('文件内容与格式不符');
  let payload:Payload;
  try{payload=await parseEvidence(bytes,{...auth.scope,product:product||undefined,title:file.name,document:series,version:String(revision)});}
  catch{return fail('未能提取有效原文，请检查文件或转换为文本型文档。',422);}
  if(latest&&(latest.payload as Payload).batch.source.sha256===payload.batch.source.sha256)return fail('内容与当前版本相同',409);
  try{await db.planEvidence.create({data:{planId:id,series,revision,productId:product||null,payload,actor:auth.actor}});}
  catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')return fail('已有新版本，请刷新',409);throw e;}
  return NextResponse.json({revision},{status:201});
});
