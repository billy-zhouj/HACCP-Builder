import test from "node:test";
import assert from "node:assert/strict";
import {
  getAccessiblePlan,
  isMembershipActive,
  listAccessiblePlanIds,
  membershipAllowsPlan,
  membershipAllowsPlanWrite,
  canWritePlan,
  getPlanWriteAccess,
  listActiveMemberships,
  type AccessDb,
} from "../src/modules/auth/access";
import { OrganizationError, resolvePlanCreateScope } from "../src/modules/auth/organizations";
import { ImportError, requireOwnedPlan, type ImportDb } from "../src/modules/imports/importPersistence";
import { inventory, inventoryQuery } from "../src/modules/imports/legacyInventory";

type PlanRow = {
  id: string;
  userId: string;
  organizationId: string | null;
  siteId: string | null;
};
type MembershipRow = {
  id: string;
  organizationId: string;
  userId: string;
  siteId: string | null;
  role: string;
  activeFrom: Date;
  activeTo: Date | null;
  createdAt: Date;
};
type SiteRow = { id: string; organizationId: string; name: string };

const day = 86_400_000;
const now = Date.now();
const past = new Date(now - day);
const future = new Date(now + day);

const plans: PlanRow[] = [
  { id: "planA1", userId: "ownerA", organizationId: "orgA", siteId: "siteA1" },
  { id: "planA2", userId: "ownerA", organizationId: "orgA", siteId: "siteA2" },
  { id: "planA0", userId: "ownerA", organizationId: "orgA", siteId: null },
  { id: "planB1", userId: "ownerB", organizationId: "orgB", siteId: "siteB1" },
  { id: "legacyA", userId: "ownerA", organizationId: null, siteId: null },
];

const memberships: MembershipRow[] = [
  {
    id: "mA1",
    organizationId: "orgA",
    userId: "siteMember",
    siteId: "siteA1",
    role: "AUTHOR",
    activeFrom: past,
    activeTo: future,
    createdAt: past,
  },
  {
    id: "mAall",
    organizationId: "orgA",
    userId: "orgWide",
    siteId: null,
    role: "REVIEWER",
    activeFrom: past,
    activeTo: future,
    createdAt: past,
  },
  {
    id: "mB1",
    organizationId: "orgB",
    userId: "memberB",
    siteId: "siteB1",
    role: "AUTHOR",
    activeFrom: past,
    activeTo: future,
    createdAt: past,
  },
  {
    id: "mExpired",
    organizationId: "orgA",
    userId: "expired",
    siteId: "siteA1",
    role: "AUTHOR",
    activeFrom: new Date(now - 2 * day),
    activeTo: past,
    createdAt: past,
  },
  {
    id: "mFuture",
    organizationId: "orgA",
    userId: "future",
    siteId: "siteA1",
    role: "AUTHOR",
    activeFrom: future,
    activeTo: null,
    createdAt: past,
  },
  {
    id: "mRules",
    organizationId: "orgA",
    userId: "ruleMaintainer",
    siteId: null,
    role: "RULE_MAINTAINER",
    activeFrom: past,
    activeTo: null,
    createdAt: past,
  },
  {
    id: "mReviewer",
    organizationId: "orgA",
    userId: "reviewerOnly",
    siteId: "siteA1",
    role: "REVIEWER",
    activeFrom: past,
    activeTo: future,
    createdAt: past,
  },
];

const sites: SiteRow[] = [
  { id: "siteA1", organizationId: "orgA", name: "一车间" },
  { id: "siteA2", organizationId: "orgA", name: "一车间" },
  { id: "siteB1", organizationId: "orgB", name: "一车间" },
];

function matches(row: Record<string, any>, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as any[]).some((condition) => matches(row, condition));
    if (key === "AND") return (value as any[]).every((condition) => matches(row, condition));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if ("in" in value) return (value as any).in.includes(row[key]);
      if ("not" in value) return row[key] !== (value as any).not;
      if ("lte" in value) return row[key] <= (value as any).lte;
      if ("gt" in value) return row[key] > (value as any).gt;
    }
    return row[key] === value;
  });
}

