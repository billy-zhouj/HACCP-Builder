import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

export const POST = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const plan = await getOwnedPlan(params.id, user.id);
  if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const count = await db.product.count({ where: { planId: plan.id } });
  const product = await db.product.create({
    data: {
      planId: plan.id,
      name: body.name || "新产品",
      order: count,
    },
  });
  return NextResponse.json(product, { status: 201 });
});
