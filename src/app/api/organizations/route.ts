import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { organizationApiHandler } from "@/modules/auth/organizationRoute";
import { createOrganization, listUserOrganizations } from "@/modules/auth/organizations";

export const GET = organizationApiHandler(async () => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  return NextResponse.json(await listUserOrganizations(db, user.id));
});

export const POST = organizationApiHandler(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const body = await req.json().catch(() => null);
  return NextResponse.json(await createOrganization(db, user.id, body), { status: 201 });
});
