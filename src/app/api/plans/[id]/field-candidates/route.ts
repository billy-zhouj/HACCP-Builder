import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { addFieldCandidate, listFieldCandidates } from "@/lib/importConflicts";

export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const candidates = await listFieldCandidates(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
    );
    return NextResponse.json(candidates);
  },
);

export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const result = await addFieldCandidate(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      body,
    );
    return NextResponse.json(result, { status: result.reused ? 200 : 201 });
  },
);
