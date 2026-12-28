import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { organizationApiHandler } from "@/modules/auth/organizationRoute";
import { addOrganizationMember, listOrganizationMembers } from "@/modules/auth/organizations";

export const GET = organizationApiHandler(
  async (_req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(await listOrganizationMembers(db, user.id, params.orgId));
  },
);

export const POST = organizationApiHandler(
  async (req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    const result = await addOrganizationMember(db, user.id, params.orgId, body);
    return NextResponse.json(result, { status: result.reused ? 200 : 201 });
  },
);
