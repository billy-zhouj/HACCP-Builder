import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { getStudyComparison } from "@/lib/studyComparison";

export const dynamic = "force-dynamic";
export const GET = studyApiHandler(async (_req: Request, { params }: { params: { studyId: string; revisionId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const data = await getStudyComparison(db, user.id, params.studyId, params.revisionId);
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
});
