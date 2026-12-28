import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { importApiHandler } from "@/modules/imports/importRoute";
import { getCurrentUser } from "@/infra/session";
import { listImportBatches, submitImport } from "@/modules/imports/importPersistence";
import { proposeStepMatches } from "@/modules/imports/importPairing";

export const GET = importApiHandler(
  async (_req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const batches = await listImportBatches(
      db,
      { id: user.id, name: user.name, email: user.email },
      params.id,
    );
    return NextResponse.json(batches);
  },
);

export const POST = importApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const actor = { id: user.id, name: user.name, email: user.email };
    const result = await submitImport(db, actor, params.id, body);
    // Same-name steps are only pairing candidates; this never confirms a link.
    await proposeStepMatches(db, actor, params.id, result.batch.id);
    return NextResponse.json(result, { status: result.reused ? 200 : 201 });
  },
);
