import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { createStudyRevision, listStudyRevisions } from "@/lib/studySetup";

export const GET = studyApiHandler(
  async (_req: Request, { params }: { params: { studyId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(await listStudyRevisions(db, user.id, params.studyId));
  },
);

export const POST = studyApiHandler(
  async (req: Request, { params }: { params: { studyId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    return NextResponse.json(
      await createStudyRevision(db, user.id, params.studyId, body),
      { status: 201 },
    );
  },
);
