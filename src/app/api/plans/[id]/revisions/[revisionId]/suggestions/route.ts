import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { listRevisionSuggestions } from "@/modules/plans/suggestions.service";

export const GET = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const url = new URL(req.url);
    const rows = await listRevisionSuggestions(db, user.id, {
      planId: params.id,
      revisionId: params.revisionId,
      status: url.searchParams.get("status") || undefined,
      type: url.searchParams.get("type") || undefined,
    });
    return NextResponse.json({ suggestions: rows });
  },
);
