import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { listFieldFacts, proposeFieldFact } from "@/modules/facts/fact.service";

export const GET = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const url = new URL(req.url);
    const rows = await listFieldFacts(db, user.id, {
      planId: params.id,
      revisionId: params.revisionId,
      status: url.searchParams.get("status") || undefined,
      field: url.searchParams.get("field") || undefined,
    });
    return NextResponse.json(rows);
  },
);

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const result = await proposeFieldFact(db, user, {
      planId: params.id,
      revisionId: params.revisionId,
      field: String(body.field ?? ""),
      scope: body.scope !== undefined ? String(body.scope) : undefined,
      value: String(body.value ?? ""),
      sourceAnchorIds: Array.isArray(body.sourceAnchorIds) ? body.sourceAnchorIds.map(String) : undefined,
      anchorId: body.anchorId != null ? String(body.anchorId) : null,
      raw: body.raw != null ? String(body.raw) : null,
      reason: body.reason != null ? String(body.reason) : undefined,
    });
    return NextResponse.json(result, { status: result.reused ? 200 : 201 });
  },
);