function makeDb() {
  return {
    plan: {
      findUnique: async ({ where }: any) => plans.find((plan) => plan.id === where.id) ?? null,
      findMany: async ({ where }: any) => plans.filter((plan) => matches(plan, where)),
    },
    membership: {
      findMany: async ({ where }: any) =>
        memberships.filter((membership) => matches(membership, where)),
    },
    site: {
      findFirst: async ({ where }: any) =>
        sites.find((site) => matches(site, where)) ?? null,
    },
  } as unknown as AccessDb;
}

test("A02 两家同名企业的成员按组织、场所和有效期隔离，不能凭名称合并或读取另一家", async () => {
  const db = makeDb();

  assert.equal(isMembershipActive({ activeFrom: past, activeTo: past }, new Date(now)), false);
  assert.equal(isMembershipActive({ activeFrom: future, activeTo: null }, new Date(now)), false);
  assert.equal(isMembershipActive({ activeFrom: past, activeTo: future }, new Date(now)), true);
  assert.equal(
    membershipAllowsPlan(
      { organizationId: "orgA", siteId: "siteA1", role: "AUTHOR" },
      plans[0],
    ),
    true,
  );
  assert.equal(
    membershipAllowsPlan(
      { organizationId: "orgA", siteId: "siteA2", role: "AUTHOR" },
      plans[0],
    ),
    false,
  );
  assert.equal(
    membershipAllowsPlan(
      { organizationId: "orgA", siteId: "siteA1", role: "RULE_MAINTAINER" },
      plans[0],
    ),
    false,
  );

  // Both organizations and sites share the same names. Access still follows ids.
  assert.equal(sites.filter((site) => site.name === "一车间").length, 3);

  // Legacy owner fallback remains intact; legacy plans are not shared by name.
  assert.equal((await getAccessiblePlan(db, "legacyA", "ownerA"))?.id, "legacyA");
  assert.equal(await getAccessiblePlan(db, "legacyA", "siteMember"), null);
  assert.equal((await getAccessiblePlan(db, "planA1", "ownerA"))?.id, "planA1");

  // Site-scoped member: only siteA1 in orgA.
  assert.equal((await getAccessiblePlan(db, "planA1", "siteMember"))?.id, "planA1");
  assert.equal(await getAccessiblePlan(db, "planA2", "siteMember"), null);
  assert.equal(await getAccessiblePlan(db, "planA0", "siteMember"), null);
  assert.equal(await getAccessiblePlan(db, "planB1", "siteMember"), null);

  // Organization-wide reviewer sees all orgA sites but nothing from orgB.
  assert.equal((await getAccessiblePlan(db, "planA1", "orgWide"))?.id, "planA1");
  assert.equal((await getAccessiblePlan(db, "planA2", "orgWide"))?.id, "planA2");
  assert.equal((await getAccessiblePlan(db, "planA0", "orgWide"))?.id, "planA0");
  assert.equal(await getAccessiblePlan(db, "planB1", "orgWide"), null);

  // The member of the other same-name company sees only its own plan.
  assert.equal((await getAccessiblePlan(db, "planB1", "memberB"))?.id, "planB1");
  assert.equal(await getAccessiblePlan(db, "planA1", "memberB"), null);
  assert.equal(await getAccessiblePlan(db, "planA2", "memberB"), null);

  // Expired, future and rule-only memberships do not grant plan access.
  assert.equal(await getAccessiblePlan(db, "planA1", "expired"), null);
  assert.equal(await getAccessiblePlan(db, "planA1", "future"), null);
  assert.equal(await getAccessiblePlan(db, "planA1", "ruleMaintainer"), null);
  assert.equal(await getAccessiblePlan(db, "planA1", "nobody"), null);

  assert.deepEqual(
    (await listAccessiblePlanIds(db, "siteMember")).sort(),
    ["planA1"],
  );
  assert.deepEqual(
    (await listAccessiblePlanIds(db, "orgWide")).sort(),
    ["planA0", "planA1", "planA2"],
  );
  assert.deepEqual(
    (await listAccessiblePlanIds(db, "ownerA")).sort(),
    ["legacyA", "planA0", "planA1", "planA2"],
  );
  assert.deepEqual(
    (await listAccessiblePlanIds(db, "memberB")).sort(),
    ["planB1"],
  );
  assert.deepEqual(await listAccessiblePlanIds(db, "nobody"), []);
  assert.equal((await listActiveMemberships(db, "siteMember")).length, 1);

  // Import/review routes go through the same plan gate: the authorized member
  // can reach its plan, while the other company's member gets a hidden 404.
  const importDb = db as unknown as ImportDb;
  await requireOwnedPlan(importDb, { id: "siteMember", email: "m@example.com" }, "planA1");
  await assert.rejects(
    () => requireOwnedPlan(importDb, { id: "memberB", email: "b@example.com" }, "planA1"),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  await assert.rejects(
    () =>
      requireOwnedPlan(
        importDb,
        { id: "ruleMaintainer", email: "r@example.com" },
        "planA1",
      ),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
});

test("组织计划创建按角色和场所授权；个人计划仍保持旧入口", async () => {
  const db = makeDb();

  assert.deepEqual(
    await resolvePlanCreateScope(db as any, "siteMember", { organizationId: "orgA", siteId: "siteA1" }),
    { organizationId: "orgA", siteId: "siteA1" },
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "siteMember", { organizationId: "orgA" }),
    (error: unknown) => error instanceof OrganizationError && error.code === "SITE_SCOPE_REQUIRED",
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "siteMember", { organizationId: "orgA", siteId: "siteA2" }),
    (error: unknown) => error instanceof OrganizationError && error.status === 403,
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "siteMember", { organizationId: "orgB", siteId: "siteB1" }),
    (error: unknown) => error instanceof OrganizationError && error.status === 404,
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "orgWide", { organizationId: "orgA", siteId: "siteA1" }),
    (error: unknown) => error instanceof OrganizationError && error.code === "PLAN_CREATE_REQUIRED",
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "reviewerOnly", { organizationId: "orgA", siteId: "siteA1" }),
    (error: unknown) => error instanceof OrganizationError && error.code === "PLAN_CREATE_REQUIRED",
  );
  assert.deepEqual(
    await resolvePlanCreateScope(db as any, "siteMember", {}),
    { organizationId: null, siteId: null },
  );
  await assert.rejects(
    () => resolvePlanCreateScope(db as any, "siteMember", { siteId: "siteA1" }),
    (error: unknown) => error instanceof OrganizationError && error.code === "SITE_REQUIRES_ORGANIZATION",
  );
});

