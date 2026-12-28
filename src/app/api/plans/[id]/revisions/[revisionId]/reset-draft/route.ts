import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { resetDraftFromRevision } from "@/modules/plans/freeze.service";

export const POST = permissionApiHandler(
  async (_req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const result = await resetDraftFromRevision(db, user, {
      planId: params.id,
      sourceRevisionId: params.revisionId,
    });
    return NextResponse.json(result, { status: 200 });
  },
);
