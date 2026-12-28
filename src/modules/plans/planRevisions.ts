// Snapshot the legacy editable plan structure into an appended PlanRevision.
// Existing products/process steps are only read; old revisions are never
// rewritten. This is the incremental boundary used by later review/submit work.
import type { PrismaClient } from "@prisma/client";

export async function listPlanRevisions(db: PrismaClient, planId: string) {
  return db.planRevision.findMany({
    where: { planId },
    orderBy: { revision: "desc" },
    select: {
      id: true,
      revision: true,
      status: true,
      note: true,
      createdAt: true,
      approvedAt: true,
      snapshotSha256: true,
      frozenAt: true,
      selfApproved: true,
      submittedById: true,
      submittedAt: true,
      parentId: true,
      createdBy: { select: { id: true, name: true } },
      _count: { select: { stepRevisions: true, flowEdges: true } },
    },
  });
}

export async function getPlanRevision(db: PrismaClient, planId: string, revisionRef: string) {
  const revisionNumber = /^\d+$/.test(revisionRef) ? Number(revisionRef) : null;
  return db.planRevision.findFirst({
    where: {
      planId,
      ...(revisionNumber === null ? { id: revisionRef } : { revision: revisionNumber }),
    },
    include: {
      createdBy: { select: { id: true, name: true } },
      stepRevisions: {
        include: { product: { select: { id: true, name: true } } },
        orderBy: [{ productId: "asc" }, { order: "asc" }],
      },
      flowEdges: { orderBy: { createdAt: "asc" } },
    },
  });
}

/**
 * Appends a new revision containing the current products/process steps and
 * their sequential flow edges. Returns the revision with its snapshot rows.
 */
export async function createPlanRevisionSnapshot(
  db: PrismaClient,
  planId: string,
  userId: string,
  note: string | null,
) {
  return db.$transaction(async (tx) => {
    const latest = await tx.planRevision.findFirst({
      where: { planId },
      orderBy: { revision: "desc" },
      select: { id: true, revision: true },
    });
    const products = await tx.product.findMany({
      where: { planId },
      orderBy: { order: "asc" },
      select: {
        id: true,
        processSteps: {
          orderBy: { order: "asc" },
          select: { id: true, name: true, order: true, description: true },
        },
      },
    });

    // Phase 2A: PlanRevision is a historical checkpoint record here (StepRevision/FlowEdge snapshot).
    // The working DRAFT is unique per plan (one_draft_revision_per_plan); this legacy checkpoint is
    // recorded with status SUPERSEDED so it never collides with the single working DRAFT revision.
    const revision = await tx.planRevision.create({
      data: {
        planId,
        revision: (latest?.revision ?? 0) + 1,
        parentId: latest?.id ?? null,
        status: "SUPERSEDED",
        createdById: userId,
        note,
      },
    });

    for (const product of products) {
      let previousStepRevisionId: string | null = null;
      for (const step of product.processSteps) {
        const snapshot = await tx.stepRevision.create({
          data: {
            planRevisionId: revision.id,
            stepKey: step.id,
            processStepId: step.id,
            productId: product.id,
            name: step.name,
            order: step.order,
            description: step.description,
          },
          select: { id: true },
        });
        if (previousStepRevisionId) {
          await tx.flowEdge.create({
            data: {
              planRevisionId: revision.id,
              fromStepId: previousStepRevisionId,
              toStepId: snapshot.id,
              type: "SEQUENCE",
            },
          });
        }
        previousStepRevisionId = snapshot.id;
      }
    }

    return tx.planRevision.findUniqueOrThrow({
      where: { id: revision.id },
      include: {
        stepRevisions: {
          include: { product: { select: { id: true, name: true } } },
          orderBy: [{ productId: "asc" }, { order: "asc" }],
        },
        flowEdges: { orderBy: { createdAt: "asc" } },
      },
    });
  });
}
