import { Prisma } from '@prisma/client';
import { qualitySchema, validLinks, type Quality } from '@/modules/screening/qualityContext';

// Writes re-indexed sequential `order` (1..N) and validated qualityContext
// inside an existing Prisma transaction, and resets flow confirmation because
// the process flow structure changed. Throws human-readable Chinese Error on
// invalid graph or concurrent step-list mismatch (route catches -> 400).
export async function saveFlowInTx(
  tx: Prisma.TransactionClient,
  productId: string,
  orderedIds: string[],
  nextQuality: Quality,
): Promise<void> {
  const q = qualitySchema.safeParse(nextQuality);
  if (!q.success) throw new Error('流程路线数据格式无效，请检查连接设置');

  const currentSteps = await tx.processStep.findMany({
    where: { productId },
    include: { hazards: { select: { id: true } } },
  });
  const byId = new Map(currentSteps.map((s) => [s.id, s]));
  if (orderedIds.length !== currentSteps.length || orderedIds.some((id) => !byId.has(id))) {
    throw new Error('工序列表刚被其他操作修改，请刷新页面后重试');
  }

  const ingredientRows = await tx.ingredient.findMany({ where: { productId }, select: { id: true } });
  const productView = {
    ingredients: ingredientRows,
    processSteps: orderedIds.map((id) => ({ id, hazards: byId.get(id)!.hazards })),
  };
  if (!validLinks(q.data, productView)) {
    throw new Error('工序连接未通过校验（存在循环、失效关联或正常路线与返工重叠），请调整直接上游');
  }

  for (let i = 0; i < orderedIds.length; i++) {
    await tx.processStep.update({
      where: { id: orderedIds[i] },
      data: { order: i + 1 },
    });
  }

  await tx.product.update({
    where: { id: productId },
    data: {
      qualityContext: q.data as unknown as Prisma.InputJsonValue,
      flowConfirmedAt: null,
      flowConfirmedBy: null,
      flowConfirmationNotes: null,
    },
  });
}
