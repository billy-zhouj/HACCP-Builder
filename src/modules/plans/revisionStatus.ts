// Central transition mapping for PlanRevision.status (V2 §7 2A.1 / ADR-002).
// Storage uses DRAFT | IN_REVIEW | FROZEN | SUPERSEDED | WITHDRAWN; legacy rows and
// older DTO consumers use DRAFT | APPROVED | SUPERSEDED | WITHDRAWN. Both FROZEN and
// legacy APPROVED are treated as immutable approved snapshots when reading.

export const FROZEN_DB_STATUSES: ReadonlySet<string> = new Set(["FROZEN", "APPROVED"]);

export function isFrozenStatus(status: string): boolean {
  return FROZEN_DB_STATUSES.has(status);
}

export function isDraftStatus(status: string): boolean {
  return status === "DRAFT";
}

export function isEditableDraftStatus(status: string): boolean {
  return status === "DRAFT";
}

export function toLegacyRevisionStatus(status: string): string {
  if (status === "FROZEN") return "APPROVED";
  if (status === "IN_REVIEW") return "DRAFT";
  return status;
}

export function normalizeRevisionDto<T extends { status: string }>(revision: T) {
  return {
    ...revision,
    status: isFrozenStatus(revision.status) ? "FROZEN" : revision.status,
    legacyStatus: toLegacyRevisionStatus(revision.status),
  };
}
