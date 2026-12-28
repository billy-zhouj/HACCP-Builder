import { NextResponse } from "next/server";
import { getPlanWriteAccess } from "@/modules/auth/access";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { convertDocToDocx } from "@/modules/imports/legacyDocConverter";
import { getCurrentUser } from "@/infra/session";

const MAX_DOC_BYTES = 25 * 1024 * 1024;

// Compatibility bridge for the legacy plan-level import page. The full M1
// study upload stores both the original .doc and the converted .docx; this
// endpoint only returns the converted bytes for the browser parser.
export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const access = await getPlanWriteAccess(db, params.id, user.id);
    if (!access) return NextResponse.json({ error: "未找到该计划" }, { status: 404 });
    if (!access.canWrite) {
      return NextResponse.json({ error: "当前账号仅可查看，无权执行文档转换" }, { status: 403 });
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "请使用 multipart/form-data 上传文件" }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "未找到待转换的 DOC 文件" }, { status: 422 });
    }
    if (!file.name.toLowerCase().endsWith(".doc")) {
      return NextResponse.json({ error: "当前转换接口只接受 .doc 文件" }, { status: 415 });
    }
    if (!file.size) {
      return NextResponse.json({ error: "文件为空" }, { status: 422 });
    }
    if (file.size > MAX_DOC_BYTES) {
      return NextResponse.json({ error: "文件超过大小限制" }, { status: 413 });
    }

    const result = await convertDocToDocx(new Uint8Array(await file.arrayBuffer()));
    if (!result.ok) {
      return NextResponse.json(
        { error: result.issue, code: "DOC_CONVERSION_FAILED" },
        { status: 422 },
      );
    }
    return new Response(new Uint8Array(result.bytes), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Length": String(result.bytes.byteLength),
        "Content-Disposition": 'inline; filename="converted.docx"',
        "Cache-Control": "no-store",
        "X-M1-Converter": result.converter,
      },
    });
  },
);
