import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProduct } from "@/infra/session";
import { db } from "@/infra/db";
import { suggestHazardsForStep, suggestHazardsForReceiving, suggestAllergenHazardsForStep, isReceivingStepName } from "@/domain/hazard/hazardLibrary";
import { apiHandler } from "@/infra/apiHandler";
import { computeInsertFlow, type InsertFlowOptions } from "@/modules/plans/flowStructure";
import { saveFlowInTx } from "@/modules/plans/flowStructureService";

function badRequest(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}

export const POST = apiHandler(async (req: Request, { params }: { params: { id: string; productId: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const product = await getOwnedProduct(params.id, params.productId, user.id);
  if (!product) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return badRequest('请求格式不正确');

  const name = (typeof body.name === 'string' && body.name.trim() ? body.name.trim() : "新步骤").slice(0, 120);
  const description = typeof body.description === 'string' ? body.description : null;

  const hasPlacement =
    body.afterStepId !== undefined ||
    body.previousIds !== undefined ||
    body.inputs !== undefined ||
    body.branchFromStepId !== undefined ||
    body.mergeIntoStepId !== undefined ||
    body.placeBeforeStepId !== undefined ||
    body.mode === 'branch' ||
    body.mode === 'linear';

  const strArr = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined;

  let stepId: string;

  if (hasPlacement) {
    try {
      const opts: InsertFlowOptions = {
        mode: body.mode === 'branch' || body.mode === 'linear' || body.mode === 'append' ? body.mode : undefined,
        afterStepId: body.afterStepId === null ? null : typeof body.afterStepId === 'string' ? body.afterStepId : undefined,
        previousIds: strArr(body.previousIds),
        inputs: strArr(body.inputs),
        branchFromStepId: body.branchFromStepId === null ? null : typeof body.branchFromStepId === 'string' ? body.branchFromStepId : undefined,
        mergeIntoStepId: typeof body.mergeIntoStepId === 'string' && body.mergeIntoStepId ? body.mergeIntoStepId : undefined,
        placeBeforeStepId: typeof body.placeBeforeStepId === 'string' ? body.placeBeforeStepId : undefined,
      };

      const created = await db.$transaction(async (tx) => {
        const full = await tx.product.findUniqueOrThrow({
          where: { id: product.id },
          include: { ingredients: true, processSteps: { orderBy: { order: 'asc' } } },
        });
        const createdStep = await tx.processStep.create({
          data: { productId: product.id, name, description, order: full.processSteps.length + 1 },
        });
        const flow = computeInsertFlow(
          full.qualityContext,
          full.processSteps,
          full.ingredients.map((m) => m.id),
          createdStep.id,
          opts,
        );
        await saveFlowInTx(tx, product.id, flow.orderedIds, flow.quality);
        return createdStep;
      });
      stepId = created.id;
    } catch (e) {
      return badRequest(e instanceof Error ? e.message : '新增工序失败');
    }
  } else {
    // Legacy callers (wizard etc.) without placement options keep append behavior.
    const created = await db.$transaction(async (tx) => {
      const count = await tx.processStep.count({ where: { productId: product.id } });
      const st = await tx.processStep.create({
        data: { productId: product.id, name, description, order: count + 1 },
      });
      await tx.product.update({
        where: { id: product.id },
        data: { flowConfirmedAt: null, flowConfirmedBy: null, flowConfirmationNotes: null },
      });
      return st;
    });
    stepId = created.id;
  }

  // Seed hazard suggestions from the static library plus formulation-driven
  // suggestions, preserving historical API default (seedHazards !== false).
  if (body.seedHazards !== false) {
    const ingredients = await db.ingredient.findMany({ where: { productId: product.id } });
    const suggestions =
      isReceivingStepName(name)
        ? [
            ...suggestHazardsForReceiving(product.foodCategory, product.foodSubcategory),
            ...suggestAllergenHazardsForStep(name, ingredients),
          ]
        : [
            ...suggestHazardsForStep(name),
            ...suggestAllergenHazardsForStep(name, ingredients),
          ];
    if (suggestions.length > 0) {
      await db.hazard.createMany({
        data: suggestions.map((s) => ({
          processStepId: stepId,
          type: s.type,
          description: s.description,
        })),
      });
    }
  }

  const withHazards = await db.processStep.findUnique({ where: { id: stepId }, include: { hazards: true } });
  return NextResponse.json(withHazards, { status: 201 });
});
