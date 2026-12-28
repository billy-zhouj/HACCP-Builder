import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { getStudyRevision } from "@/lib/studySetup";
import { getStudyRevisionReview } from "@/lib/studyFacts";

export const GET = studyApiHandler(
  async (_req: Request, { params }: { params: { studyId: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(
      await getStudyRevisionReview(db, user.id, params.studyId, params.revisionId),
    );
  },
);
