import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { PermissionError } from "@/modules/organizations/permissions";
import { getSuggestionWorkspace } from "@/modules/plans/suggestionGeneration.service";

export const GET = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) throw new PermissionError(401, "UNAUTHORIZED", "未授权");
    const url = new URL(req.url);
    const revisionId = url.searchParams.get("revisionId");
    const workspace = await getSuggestionWorkspace(db, user.id, {
      planId: params.id,
      revisionId: revisionId || null,
    });
    return NextResponse.json(workspace);
  },
);
