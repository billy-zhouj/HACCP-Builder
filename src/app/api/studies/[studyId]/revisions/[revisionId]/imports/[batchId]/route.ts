import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { getStudyImport } from "@/lib/studyFiles";

export const GET = studyApiHandler(
  async (
    _req: Request,
    { params }: { params: { studyId: string; revisionId: string; batchId: string } },
  ) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    return NextResponse.json(
      await getStudyImport(
        db,
        user.id,
        params.studyId,
        params.revisionId,
        params.batchId,
      ),
    );
  },
);
