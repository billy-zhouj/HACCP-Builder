import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { reviewStudyFact } from "@/lib/studyFacts";

export const POST = studyApiHandler(async (req: Request, { params }: { params: { studyId: string; revisionId: string; factId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  return NextResponse.json(await reviewStudyFact(db, user.id, params.studyId, params.revisionId, params.factId, await req.json()));
});
