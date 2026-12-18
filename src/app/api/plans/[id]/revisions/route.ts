import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAccessiblePlan } from "@/lib/access";
import { getCurrentUser } from "@/lib/session";
import { apiHandler } from "@/lib/apiHandler";
import { createPlanRevisionSnapshot, listPlanRevisions } from "@/lib/planRevisions";

export const GET = apiHandler(
  async (_req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const plan = await getAccessiblePlan(db, params.id, user.id);
    if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });
    return NextResponse.json(await listPlanRevisions(db, plan.id));
  },
);

export const POST = apiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const plan = await getAccessiblePlan(db, params.id, user.id);
    if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });

    const body = await req.json().catch(() => ({}));
    const note =
      typeof body.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 500)
        : null;
    const revision = await createPlanRevisionSnapshot(db, plan.id, user.id, note);
    return NextResponse.json(revision, { status: 201 });
  },
);
