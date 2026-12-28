// Organization/site membership checks shared by server pages and API routes.
//
// Permission matrix & SoD rules live in one place: src/modules/organizations/permissions.ts.
// During the Phase 2A observation window (V2 §7 2A.5):
//   - legacy owner (Plan.userId) keeps plan:read / plan:write fallback;
//   - active organization/site members follow ROLE_ACTION_MATRIX (RULE_MAINTAINER cannot read).
import type { PrismaClient } from "@prisma/client";
import {
  isMembershipActive,
  listActiveMemberships,
  membershipScopeMatchesPlan,
  roleAllowsAction,
  evaluatePlanPermission,
  type ActiveMembership,
  type PolicyOptions,
} from "@/modules/organizations/permissions";

export {
  ORGANIZATION_ROLES,
  type OrganizationRole,
  PLAN_ACCESS_ROLES,
  PLAN_CREATE_ROLES,
  ORG_ADMIN_ROLES,
} from "@/modules/organizations/roles";

export { isMembershipActive, listActiveMemberships };
export type { ActiveMembership };

export type AccessDb = Pick<PrismaClient, "plan" | "membership">;
export type MembershipDb = Pick<PrismaClient, "membership">;

export type PlanAccessFields = {
  userId: string;
  organizationId: string | null;
  siteId: string | null;
};

export function membershipAllowsPlan(
  membership: Pick<ActiveMembership, "organizationId" | "siteId" | "role">,
  plan: PlanAccessFields,
) {
  return (
    membershipScopeMatchesPlan(membership, plan) &&
    roleAllowsAction(membership.role, "plan:read")
  );
}

export function membershipAllowsPlanWrite(
  membership: Pick<ActiveMembership, "organizationId" | "siteId" | "role">,
  plan: PlanAccessFields,
) {
  return (
    membershipScopeMatchesPlan(membership, plan) &&
    roleAllowsAction(membership.role, "plan:write")
  );
}

async function membershipsFor(
  db: AccessDb,
  userId: string,
  plan: PlanAccessFields,
  supplied?: readonly ActiveMembership[],
): Promise<ActiveMembership[]> {
  if (supplied) return supplied.filter((m) => m.organizationId === plan.organizationId);
  return plan.organizationId ? listActiveMemberships(db, userId, plan.organizationId) : [];
}

export async function canAccessPlan(
  db: AccessDb,
  plan: PlanAccessFields,
  userId: string,
  memberships?: readonly ActiveMembership[],
  options: PolicyOptions = {},
) {
  const rows = await membershipsFor(db, userId, plan, memberships);
  return evaluatePlanPermission(rows, plan, userId, "plan:read", options);
}

/** Returns the full plan when accessible, otherwise null (callers map to 404). */
export async function getAccessiblePlan(
  db: AccessDb,
  planId: string,
  userId: string,
  options: PolicyOptions = {},
) {
  if (!planId.trim() || !userId.trim()) return null;
  const plan = await db.plan.findUnique({ where: { id: planId } });
  if (!plan) return null;
  return (await canAccessPlan(db, plan, userId, undefined, options)) ? plan : null;
}

/**
 * Plan ids visible to a user: legacy owner plans plus plans shared through
 * active organization/site memberships. Callers scope queries by these ids so
 * no cross-organization plan can be listed or counted.
 */
export async function listAccessiblePlanIds(db: AccessDb, userId: string) {
  if (!userId.trim()) return [];
  const memberships = (await listActiveMemberships(db, userId)).filter((membership) =>
    membershipAllowsPlanRoleRead(membership.role),
  );
  const organizationIds = [...new Set(memberships.map((membership) => membership.organizationId))];
  const plans = await db.plan.findMany({
    where: organizationIds.length
      ? { OR: [{ userId }, { organizationId: { in: organizationIds } }] }
      : { userId },
    select: { id: true, userId: true, organizationId: true, siteId: true },
  });
  return plans
    .filter((plan) => evaluatePlanPermission(memberships, plan, userId, "plan:read"))
    .map((plan) => plan.id);
}

function membershipAllowsPlanRoleRead(role: string) {
  return roleAllowsAction(role, "plan:read");
}

export async function canWritePlan(
  db: AccessDb,
  plan: PlanAccessFields,
  userId: string,
  memberships?: readonly ActiveMembership[],
  options: PolicyOptions = {},
) {
  const rows = await membershipsFor(db, userId, plan, memberships);
  return evaluatePlanPermission(rows, plan, userId, "plan:write", options);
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
  const canRead = evaluatePlanPermission(memberships, plan, userId, "plan:read");
  if (!canRead) return null;
  const canWrite = evaluatePlanPermission(memberships, plan, userId, "plan:write");
  return { plan, canRead, canWrite };
}
