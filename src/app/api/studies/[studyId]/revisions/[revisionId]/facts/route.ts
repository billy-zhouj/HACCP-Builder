import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { recordSemantic, createStudyFact, freezeStudyRevision, getStudyRevisionReview } from "@/lib/studyFacts";

export const GET = studyApiHandler(async (_req: Request, { params }: { params: { studyId: string; revisionId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  return NextResponse.json(await getStudyRevisionReview(db, user.id, params.studyId, params.revisionId));
});

export const POST = studyApiHandler(async (req: Request, { params }: { params: { studyId: string; revisionId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const body = await req.json();
  if(body?.action==='semantic')return NextResponse.json(await recordSemantic(db,user.id,params.studyId,params.revisionId,body.command));
  if (body?.action === "freeze") return NextResponse.json(await freezeStudyRevision(db, user.id, params.studyId, params.revisionId));
  return NextResponse.json(await createStudyFact(db, user.id, params.studyId, params.revisionId, body));
});
