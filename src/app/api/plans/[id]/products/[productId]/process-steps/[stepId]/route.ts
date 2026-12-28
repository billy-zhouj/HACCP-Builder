import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProcessStep } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";
import { computeDeleteFlow, computeMoveFlow, computeRelink, type MoveSpec } from "@/modules/plans/flowStructure";
import { saveFlowInTx } from "@/modules/plans/flowStructureService";

function badRequest(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}

const strArr = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;

export const PATCH = apiHandler(async (
  req: Request,
  { params }: { params: { id: string; productId: string; stepId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedProcessStep(params.id, params.productId, params.stepId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return badRequest('请求格式不正确');

  const data: Record<string, unknown> = {};
  if (typeof body.name === "string") {
    if (!body.name.trim()) return badRequest('工序名称不能为空');
    data.name = body.name.trim();
  }
  if (typeof body.description === "string") data.description = body.description;

  const hasMove =
    typeof body.order === "number" ||
    body.moveAfterStepId !== undefined ||
    body.direction === "up" ||
    body.direction === "down";
  const previousIds = strArr(body.previousIds);
  const inputs = strArr(body.inputs);
  const touchesFlow = hasMove || previousIds !== undefined || inputs !== undefined || data.name !== undefined;

  if (touchesFlow) {
    try {
      const updated = await db.$transaction(async (tx) => {
        const full = await tx.product.findUniqueOrThrow({
          where: { id: params.productId },
          include: { ingredients: true, processSteps: { orderBy: { order: 'asc' } } },
        });
        const ingIds = full.ingredients.map((m) => m.id);
        const steps = full.processSteps;

        let orderedIds = steps.map((s) => s.id);
        let nextQuality = computeRelink(full.qualityContext, steps, ingIds, owned.id, {});

        if (hasMove) {
          const spec: MoveSpec =
            typeof body.direction === 'string'
              ? { direction: body.direction as 'up' | 'down' }
              : body.moveAfterStepId !== undefined
                ? { moveAfterStepId: body.moveAfterStepId === null ? null : String(body.moveAfterStepId) }
                : { targetOrder: Number(body.order) };
          const moved = computeMoveFlow(full.qualityContext, steps, ingIds, owned.id, spec);
          orderedIds = moved.orderedIds;
          nextQuality = moved.quality;
        }
        if (previousIds !== undefined || inputs !== undefined) {
          nextQuality = computeRelink(nextQuality, steps, ingIds, owned.id, {
            ...(previousIds !== undefined ? { previousIds } : {}),
            ...(inputs !== undefined ? { inputs } : {}),
          });
        }

        const updatedStep = await tx.processStep.update({ where: { id: owned.id }, data });
        await saveFlowInTx(tx, params.productId, orderedIds, nextQuality);
        return updatedStep;
      });
      return NextResponse.json(updated);
    } catch (e) {
      return badRequest(e instanceof Error ? e.message : '更新工序失败');
    }
  }

  const updated = await db.processStep.update({ where: { id: owned.id }, data });
  return NextResponse.json(updated);
});

export const DELETE = apiHandler(async (
  _req: Request,
  { params }: { params: { id: string; productId: string; stepId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedProcessStep(params.id, params.productId, params.stepId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  try {
    await db.$transaction(async (tx) => {
      const full = await tx.product.findUniqueOrThrow({
        where: { id: params.productId },
        include: {
          ingredients: true,
          processSteps: { orderBy: { order: 'asc' }, include: { hazards: { select: { id: true } } } },
        },
      });
      const delStep = full.processSteps.find((s) => s.id === owned.id);
      if (!delStep) throw new Error('工序不存在');

      const flow = computeDeleteFlow(
        full.qualityContext,
        full.processSteps,
        full.ingredients.map((m) => m.id),
        owned.id,
        delStep.hazards.map((h) => h.id),
      );

      // Delete first (cascades hazards), then write remaining order & cleaned qualityContext.
      await tx.processStep.delete({ where: { id: owned.id } });
      await saveFlowInTx(tx, params.productId, flow.orderedIds, flow.quality);
    });
  } catch (e) {
    return badRequest(e instanceof Error ? e.message : '删除工序失败');
  }
  return NextResponse.json({ ok: true });
});
