import type { Prisma, PrismaClient } from "@prisma/client";
import { db as defaultDb } from "@/infra/db";
import { DEFAULT_RETENTION_DAYS } from "@/modules/plans/entitlements";

export interface PurgedPlanRef {
  id: string;
  name: string;
  userId: string;
}

export interface PurgeResult {
  purged: number;
  reanchored: number;
  purgedPlans: PurgedPlanRef[];
  reclaimedSourceDocuments: number;
}

// Cap each run so a large backlog can't stall a single invocation.
const PURGE_BATCH_LIMIT = Math.max(10, Number(process.env.RETENTION_PURGE_BATCH ?? 500));
const DAY_MS = 86_400_000;

/**
 * Deletes plans in one transaction, letting FK ON DELETE CASCADE remove wizard
 * child tables, PlanRevision (and its FieldFact/StepRevision/FlowEdge and batches),
 * ImportBatch -> SourceAnchor -> ReviewRecord/StepMatch, PlanEvidence/EvidenceReview,
 * PlanAssessment, etc. Afterwards, SourceDocument rows that belonged only to these
 * plans (no remaining ImportBatch referencing them directly or via SourceFileVersion)
 * are reclaimed. All of this commits or rolls back atomically — no orphan window.
 */
export async function deletePlansInTransaction(
  tx: Prisma.TransactionClient,
  planIds: string[],
): Promise<{ purged: number; reclaimedSourceDocuments: number }> {
  if (!planIds.length) return { purged: 0, reclaimedSourceDocuments: 0 };

  const batches = await tx.importBatch.findMany({
    where: { planId: { in: planIds } },
    select: { parsedDocumentId: true, sourceFileVersion: { select: { documentId: true } } },
  });
  const candidateDocIds = [
    ...new Set(
      batches
        .flatMap((b) => [b.parsedDocumentId, b.sourceFileVersion?.documentId])
        .filter((x): x is string => Boolean(x)),
    ),
  ];

  const deleted = await tx.plan.deleteMany({ where: { id: { in: planIds } } });
  let reclaimed = 0;
  if (candidateDocIds.length) {
    const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
      `DELETE FROM "SourceDocument" d
       WHERE d.id = ANY($1::text[])
         AND NOT EXISTS (
           SELECT 1 FROM "ImportBatch" b
           LEFT JOIN "SourceFileVersion" sfv ON sfv.id = b."sourceFileVersionId"
           WHERE b."parsedDocumentId" = d.id OR sfv."documentId" = d.id
         )
       RETURNING d.id`,
      candidateDocIds,
    );
    reclaimed = rows.length;
  }
  return { purged: deleted.count, reclaimedSourceDocuments: reclaimed };
}

/**
 * Enforce data-retention policy. Idempotent; lapsed subscribers get a fresh
 * retention window rather than immediate deletion.
 */
export async function purgeExpiredPlans(options: { client?: PrismaClient; now?: Date } = {}): Promise<PurgeResult> {
  const client = options.client ?? defaultDb;
  const now = options.now ?? new Date();

  const lapsedUserIds = (
    await client.user.findMany({
      where: { OR: [{ storageSubscriptionEnd: null }, { storageSubscriptionEnd: { lt: now } }] },
      select: { id: true },
    })
  ).map((u) => u.id);

  let reanchored = 0;
  if (lapsedUserIds.length > 0) {
    const r = await client.plan.updateMany({
      where: { retentionExpiresAt: null, userId: { in: lapsedUserIds } },
      data: { retentionExpiresAt: new Date(now.getTime() + DEFAULT_RETENTION_DAYS * DAY_MS) },
    });
    reanchored = r.count;
  }

  const expired = await client.plan.findMany({
    where: { retentionExpiresAt: { lt: now } },
    select: { id: true, name: true, userId: true },
    take: PURGE_BATCH_LIMIT,
  });

  let purged = 0;
  let reclaimedSourceDocuments = 0;
  if (expired.length > 0) {
    const res = await client.$transaction((tx) =>
      deletePlansInTransaction(tx, expired.map((p) => p.id)),
    );
    purged = res.purged;
    reclaimedSourceDocuments = res.reclaimedSourceDocuments;
  }

  return { purged, reanchored, purgedPlans: expired, reclaimedSourceDocuments };
}
