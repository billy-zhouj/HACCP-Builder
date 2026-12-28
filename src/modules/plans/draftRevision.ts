import type { Prisma, PrismaClient } from "@prisma/client";

type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Returns the single working DRAFT revision of a Plan, creating it with
 * max(revision)+1 (linked to the latest revision via parentId) if missing.
 * Once the post-backfill `one_draft_revision_per_plan` partial unique index is active,
 * concurrent callers are serialized safely by that index.
 */
export async function ensureDraftRevision(
  db: DbClient,
  planId: string,
  createdById: string,
) {
  const existing = await db.planRevision.findFirst({
    where: { planId, status: "DRAFT" },
    orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
  });
  if (existing) return existing;

  const latest = await db.planRevision.findFirst({
    where: { planId },
    orderBy: { revision: "desc" },
    select: { id: true, revision: true },
  });
  try {
    return await db.planRevision.create({
      data: {
        planId,
        revision: (latest?.revision ?? 0) + 1,
        parentId: latest?.id ?? null,
        status: "DRAFT",
        purpose: "INITIAL",
        note: "补建当前草稿修订",
        createdById,
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      const concurrent = await db.planRevision.findFirst({
        where: { planId, status: "DRAFT" },
        orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
      });
      if (concurrent) return concurrent;
    }
    throw err;
  }
}
