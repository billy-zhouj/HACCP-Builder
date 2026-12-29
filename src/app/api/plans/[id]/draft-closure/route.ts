import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { PermissionError } from "@/modules/organizations/permissions";
import { getDraftClosureOverview } from "@/modules/plans/draftClosure.service";

export const GET = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) throw new PermissionError(401, "UNAUTHORIZED", "未授权");
    const url = new URL(req.url);
    const overview = await getDraftClosureOverview(db, user.id, {
      planId: params.id,
      revisionId: url.searchParams.get("revisionId") || null,
    });
    return NextResponse.json(overview, { status: 200 });
  },
);
