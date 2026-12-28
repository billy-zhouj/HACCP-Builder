import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProcessStep } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";

export const POST = apiHandler(async (
  _req: Request,
  { params }: { params: { id: string; productId: string; stepId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedProcessStep(params.id, params.productId, params.stepId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  // Reset every hazard in this step back to the unevaluated state so the
  // decision tree (Codex 2022 revision, Annex IV Figure 1) has to be re-run
  // from scratch (Principle 2). Legacy classic-tree answers are left in
  // place — they are deprecated and no longer read.
  const updated = await db.hazard.updateMany({
    where: { processStepId: owned.id },
    data: {
      ccpQ1CanBeControlledByPrp: null,
      ccpQ2HasSpecificControlMeasures: null,
      ccpQ3WillLaterStepPreventOrEliminate: null,
      ccpQ4CanStepPreventOrEliminate: null,
      ccpStatus: "NOT_EVALUATED",
    },
  });

  return NextResponse.json({ ok: true, resetCount: updated.count });
});
