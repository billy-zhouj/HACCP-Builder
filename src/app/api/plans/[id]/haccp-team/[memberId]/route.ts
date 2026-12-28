import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

async function getOwnedMember(planId: string, memberId: string, userId: string) {
  const plan = await getOwnedPlan(planId, userId);
  if (!plan) return null;
  return db.haccpTeamMember.findFirst({ where: { id: memberId, planId: plan.id } });
}

export const PATCH = apiHandler(async (req: Request, { params }: { params: { id: string; memberId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedMember(params.id, params.memberId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  for (const f of ["name", "role", "expertise", "responsibilities"] as const) {
    if (typeof body[f] === "string") data[f] = body[f];
  }
  const updated = await db.haccpTeamMember.update({ where: { id: owned.id }, data });
  return NextResponse.json(updated);
});

export const DELETE = apiHandler(async (_req: Request, { params }: { params: { id: string; memberId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedMember(params.id, params.memberId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.haccpTeamMember.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
