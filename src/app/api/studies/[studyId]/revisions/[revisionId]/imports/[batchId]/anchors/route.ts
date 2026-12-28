import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { addStudyManualAnchor } from "@/lib/studyFiles";

export const POST = studyApiHandler(
  async (
    req: Request,
    { params }: { params: { studyId: string; revisionId: string; batchId: string } },
  ) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    return NextResponse.json(
      await addStudyManualAnchor(
        db,
        { id: user.id, name: user.name, email: user.email },
        params.studyId,
        params.revisionId,
        params.batchId,
        body,
      ),
      { status: 201 },
    );
  },
);
