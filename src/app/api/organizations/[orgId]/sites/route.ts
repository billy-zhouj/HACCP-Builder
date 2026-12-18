import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { organizationApiHandler } from "@/lib/organizationRoute";
import { createSite, listOrganizationSites } from "@/lib/organizations";

export const GET = organizationApiHandler(
  async (_req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(await listOrganizationSites(db, user.id, params.orgId));
  },
);

export const POST = organizationApiHandler(
  async (req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    return NextResponse.json(await createSite(db, user.id, params.orgId, body), { status: 201 });
  },
);
