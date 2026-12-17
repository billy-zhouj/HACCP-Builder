import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { proposeStepMatches } from "@/lib/importPairing";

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
