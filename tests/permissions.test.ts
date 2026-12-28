import test from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_ACTION_MATRIX,
  PermissionError,
  roleAllowsAction,
  evaluatePlanPermission,
  evaluateSoD,
  type PermissionAction,
  type ActiveMembership,
} from "../src/modules/organizations/permissions";
import { canonicalJson, sha256OfCanonical } from "../src/modules/plans/freeze.service";
import {
  isFrozenStatus,
  toLegacyRevisionStatus,
  normalizeRevisionDto,
} from "../src/modules/plans/revisionStatus";

const NOW = Date.now();

function membership(role: string, overrides: Partial<ActiveMembership> = {}): ActiveMembership {
  return {
    id: `m-${role}`,
    organizationId: "org1",
    userId: "u1",
    siteId: null,
    role,
    activeFrom: new Date(NOW - 86_400_000),
    activeTo: null,
    ...overrides,
  };
}

test("权限矩阵严格符合 V2 §5.1 七角色×七动作（RULE_MAINTAINER 不可读，AUTHOR 不可确认事实）", () => {
  const expected: Record<PermissionAction, string[]> = {
    "plan:read": ["ORG_ADMIN", "AUTHOR", "EVALUATOR", "RESPONSIBLE", "REVIEWER", "APPROVER"],
    "plan:write": ["ORG_ADMIN", "AUTHOR"],
    "fact:propose": ["ORG_ADMIN", "AUTHOR", "EVALUATOR"],
    "fact:confirm": ["ORG_ADMIN", "EVALUATOR", "RESPONSIBLE", "REVIEWER"],
    "plan:submit": ["ORG_ADMIN", "AUTHOR"],
    "plan:freeze": ["ORG_ADMIN", "RESPONSIBLE", "APPROVER"],
    "org:manage": ["ORG_ADMIN"],
  };
  const roles = [
    "ORG_ADMIN",
    "AUTHOR",
    "EVALUATOR",
    "RESPONSIBLE",
    "REVIEWER",
    "APPROVER",
    "RULE_MAINTAINER",
  ];
  for (const [action, allowedRoles] of Object.entries(expected) as Array<[PermissionAction, string[]]>) {
    assert.deepEqual([...ROLE_ACTION_MATRIX[action]].sort(), [...allowedRoles].sort(), `matrix row ${action}`);
    for (const role of roles) {
      assert.equal(
        roleAllowsAction(role, action),
        allowedRoles.includes(role),
        `${role} -> ${action}`,
      );
    }
  }
  // Policy flag can optionally open AUTHOR confirm, never RULE_MAINTAINER read.
  assert.equal(roleAllowsAction("AUTHOR", "fact:confirm", { allowAuthorConfirm: true }), true);
  assert.equal(roleAllowsAction("RULE_MAINTAINER", "plan:read", { allowAuthorConfirm: true }), false);
});

test("成员有效期与场所范围决定权限；过渡观察期保留原 userId 读写回退", () => {
  const plan = { organizationId: "org1", siteId: "siteA", userId: "owner" };
  const siteScoped = membership("AUTHOR", { siteId: "siteA" });
  assert.equal(evaluatePlanPermission([siteScoped], plan, "other", "plan:write"), true);
  assert.equal(
    evaluatePlanPermission([siteScoped], { ...plan, siteId: "siteB" }, "other", "plan:write"),
    false,
  );
  const expired = membership("ORG_ADMIN", { activeTo: new Date(NOW - 1000) });
  assert.equal(evaluatePlanPermission([expired], plan, "other", "plan:write"), false);
  const future = membership("ORG_ADMIN", { activeFrom: new Date(NOW + 100_000) });
  assert.equal(evaluatePlanPermission([future], plan, "other", "plan:read"), false);

  // Legacy owner fallback during observation window
  assert.equal(evaluatePlanPermission([], plan, "owner", "plan:write"), true);
  assert.equal(
    evaluatePlanPermission([], plan, "owner", "plan:write", { legacyOwnerFallback: false }),
    false,
  );
  // Non-owner with only EVALUATOR role can read, never write/freeze.
  const ev = membership("EVALUATOR");
  assert.equal(evaluatePlanPermission([ev], plan, "other", "plan:read"), true);
  assert.equal(evaluatePlanPermission([ev], plan, "other", "plan:write"), false);
  assert.equal(evaluatePlanPermission([ev], plan, "other", "plan:freeze"), false);
});

