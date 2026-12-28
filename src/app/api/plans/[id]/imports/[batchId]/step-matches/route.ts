import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { getCurrentUser } from "@/infra/session";
import { proposeStepMatches } from "@/modules/imports/importPairing";

// (Re)generates PENDING same-name step candidates for this batch. Existing
// review statuses are preserved and no CONFIRMED link is created here.
export const POST = importApiHandler(
  async (_req: Request, { params }: { params: { id: string; batchId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const matches = await proposeStepMatches(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.batchId,
    );
    return NextResponse.json(matches, { status: 201 });
  },
);
