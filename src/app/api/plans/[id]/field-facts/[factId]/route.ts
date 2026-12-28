import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { getCurrentUser } from "@/infra/session";
import { getFactVersion } from "@/modules/imports/importConflicts";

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
