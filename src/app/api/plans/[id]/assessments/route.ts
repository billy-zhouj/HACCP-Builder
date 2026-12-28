import {NextResponse} from 'next/server';
import {z} from 'zod';
import type {Prisma} from '@prisma/client';
import {db} from '@/infra/db';
import {getCurrentUser} from '@/infra/session';
import {apiHandler} from '@/infra/apiHandler';
import {getAccessiblePlan,listActiveMemberships,membershipAllowsPlan,PLAN_CREATE_ROLES} from '@/modules/auth/access';
import {parseEvidence} from '@/modules/professional/facts/documents';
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
  const scope={tenant:plan.organizationId||plan.userId,enterprise:plan.organizationId||id,plan:id};
  return {mode,scope,writable,actor:user.id};
}

async function currentInfo(planId:string,mode:string,scope:{tenant:string;enterprise:string;plan:string}){
  const products=await db.product.findMany({where:{planId},select:{id:true}});
  const rows=await db.planEvidence.findMany({where:{planId},orderBy:{revision:'desc'},include:{decisions:{orderBy:[{createdAt:'desc'},{id:'desc'}]}}});
  const seen=new Set<string>();
  const inputs=rows.map(row=>{
    const payload=row.payload as Payload,{batch}=payload,current=!seen.has(row.series);
    seen.add(row.series);
    const eligible=current&&batch.source.tenant===scope.tenant&&batch.source.enterprise===scope.enterprise&&(!row.productId||products.some(p=>p.id===row.productId));
    const excluded=(row.decisions||[]).filter(d=>d.decision==='dismiss').map(d=>{
      const claim=batch.claims[d.position];
      return claim?.locator;
    }).filter((x):x is string=>!!x);
    const excludedSet=new Set(excluded);
    const professional=payload.professional&&{...payload.professional,items:payload.professional.items.filter(x=>![x.locator,x.basis,...(x.refs||[]).map(r=>r.locator)].some(k=>excludedSet.has(k)))};
    const cleanBatch={...batch,claims:batch.claims.filter(c=>!excludedSet.has(c.locator))};
    return {id:row.id,planId:row.planId,excluded,series:row.series,revision:row.revision,productId:row.productId,current,eligible,payload:{...payload,batch:cleanBatch,professional}};
  });
  return separateInformation(mode,inputs,scope);
}

export const GET=apiHandler(async (_req:Request,{params:{id}}:Params)=>{
  const auth=await access(id);
  if(auth instanceof Response)return auth;
  const info=await currentInfo(id,auth.mode,auth.scope);
  const rows=await db.planAssessment.findMany({where:{planId:id},orderBy:{createdAt:'desc'},take:50});
  return NextResponse.json({
    current:{inputDigest:info.inputDigest,assessments:info.assessments},
    saved:rows.map(r=>({...r,stale:r.inputDigest!==info.inputDigest})),
  },{headers:{'Cache-Control':'private, no-store'}});
});

const postSchema=z.object({subjects:z.array(z.string().min(1).max(120)).max(10).optional()});
export const POST=apiHandler(async (req:Request,{params:{id}}:Params)=>{
  const auth=await access(id);
  if(auth instanceof Response)return auth;
  if(!auth.writable)return fail('仅可查看',403);
  if(req.headers.get('x-evidence')!=='C5'||!req.headers.get('content-type')?.startsWith('application/json'))return fail('请从资料核实页保存系统判断',403);
  const parsed=postSchema.safeParse(await req.json().catch(()=>({})));
  if(!parsed.success)return fail('保存请求无效');
  const info=await currentInfo(id,auth.mode,auth.scope);
  const wanted=parsed.data.subjects?new Set(parsed.data.subjects):null;
  const items=info.assessments.filter(a=>!wanted||wanted.has(a.subject));
  if(!items.length)return fail('当前没有可保存的系统核对结论');
  const saved=[];
  for(const a of items){
    saved.push(await db.planAssessment.create({data:{
      planId:id,identity:'SYSTEM_ASSESSMENT',engine:a.engine,inputDigest:a.inputDigest,subject:a.subject,conclusion:a.conclusion,
      report:{...a.report,basedOn:a.basedOn,comparedWith:a.comparedWith,adopted:false} as Prisma.InputJsonValue,actor:auth.actor,
    }}));
  }
  return NextResponse.json({saved:saved.map(r=>({...r,stale:false})),inputDigest:info.inputDigest},{status:201});
});
