// Organization/site membership checks shared by server pages and API routes.
//
// Access rule:
//   - the legacy owner (Plan.userId) always keeps access;
//   - otherwise the plan must belong to an organization, and the caller needs an
//     active membership in that organization, in a role that may read plans, and
//     either an organization-wide membership (siteId null) or one scoped to the
//     plan's site.
// Non-members and members from another organization get no access, even when
// organization/site names happen to be identical (acceptance scenario A02).
import type { PrismaClient } from "@prisma/client";

export const ORGANIZATION_ROLES = [
  "ORG_ADMIN",
  "AUTHOR",
  "EVALUATOR",
  "RESPONSIBLE",
  "REVIEWER",
  "APPROVER",
  "RULE_MAINTAINER",
] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

// Rule maintainers cannot read enterprise documents. Other roles reach the
// plan-level reading surface; action-specific duties are enforced by their own
// services as those workflows are added.
export const PLAN_ACCESS_ROLES: ReadonlySet<string> = new Set([
  "ORG_ADMIN",
  "AUTHOR",
  "EVALUATOR",
  "RESPONSIBLE",
  "REVIEWER",
  "APPROVER",
]);
export const PLAN_CREATE_ROLES: ReadonlySet<string> = new Set(["ORG_ADMIN", "AUTHOR"]);
export const ORG_ADMIN_ROLES: ReadonlySet<string> = new Set(["ORG_ADMIN"]);

export type AccessDb = Pick<PrismaClient, "plan" | "membership">;
export type MembershipDb = Pick<PrismaClient, "membership">;

export type ActiveMembership = {
  id: string;
  organizationId: string;
  userId: string;
  siteId: string | null;
  role: string;
  activeFrom: Date;
  activeTo: Date | null;
};

export type PlanAccessFields = {
  userId: string;
  organizationId: string | null;
  siteId: string | null;
};

export function isMembershipActive(
  membership: Pick<ActiveMembership, "activeFrom" | "activeTo">,
  now = new Date(),
) {
  return (
    membership.activeFrom.getTime() <= now.getTime() &&
    (!membership.activeTo || membership.activeTo.getTime() > now.getTime())
  );
}

export function membershipAllowsPlan(
  membership: Pick<ActiveMembership, "organizationId" | "siteId" | "role">,
  plan: PlanAccessFields,
) {
  if (!plan.organizationId || membership.organizationId !== plan.organizationId) return false;
  if (!PLAN_ACCESS_ROLES.has(membership.role)) return false;
  return membership.siteId === null || membership.siteId === plan.siteId;
}

export async function listActiveMemberships(
  db: MembershipDb,
  userId: string,
  organizationId?: string,
): Promise<ActiveMembership[]> {
  if (!userId.trim()) return [];
  const now = new Date();
  return db.membership.findMany({
    where: {
      userId,
      ...(organizationId ? { organizationId } : {}),
      activeFrom: { lte: now },
      OR: [{ activeTo: null }, { activeTo: { gt: now } }],
    },
    select: {
      id: true,
      organizationId: true,
      userId: true,
      siteId: true,
      role: true,
      activeFrom: true,
      activeTo: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function canAccessPlan(
  db: AccessDb,
  plan: PlanAccessFields,
  userId: string,
  memberships?: readonly ActiveMembership[],
) {
  if (plan.userId === userId) return true;
  if (!plan.organizationId) return false;
  const rows =
    memberships?.filter((membership) => membership.organizationId === plan.organizationId) ??
    (await listActiveMemberships(db, userId, plan.organizationId));
  return rows.some((membership) => membershipAllowsPlan(membership, plan));
}

/** Returns the full plan when accessible, otherwise null (callers map to 404). */
export async function getAccessiblePlan(db: AccessDb, planId: string, userId: string) {
  if (!planId.trim() || !userId.trim()) return null;
  const plan = await db.plan.findUnique({ where: { id: planId } });
  if (!plan) return null;
  return (await canAccessPlan(db, plan, userId)) ? plan : null;
}

/**
 * Plan ids visible to a user: legacy owned plans plus plans shared through
 * active organization/site memberships. Callers then scope their own queries
 * by this id list, so no cross-organization plan can be listed or counted.
 */
export async function listAccessiblePlanIds(db: AccessDb, userId: string) {
  if (!userId.trim()) return [];
  const memberships = (await listActiveMemberships(db, userId)).filter((membership) =>
    PLAN_ACCESS_ROLES.has(membership.role),
  );
  const organizationIds = [...new Set(memberships.map((membership) => membership.organizationId))];
  const plans = await db.plan.findMany({
    where: organizationIds.length
      ? { OR: [{ userId }, { organizationId: { in: organizationIds } }] }
      : { userId },
    select: { id: true, userId: true, organizationId: true, siteId: true },
  });
  return plans
    .filter(
      (plan) =>
        plan.userId === userId ||
        memberships.some((membership) => membershipAllowsPlan(membership, plan)),
    )
    .map((plan) => plan.id);
}

/**
 * Write permission for wizard/import/document-mutation endpoints ("plan:write").
 * Same rule as prefill/evidence/product writes: legacy plan owner, or an active
 * in-scope membership with role ORG_ADMIN or AUTHOR (never read-only roles such as
 * EVALUATOR / RESPONSIBLE / REVIEWER / APPROVER).
 */
export function membershipAllowsPlanWrite(
  membership: Pick<ActiveMembership, "organizationId" | "siteId" | "role">,
  plan: PlanAccessFields,
) {
  return PLAN_CREATE_ROLES.has(membership.role) && membershipAllowsPlan(membership, plan);
}

export async function canWritePlan(
  db: AccessDb,
  plan: PlanAccessFields,
  userId: string,
  memberships?: readonly ActiveMembership[],
) {
  if (plan.userId === userId) return true;
  if (!plan.organizationId) return false;
  const rows =
    memberships?.filter((membership) => membership.organizationId === plan.organizationId) ??
    (await listActiveMemberships(db, userId, plan.organizationId));
  return rows.some((membership) => membershipAllowsPlanWrite(membership, plan));
}

/**
 * Distinguishes 404 (plan missing or no read access) from 403 (read-only member
 * attempting a write) without returning the plan to unauthorized callers.
 */
export async function getPlanWriteAccess(db: AccessDb, planId: string, userId: string) {
  if (!planId.trim() || !userId.trim()) return null;
  const plan = await db.plan.findUnique({ where: { id: planId } });
  if (!plan) return null;
  const memberships = plan.organizationId
    ? await listActiveMemberships(db, userId, plan.organizationId)
    : [];
  const canRead =
    plan.userId === userId || memberships.some((m) => membershipAllowsPlan(m, plan));
  if (!canRead) return null;
  const canWrite =
    plan.userId === userId || memberships.some((m) => membershipAllowsPlanWrite(m, plan));
  return { plan, canRead, canWrite };
}