test("A03 旧库盘点按可查看计划只读统计，保留 false 值且不改变原记录", () => {
  const oldPlans = [
    {
      id: "legacy-1",
      userId: "owner",
      products: [
        {
          id: "prod-1",
          processSteps: [
            {
              id: "step-1",
              hazards: [
                {
                  id: "h1",
                  ccpQ1CanBeControlledByPrp: false,
                  ccpQ4WillLaterStepEliminate: true,
                },
                { id: "h2" },
              ],
            },
          ],
        },
      ],
    },
    {
      id: "legacy-2",
      userId: "owner2",
      products: [
        {
          id: "prod-2",
          processSteps: [
            {
              id: "step-2",
              hazards: [
                { id: "h3", ccpQ1DoControlMeasuresExist: false },
                { id: "h4", ccpQ1CanBeControlledByPrp: true, ccpQ4CanStepPreventOrEliminate: false },
              ],
            },
          ],
        },
      ],
    },
  ];
  const snapshot = structuredClone(oldPlans);
  const allowed = new Set(["legacy-1", "legacy-2"]);
  const result = inventory("member", oldPlans, allowed);

  assert.equal(result.plans, 2);
  assert.deepEqual(result.counts, { 仅新: 1, 仅旧: 1, 并存: 1, 均无: 1 });
  assert.equal(result.rows.find((row) => row.hazard === "h1")?.modern[0], false);
  assert.equal(result.rows.find((row) => row.hazard === "h3")?.old[0], false);
  assert.equal(result.rows.find((row) => row.hazard === "h4")?.modern[3], false);
  assert.deepEqual(result.totals, {
    plans: 2,
    products: 2,
    steps: 2,
    hazards: 4,
    modern: 3,
    legacy: 2,
  });
  assert.equal(
    result.sha256,
    inventory("member", structuredClone(oldPlans), allowed).sha256,
  );
  assert.deepEqual(oldPlans, snapshot);
  assert.throws(() => inventory("member", oldPlans), /不属于/);
  assert.deepEqual(inventoryQuery("member", ["legacy-1", "legacy-2"]).where, {
    id: { in: ["legacy-1", "legacy-2"] },
  });
});

