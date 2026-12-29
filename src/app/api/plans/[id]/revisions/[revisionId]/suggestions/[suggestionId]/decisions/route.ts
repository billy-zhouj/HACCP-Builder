import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { decideSuggestion } from "@/modules/plans/suggestions.service";

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string; suggestionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => null);
    const result = await decideSuggestion(db, user, {
      planId: params.id,
      revisionId: params.revisionId,
      suggestionId: params.suggestionId,
      body,
    });
    return NextResponse.json(result, { status: 201 });
  },
);
