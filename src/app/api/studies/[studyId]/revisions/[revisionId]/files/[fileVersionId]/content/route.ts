import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { getStudyFileContent } from "@/lib/studyFiles";

export const GET = studyApiHandler(
  async (
    _req: Request,
    { params }: { params: { studyId: string; revisionId: string; fileVersionId: string } },
  ) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const file = await getStudyFileContent(
      db,
      user.id,
      params.studyId,
      params.revisionId,
      params.fileVersionId,
    );
    const asciiName = file.name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    return new Response(new Uint8Array(file.content), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(file.content.byteLength),
        "Content-Disposition": `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
