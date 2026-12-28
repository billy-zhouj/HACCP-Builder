// Unified organization/plan permission matrix and SoD policy (V2 §5.1, ADR-002).
//
// All authorization decisions live in this module:
//   - access.ts delegates its read/write helpers here (single permission logic);
//   - freeze.service.ts and fact.service.ts call assertCan() + assertSoD() before writes.
import type { PrismaClient } from "@prisma/client";
import { ORG_ADMIN_ROLES, PLAN_ACCESS_ROLES, PLAN_CREATE_ROLES, type OrganizationRole } from "./roles";

export { ORGANIZATION_ROLES, PLAN_ACCESS_ROLES, PLAN_CREATE_ROLES, ORG_ADMIN_ROLES } from "./roles";
export type { OrganizationRole } from "./roles";

export type PermissionAction =
  | "plan:read"
  | "plan:write"
  | "fact:propose"
  | "fact:confirm"
  | "plan:submit"
  | "plan:freeze"
  | "org:manage";

export const ROLE_ACTION_MATRIX: Record<PermissionAction, ReadonlySet<string>> = {
  "plan:read": PLAN_ACCESS_ROLES,
  "plan:write": PLAN_CREATE_ROLES,
  "fact:propose": new Set(["ORG_ADMIN", "AUTHOR", "EVALUATOR"]),
  "fact:confirm": new Set(["ORG_ADMIN", "EVALUATOR", "RESPONSIBLE", "REVIEWER"]), // AUTHOR optional via policy
  "plan:submit": new Set(["ORG_ADMIN", "AUTHOR"]),
  "plan:freeze": new Set(["ORG_ADMIN", "RESPONSIBLE", "APPROVER"]),
  "org:manage": new Set(["ORG_ADMIN"]),
};

export class PermissionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PermissionError";
  }
}

export type ActiveMembership = {
  id: string;
  organizationId: string;
  userId: string;
  siteId: string | null;
  role: string;
  activeFrom: Date;
  activeTo: Date | null;
};

export type PermissionDb = Pick<PrismaClient, "membership">;

export function isMembershipActive(
  membership: Pick<ActiveMembership, "activeFrom" | "activeTo">,
  now = new Date(),
) {
  return (
    membership.activeFrom.getTime() <= now.getTime() &&
    (!membership.activeTo || membership.activeTo.getTime() > now.getTime())
  );
}

