import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/infra/session';
import { getAccessiblePlan, listActiveMemberships, membershipAllowsPlan, PLAN_CREATE_ROLES } from '@/modules/auth/access';
import { apiHandler } from '@/infra/apiHandler';
import { db } from '@/infra/db';
import { analyzeEvent,eventSchema } from '@/modules/reanalysis/reanalysis';

type Params={params:{id:string}};
async function access(id:string){
  const user=await getCurrentUser();
  if(!user) return NextResponse.json({error:'请登录'},{status:401});
  const plan=await getAccessiblePlan(db,id,user.id);
  if(!plan) return NextResponse.json({error:'未找到计划'},{status:404});
  const writable=plan.userId===user.id || (!!plan.organizationId && (await listActiveMemberships(db,user.id,plan.organizationId)).some(m=>PLAN_CREATE_ROLES.has(m.role)&&membershipAllowsPlan(m,plan)));
  return {planId:id,writable};
}
export const GET=apiHandler(async (_:Request,{params}:Params)=>{
  const scope=await access(params.id);
  if(scope instanceof Response) return scope;
  const records=await db.planReanalysis.findMany({where:{planId:scope.planId},orderBy:{createdAt:'desc'}});
  return NextResponse.json({records,writable:scope.writable});
});
export const POST=apiHandler(async (req:Request,{params}:Params)=>{
  const scope=await access(params.id);
  if(scope instanceof Response) return scope;
  if(!scope.writable) return NextResponse.json({error:'当前账号仅可查看记录'},{status:403});
  const parsed=eventSchema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return NextResponse.json({error:'请核对事件类型、日期、摘要及各项输入。'},{status:400});
  const input=parsed.data;
  const products=await db.product.findMany({where:{planId:scope.planId},include:{ingredients:{orderBy:{order:'asc'}},processSteps:{orderBy:{order:'asc'},include:{hazards:true}}}});
  const report=analyzeEvent(input,products);
  if(!report) return NextResponse.json({error:'所选产品、工序或危害已变化，请刷新后核对。'},{status:409});
  return NextResponse.json(await db.planReanalysis.create({data:{planId:scope.planId,input,report}}),{status:201});
});
