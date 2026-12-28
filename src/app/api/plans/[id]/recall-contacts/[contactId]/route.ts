import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

async function getOwnedContact(planId: string, contactId: string, userId: string) {
  const plan = await getOwnedPlan(planId, userId);
  if (!plan) return null;
  return db.recallContact.findFirst({ where: { id: contactId, planId: plan.id } });
}

export const PATCH = apiHandler(async (req: Request, { params }: { params: { id: string; contactId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedContact(params.id, params.contactId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  for (const f of ["role", "name", "phone", "email"] as const) {
    if (typeof body[f] === "string") data[f] = body[f];
  }
  const updated = await db.recallContact.update({ where: { id: owned.id }, data });
  return NextResponse.json(updated);
});

export const DELETE = apiHandler(async (_req: Request, { params }: { params: { id: string; contactId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedContact(params.id, params.contactId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.recallContact.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
