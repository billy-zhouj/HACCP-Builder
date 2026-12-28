import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProduct } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

const STRING_FIELDS = [
  "name",
  "foodCategory",
  "foodSubcategory",
  "productDescription",
  "intendedUse",
  "intendedConsumer",
  "packagingType",
  "shelfLifeAndStorage",
] as const;

export const PATCH = apiHandler(async (req: Request, { params }: { params: { id: string; productId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedProduct(params.id, params.productId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if('qualityContext' in body){
    const {listActiveMemberships,membershipAllowsPlan,PLAN_CREATE_ROLES}=await import('@/modules/auth/access');
    const plan=await db.plan.findUniqueOrThrow({where:{id:owned.planId}});
    if(plan.userId!==user.id&&(!plan.organizationId||!(await listActiveMemberships(db,user.id,plan.organizationId)).some(m=>PLAN_CREATE_ROLES.has(m.role)&&membershipAllowsPlan(m,plan))))return NextResponse.json({error:'当前账号仅可查看。'},{status:403});
    const {qualitySchema,validLinks}=await import('@/modules/screening/qualityContext');
    const q=qualitySchema.safeParse(body.qualityContext);
    const p=await db.product.findUniqueOrThrow({where:{id:owned.id},include:{ingredients:true,processSteps:{include:{hazards:true}}}});
    if(!q.success||!validLinks(q.data,p))return NextResponse.json({error:'核对产品范围、工序连接、返工和证据字段。'},{status:400});
    if(body.version!==p.updatedAt.toISOString())return NextResponse.json({error:'版本已变化，请刷新。'},{status:409});
    const changed=await db.product.updateMany({where:{id:owned.id,updatedAt:p.updatedAt},data:{qualityContext:q.data}});
    if(!changed.count)return NextResponse.json({error:'版本已变化，请刷新。'},{status:409});
    return NextResponse.json({saved:true});
  }
  for (const f of STRING_FIELDS) {
    if (typeof body[f] === "string") data[f] = body[f];
  }
  // Explicit null clears a category/subcategory selection.
  if ("foodCategory" in body && body.foodCategory === null) data.foodCategory = null;
  if ("foodSubcategory" in body && body.foodSubcategory === null) data.foodSubcategory = null;

  const updated = await db.product.update({ where: { id: owned.id }, data });
  return NextResponse.json(updated);
});

export const DELETE = apiHandler(async (_req: Request, { params }: { params: { id: string; productId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedProduct(params.id, params.productId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.product.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
