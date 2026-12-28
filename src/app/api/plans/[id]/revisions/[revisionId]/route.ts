import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getAccessiblePlan } from "@/modules/auth/access";
import { getCurrentUser } from "@/infra/session";
import { apiHandler } from "@/infra/apiHandler";
import { getPlanRevision } from "@/modules/plans/planRevisions";

export const GET = apiHandler(
  async (_req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const plan = await getAccessiblePlan(db, params.id, user.id);
    if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });
    const revision = await getPlanRevision(db, plan.id, params.revisionId);
    if (!revision) return NextResponse.json({ error: "未找到" }, { status: 404 });
    return NextResponse.json(revision);
  },
);
