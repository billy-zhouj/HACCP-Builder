import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { uploadStudyFiles } from "@/lib/studyFiles";

export const POST = studyApiHandler(
  async (req: Request, { params }: { params: { studyId: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "请使用 multipart/form-data 上传文件" }, { status: 400 });
    }
    const files = form
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File);
    const roleEntry = form.get("role");
    const role = typeof roleEntry === "string" ? roleEntry : undefined;
    const uploadFiles = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })),
    );

    return NextResponse.json(
      await uploadStudyFiles(
        db,
        { id: user.id, name: user.name, email: user.email },
        params.studyId,
        params.revisionId,
        uploadFiles,
        role,
      ),
      { status: 201 },
    );
  },
);