test("SoD 以 submittedById 为锚点：个人空间豁免，企业空间自审 403，ORG_ADMIN override 需理由", () => {
  // Personal space self-approval allowed and flagged.
  assert.deepEqual(
    evaluateSoD({ action: "freeze", actorId: "u1", submittedById: "u1", isPersonal: true }),
    { selfApproved: true, overrideApplied: false },
  );
  // Enterprise: submitter != freezer passes (createdById is irrelevant).
  assert.deepEqual(
    evaluateSoD({ action: "freeze", actorId: "approver", submittedById: "submitter", isPersonal: false }),
    { selfApproved: false, overrideApplied: false },
  );
  // Enterprise: submitter == freezer blocked with 403 SOD_SELF_APPROVAL_FORBIDDEN.
  try {
    assert.throws(
      () => evaluateSoD({ action: "freeze", actorId: "admin", submittedById: "admin", isPersonal: false, isOrgAdmin: true }),
      (e: any) => {
        assert.ok(e instanceof PermissionError);
        assert.equal(e.status, 403);
        assert.equal(e.code, "SOD_SELF_APPROVAL_FORBIDDEN");
        return true;
      },
    );
  } catch (e) {
    throw e;
  }
  // ORG_ADMIN override WITHOUT reason still blocked; WITH reason allowed & audited.
  assert.throws(
    () => evaluateSoD({ action: "freeze", actorId: "admin", submittedById: "admin", isPersonal: false, isOrgAdmin: true, overrideReason: "  " }),
    (e: any) => e instanceof PermissionError && e.status === 403,
  );
  assert.deepEqual(
    evaluateSoD({ action: "freeze", actorId: "admin", submittedById: "admin", isPersonal: false, isOrgAdmin: true, overrideReason: "紧急变更已线下会签" }),
    { selfApproved: true, overrideApplied: true },
  );
  // Non-admin cannot override even with a reason.
  assert.throws(
    () => evaluateSoD({ action: "freeze", actorId: "u1", submittedById: "u1", isPersonal: false, isOrgAdmin: false, overrideReason: "reason" }),
    (e: any) => e instanceof PermissionError && e.status === 403,
  );
  // Organization can explicitly disable SoD.
  assert.deepEqual(
    evaluateSoD({ action: "freeze", actorId: "u1", submittedById: "u1", isPersonal: false, sodEnabled: false }),
    { selfApproved: false, overrideApplied: false },
  );
});

test("规范化 JSON 与 sha256 不受对象键序影响；修订状态 FROZEN↔APPROVED 过渡映射集中一致", () => {
  const a = { b: 2, a: { d: 4, c: 3 }, arr: [1, 2] };
  const b = { a: { c: 3, d: 4 }, arr: [1, 2], b: 2 };
  assert.equal(canonicalJson(a), canonicalJson(b));
  assert.equal(sha256OfCanonical(a), sha256OfCanonical(b));
  assert.match(sha256OfCanonical(a), /^[0-9a-f]{64}$/);
  assert.notEqual(sha256OfCanonical([1, 2]), sha256OfCanonical([2, 1]));

  assert.equal(isFrozenStatus("FROZEN"), true);
  assert.equal(isFrozenStatus("APPROVED"), true); // legacy approved rows treated as immutable snapshots
  assert.equal(isFrozenStatus("DRAFT"), false);
  assert.equal(toLegacyRevisionStatus("FROZEN"), "APPROVED");
  assert.equal(toLegacyRevisionStatus("IN_REVIEW"), "DRAFT");
  assert.deepEqual(normalizeRevisionDto({ status: "FROZEN", id: "r1" }), {
    status: "FROZEN",
    legacyStatus: "APPROVED",
    id: "r1",
  });
});
