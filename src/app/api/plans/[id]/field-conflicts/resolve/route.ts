import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { importApiHandler } from "@/lib/importRoute";
import { getCurrentUser } from "@/lib/session";
import { resolveFieldConflict } from "@/lib/importConflicts";

export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const fact = await resolveFieldConflict(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      body,
    );
    return NextResponse.json(fact, { status: 201 });
  },
);
