import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { reviewStepMatch } from "@/lib/importPairing";

export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string; matchId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const match = await reviewStepMatch(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.matchId,
      body,
    );
    return NextResponse.json(match);
  },
);
