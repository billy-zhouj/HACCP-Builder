import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { getCurrentUser } from "@/infra/session";
import { getSourceFile } from "@/modules/imports/importPersistence";

export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string; fileId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const file = await getSourceFile(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.fileId,
    );
    return NextResponse.json(file);
  },
);
