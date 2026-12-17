import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { listSourceFiles } from "@/lib/importPersistence";

// Source-file versions are created only through POST /api/plans/[id]/imports,
// which registers the file and its parse batch together.
export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const files = await listSourceFiles(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
    );
    return NextResponse.json(files);
  },
);
