// Single source for organization role identifiers. Re-exported by modules/auth/access
// so existing imports from "@/modules/auth/access" keep working unchanged.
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

// RULE_MAINTAINER never reads enterprise plan/source data.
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