test("0.4 plan:write gate blocks read-only members from import parsing and doc conversion", async () => {
  const db = makeDb();

  // Plan owner and in-scope AUTHOR can write.
  assert.equal((await getPlanWriteAccess(db, "planA1", "ownerA"))?.canWrite, true);
  assert.equal((await getPlanWriteAccess(db, "planA1", "siteMember"))?.canWrite, true);
  assert.equal(await canWritePlan(db, plans[0]!, "ownerA"), true);

  // Read-only roles (REVIEWER org-wide or site-scoped) can read but never write.
  for (const uid of ["orgWide", "reviewerOnly"]) {
    const access = await getPlanWriteAccess(db, "planA1", uid);
    assert.ok(access, `${uid} should have read access`);
    assert.equal(access.canRead, true);
    assert.equal(access.canWrite, false, `${uid} must not have write access`);
  }
  assert.equal(await canWritePlan(db, plans[0]!, "orgWide"), false);

  // Cross-site AUTHOR, other-org member, RULE_MAINTAINER, expired/future memberships denied.
  assert.equal(await getPlanWriteAccess(db, "planA2", "siteMember"), null);
  assert.equal(await getPlanWriteAccess(db, "planA1", "memberB"), null);
  assert.equal(await getPlanWriteAccess(db, "planA1", "ruleMaintainer"), null);
  assert.equal(await getPlanWriteAccess(db, "planA1", "expired"), null);
  assert.equal(await getPlanWriteAccess(db, "planA1", "future"), null);

  // Legacy personal plan (organizationId null): owner writes, everyone else denied.
  assert.equal((await getPlanWriteAccess(db, "legacyA", "ownerA"))?.canWrite, true);
  assert.equal(await getPlanWriteAccess(db, "legacyA", "siteMember"), null);
  assert.equal(await getPlanWriteAccess(db, "missing-plan", "ownerA"), null);
  assert.equal(await getPlanWriteAccess(db, "planA1", ""), null);

  // Every read-only organization role maps to non-write in the permission matrix.
  for (const role of ["EVALUATOR", "RESPONSIBLE", "REVIEWER", "APPROVER", "RULE_MAINTAINER"]) {
    assert.equal(
      membershipAllowsPlanWrite({ organizationId: "orgA", siteId: null, role }, plans[0]!),
      false,
      `${role} must not be allowed plan write`,
    );
  }
  for (const role of ["ORG_ADMIN", "AUTHOR"]) {
    assert.equal(
      membershipAllowsPlanWrite({ organizationId: "orgA", siteId: null, role }, plans[0]!),
      true,
      `${role} should be allowed plan write`,
    );
  }
});
