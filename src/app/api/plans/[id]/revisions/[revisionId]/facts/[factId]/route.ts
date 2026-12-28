import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { decideFieldFact } from "@/modules/facts/fact.service";

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string; factId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const result = await decideFieldFact(db, user, {
      planId: params.id,
      revisionId: params.revisionId,
      factId: params.factId,
      decision: body.decision,
      value: body.value !== undefined ? String(body.value) : undefined,
      reason: body.reason != null ? String(body.reason) : "",
      raw: body.raw != null ? String(body.raw) : null,
      anchorId: body.anchorId != null ? String(body.anchorId) : null,
    });
    return NextResponse.json(result, { status: 200 });
  },
);