export async function listActiveMemberships(
  db: PermissionDb,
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

export type PolicyOptions = {
  /** Allow AUTHOR to confirm facts (default false per §5.1). */
  allowAuthorConfirm?: boolean;
  /** Observation-window fallback: legacy Plan.userId keeps plan:read / plan:write. Default true. */
  legacyOwnerFallback?: boolean;
};

export function roleAllowsAction(
  role: string,
  action: PermissionAction,
  options: PolicyOptions = {},
): boolean {
  if (role === "RULE_MAINTAINER") return false;
  if (action === "fact:confirm" && role === "AUTHOR" && options.allowAuthorConfirm) return true;
  return ROLE_ACTION_MATRIX[action].has(role);
}

export function membershipScopeMatchesPlan(
  membership: Pick<ActiveMembership, "organizationId" | "siteId">,
  plan: { organizationId: string | null; siteId: string | null },
): boolean {
  if (!plan.organizationId || membership.organizationId !== plan.organizationId) return false;
  return membership.siteId === null || membership.siteId === plan.siteId;
}

/** Pure matrix evaluation given the user's already-loaded memberships. */
export function evaluatePlanPermission(
  memberships: readonly ActiveMembership[],
  plan: { organizationId: string | null; siteId: string | null; userId?: string | null },
  userId: string,
  action: PermissionAction,
  options: PolicyOptions = {},
): boolean {
  const now = new Date();
  const matching = memberships.filter(
    (m) =>
      isMembershipActive(m, now) &&
      membershipScopeMatchesPlan(m, plan) &&
      roleAllowsAction(m.role, action, options),
  );
  if (matching.length > 0) return true;
  // Legacy Plan.userId read/write compatibility during the 2A observation window (V2 §7 2A.5).
  const fallback = options.legacyOwnerFallback !== false;
  if (
    fallback &&
    plan.userId === userId &&
    (action === "plan:read" || action === "plan:write")
  ) {
    return true;
  }
  // Pre-backfill legacy plan without organization: owner fallback only.
  if (!plan.organizationId && plan.userId === userId && (action === "plan:submit" || action === "fact:propose")) {
    return true;
  }
  return false;
}

export type AssertResource = {
  planId?: string;
  organizationId?: string | null;
  siteId?: string | null;
};

/**
 * Unified write/service permission gate. Throws PermissionError:
 *   - 404 PLAN_NOT_FOUND when the plan does not exist or caller has no relation to its org (no info leak);
 *   - 403 PERMISSION_DENIED when caller is a member of the org but lacks the role for `action`.
 * Returns context including plan, organization (isPersonal/sodEnabled) and matched roles.
 */
export async function assertCan(
  db: PrismaClient,
  actor: string | { id: string },
  resource: AssertResource,
  action: PermissionAction,
  options: PolicyOptions = {},
) {
  const userId = typeof actor === "string" ? actor : actor.id;
  if (!userId || !userId.trim()) throw new PermissionError(401, "UNAUTHORIZED", "未授权");

  let plan: any = null;
  let organizationId = resource.organizationId ?? null;
  let siteId = resource.siteId ?? null;
  let organization: { id: string; isPersonal: boolean; sodEnabled: boolean } | null = null;

  if (resource.planId) {
    plan = await db.plan.findUnique({
      where: { id: resource.planId },
      include: { organization: { select: { id: true, isPersonal: true, sodEnabled: true } } },
    });
    if (!plan) throw new PermissionError(404, "PLAN_NOT_FOUND", "未找到计划");
    organizationId = plan.organizationId;
    siteId = plan.siteId;
    organization = plan.organization ?? null;
  } else if (organizationId && (db as any).organization?.findUnique) {
    organization = await db.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, isPersonal: true, sodEnabled: true },
    });
  }

  const memberships = organizationId
    ? (await listActiveMemberships(db, userId, organizationId)).filter((m) =>
        isMembershipActive(m) && (m.siteId === null || m.siteId === siteId),
      )
    : [];

  // Pure matrix + transitional legacy owner fallback (when there is a plan record).
  if (plan && evaluatePlanPermission(memberships, plan, userId, action, options)) {
    const orgWide = memberships.filter((m) => m.siteId === null || m.siteId === siteId);
    return { userId, organizationId, siteId, plan, organization, memberships: orgWide };
  }

  // Non-plan resources (e.g. org:manage) with explicit organizationId:
  if (!plan && organizationId) {
    const allOrgMemberships = await listActiveMemberships(db, userId, organizationId);
    if (allOrgMemberships.some((m) => roleAllowsAction(m.role, action, options) && (m.siteId === null || m.siteId === siteId))) {
      return { userId, organizationId, siteId, plan: null, organization, memberships: allOrgMemberships };
    }
    if (allOrgMemberships.length > 0) {
      throw new PermissionError(403, "PERMISSION_DENIED", `当前角色无权执行 ${action}`);
    }
  }

  // Distinguish "has some membership in org but wrong role/site" (403) from complete non-membership (404).
  if (organizationId) {
    const anyInOrg = await listActiveMemberships(db, userId, organizationId);
    const hasRelation =
      anyInOrg.some((m) => m.siteId === null || m.siteId === siteId) || (plan && plan.userId === userId);
    if (hasRelation) {
      throw new PermissionError(403, "PERMISSION_DENIED", `当前角色无权执行 ${action}`);
    }
  }
  throw new PermissionError(404, "PLAN_NOT_FOUND", "未找到计划");
}

export type SoDInput = {
  action: "freeze" | "fact:confirm";
  actorId: string;
  /** Freeze: revision.submittedById. Field confirm: last proposer's user id. */
  submittedById: string | null;
  isPersonal: boolean;
  sodEnabled?: boolean | null;
  isOrgAdmin?: boolean;
  overrideReason?: string | null;
};

/**
 * Separation-of-duties policy (V2 §5.1):
 *  1. Anchor is submittedById (freeze) / proposerId (fact confirm), never createdById.
 *  2. Personal space (isPersonal) exempts self-review and records selfApproved=true on freeze.
 *  3. Enterprise space with sodEnabled=true blocks self-freeze unless an ORG_ADMIN explicitly
 *     overrides with a non-empty reason (audited in snapshot.sodAudit).
 */
export function evaluateSoD(input: SoDInput): { selfApproved: boolean; overrideApplied: boolean } {
  const selfSubmitted = !!input.submittedById && input.submittedById === input.actorId;
  if (input.isPersonal) {
    return { selfApproved: input.action === "freeze" || selfSubmitted, overrideApplied: false };
  }
  if (!selfSubmitted) return { selfApproved: false, overrideApplied: false };
  if (input.sodEnabled === false) return { selfApproved: false, overrideApplied: false };

  const reason = input.overrideReason?.trim();
  if (input.isOrgAdmin && reason) {
    return { selfApproved: input.action === "freeze", overrideApplied: true };
  }
  throw new PermissionError(
    403,
    "SOD_SELF_APPROVAL_FORBIDDEN",
    input.action === "freeze"
      ? "企业组织启用职责分离：本轮复核提交人不能自行冻结（ORG_ADMIN 紧急 override 须填写理由）"
      : "职责分离策略下不能确认本人提议的字段事实，请由其他复核人处理",
  );
}

export function assertSoD(input: SoDInput) {
  return evaluateSoD(input);
}
