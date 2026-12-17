import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { getFactVersion } from "@/lib/importConflicts";

export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string; factId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const fact = await getFactVersion(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.factId,
    );
    return NextResponse.json(fact);
  },
);
