import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { createProductMaster, listProductMasters } from "@/lib/studySetup";

export const GET = studyApiHandler(
  async (_req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(await listProductMasters(db, user.id, params.orgId));
  },
);

export const POST = studyApiHandler(
  async (req: Request, { params }: { params: { orgId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    return NextResponse.json(await createProductMaster(db, user.id, params.orgId, body), {
      status: 201,
    });
  },
);
