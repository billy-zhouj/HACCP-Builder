import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { getCurrentUser } from "@/infra/session";
import { addReview, getImportBatch } from "@/modules/imports/importPersistence";

export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string; batchId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const batch = await getImportBatch(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.batchId,
    );
    return NextResponse.json(batch.reviews);
  },
);

export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string; batchId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const review = await addReview(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
      params.batchId,
      body,
    );
    return NextResponse.json(review, { status: 201 });
  },
);
