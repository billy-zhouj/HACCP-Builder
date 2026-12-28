import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

export const DELETE = apiHandler(async (_req: Request, { params }: { params: { id: string; recordId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const plan = await getOwnedPlan(params.id, user.id);
  if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const owned = await db.mockRecallRecord.findFirst({ where: { id: params.recordId, planId: plan.id } });
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.mockRecallRecord.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
