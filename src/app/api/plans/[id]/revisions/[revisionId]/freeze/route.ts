import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { freezePlanRevision } from "@/modules/plans/freeze.service";

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string; revisionId: string } }) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const result = await freezePlanRevision(db, user, {
      planId: params.id,
      revisionId: params.revisionId,
      sodOverrideReason: typeof body.sodOverrideReason === "string" ? body.sodOverrideReason : null,
      allowUnconfirmedFacts: body.allowUnconfirmedFacts === true,
    });
    return NextResponse.json(result, { status: 200 });
  },
);
