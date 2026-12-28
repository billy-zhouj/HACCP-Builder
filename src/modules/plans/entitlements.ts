import type { User } from "@prisma/client";

/**
 * Membership / billing rules, centralized so the UI, API routes, and any
 * retention-purge job all agree on what a user is entitled to.
 *
 * Export does not depend on historical payment records.
 *  - Storage subscription (recurring, tracked via User.storageSubscriptionEnd):
 *    keeps ALL of a user's plans stored indefinitely (renewed monthly/yearly)
 *    instead of expiring after the default retention window.
 *  - Users can always download their own data on demand regardless of tier
 *    (see /api/plans/[id]/export) within their plan access scope.
 */

export const DEFAULT_RETENTION_DAYS = Number(process.env.DEFAULT_RETENTION_DAYS ?? 90);

export function hasActiveStorageSubscription(user: Pick<User, "storageSubscriptionEnd">): boolean {
  return !!user.storageSubscriptionEnd && user.storageSubscriptionEnd.getTime() > Date.now();
}

export function computeRetentionExpiry(params: {
  from: Date;
  user: Pick<User, "storageSubscriptionEnd">;
}): Date | null {
  if (hasActiveStorageSubscription(params.user)) {
    return null;
  }
  const expiry = new Date(params.from);
  expiry.setDate(expiry.getDate() + DEFAULT_RETENTION_DAYS);
  return expiry;
}

export function canExportPlan(): boolean {
  // Plan access is enforced by the export route. Billing governs storage only,
  // never export: Word export is free for all authorized users.
  return true;
}
