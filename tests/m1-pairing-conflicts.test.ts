import test from "node:test";
import assert from "node:assert/strict";
import {
  addFieldCandidate,
  getFactVersion,
  listFieldCandidates,
  listFieldConflicts,
  resolveFieldConflict,
} from "../src/modules/imports/importConflicts";
import {
  listStepMatches,
  proposeStepMatches,
  reviewStepMatch,
} from "../src/modules/imports/importPairing";
import { ImportError, type ImportActor, type ImportDb } from "../src/modules/imports/importPersistence";
import { matchStepCandidates } from "../src/domain/imports/stepPairing";
import { summarizeFieldCandidates } from "../src/domain/imports/fieldConflicts";

const owner: ImportActor = { id: "owner", email: "owner@example.com", name: "Owner" };
const other: ImportActor = { id: "other", email: "other@example.com" };
const shaA = "a".repeat(64);
const shaB = "b".repeat(64);
const shaC = "c".repeat(64);

type FakeState = {
  plans: { id: string; userId: string }[];
  products: { id: string; planId: string; name: string }[];
  steps: { id: string; productId: string; name: string; order: number; description?: string | null }[];
  batches: any[];
  stepMatches: any[];
  candidates: any[];
  facts: any[];
};

const file = (id: string, name: string, sha256: string) => ({
  id,
  name,
  sha256,
  parser: "m1-word-2",
  template: false,
  example: false,
});

const batch = (
  id: string,
  planId: string,
  sourceFile: ReturnType<typeof file>,
  anchors: any[],
) => ({
  id,
  planId,
  sourceFileId: sourceFile.id,
  sourceFile,
  createdById: owner.id,
  status: "PARSED",
  parser: "m1-word-2",
  issues: [],
  fingerprint: `fingerprint-${id}`,
  createdAt: new Date(),
  anchors: anchors.map((anchor, position) => ({
    id: anchor.id,
    batchId: id,
    at: anchor.at,
    raw: anchor.raw,
    heading: anchor.heading ?? "",
    field: anchor.field ?? null,
    hold: anchor.hold ?? null,
    position,
    transcriptionBy: null,
    transcriptionAt: null,
    createdAt: new Date(),
  })),
});

/** Minimal in-memory delegates for the pairing/conflict services. */
function makeDb(state: FakeState) {
  let sequence = 0;
  const id = (prefix: string) => `${prefix}${++sequence}`;
  const batchOf = (batchId: string) => state.batches.find((b) => b.id === batchId);
  const batchMeta = (b: any) => ({
    id: b.id,
    planId: b.planId,
    sourceFileId: b.sourceFileId,
    sourceFile: b.sourceFile,
  });
  const productOfStep = (step: any) => state.products.find((p) => p.id === step.productId);
  const anchorOf = (anchorId: string) => {
    for (const b of state.batches) {
      const anchor = b.anchors.find((a: any) => a.id === anchorId);
      if (anchor) return anchor;
    }
    return null;
  };
  const anchorView = (anchor: any) => {
    const b = batchOf(anchor.batchId);
    return { ...anchor, batch: b ? batchMeta(b) : null };
  };
  const stepView = (step: any) => {
    const product = productOfStep(step);
    return { ...step, product: product ? { id: product.id, name: product.name } : null };
  };
  const matchView = (match: any) => {
    const anchor = anchorOf(match.anchorId);
    const step = state.steps.find((s) => s.id === match.processStepId);
    return {
      ...match,
      anchor: anchor ? anchorView(anchor) : null,
      processStep: step ? stepView(step) : null,
      reviewer: match.reviewerId ? { id: match.reviewerId, name: match.reviewerName } : null,
    };
  };
  const candidateView = (candidate: any) => {
    const anchor = anchorOf(candidate.anchorId);
    return { ...candidate, anchor: anchor ? anchorView(anchor) : null };
  };
  const factView = (fact: any) => ({
    ...fact,
    sources: fact.sources.map((source: any) => {
      const candidate = state.candidates.find((c) => c.id === source.candidateId);
      return {
        factId: fact.id,
        candidateId: source.candidateId,
        candidate: candidate ? candidateView(candidate) : null,
      };
    }),
    reviewer: { id: fact.reviewerId, name: fact.reviewerName },
  });
  const matchesWhere = (row: any, where: any) => {
    for (const [key, value] of Object.entries(where ?? {})) {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const condition = value as { in?: unknown[]; not?: unknown };
        if (condition.in && !condition.in.includes(row[key])) return false;
        if ("not" in condition && row[key] === condition.not) return false;
      } else if (row[key] !== value) return false;
    }
    return true;
  };

  return {
    plan: {
      findFirst: async ({ where }: any) =>
        state.plans.some((p) => p.id === where.id && p.userId === where.userId)
          ? { id: where.id }
          : null,
      findUnique: async ({ where }: any) =>
        state.plans.find((p) => p.id === where.id) ?? null,
    },
    membership: { findMany: async () => [] },
    importBatch: {
      findFirst: async ({ where, select }: any) => {
        const b = state.batches.find((b) => b.id === where.id && b.planId === where.planId);
        if (!b) return null;
        const anchorWhere = select?.anchors?.where;
        return {
          ...b,
          sourceFile: b.sourceFile,
          anchors: b.anchors
            .filter((a: any) => !anchorWhere || matchesWhere(a, anchorWhere))
            .map(anchorView),
        };
      },
    },
    processStep: {
      findMany: async ({ where }: any) => {
        const planId = where?.product?.planId;
        return state.steps
          .filter((step) => {
            const product = productOfStep(step);
            return Boolean(product && (!planId || product.planId === planId));
          })
          .map(stepView);
      },
    },
    sourceAnchor: {
      findFirst: async ({ where }: any) => {
        if (!where.id) return null;
        const anchor = anchorOf(where.id);
        if (!anchor) return null;
        const b = batchOf(anchor.batchId);
        if (where.batch?.planId && b?.planId !== where.batch.planId) return null;
        return anchorView(anchor);
      },
    },
    stepMatch: {
      upsert: async ({ where, create }: any) => {
        const key = where.anchorId_processStepId;
        let match = state.stepMatches.find(
          (m) => m.anchorId === key.anchorId && m.processStepId === key.processStepId,
        );
        if (!match) {
          match = {
            id: id("sm"),
            createdAt: new Date(),
            reason: null,
            reviewerId: null,
            reviewerName: null,
            reviewedAt: null,
            ...create,
          };
          state.stepMatches.push(match);
        }
        return matchView(match);
      },
      findMany: async ({ where }: any) =>
        state.stepMatches.filter((m) => matchesWhere(m, where)).map(matchView),
      findFirst: async ({ where }: any) => {
        const match = state.stepMatches.find((m) => matchesWhere(m, where));
        return match ? matchView(match) : null;
      },
      update: async ({ where, data }: any) => {
        const match = state.stepMatches.find((m) => m.id === where.id);
        Object.assign(match, data);
        return matchView(match);
      },
    },
    fieldCandidate: {
      findFirst: async ({ where }: any) => {
        const candidate = state.candidates.find((c) => matchesWhere(c, where));
        return candidate ? candidateView(candidate) : null;
      },
      create: async ({ data }: any) => {
        const candidate = { id: id("fc"), createdAt: new Date(), ...data };
        state.candidates.push(candidate);
        return candidateView(candidate);
      },
      findMany: async ({ where }: any) =>
        state.candidates.filter((c) => matchesWhere(c, where)).map(candidateView),
    },
    factVersion: {
      findFirst: async ({ where, orderBy }: any) => {
        let facts = state.facts.filter((f) => matchesWhere(f, where));
        if (orderBy?.version === "desc") {
          facts = facts.slice().sort((a, b) => b.version - a.version);
        }
        return facts[0] ? factView(facts[0]) : null;
      },
      findMany: async ({ where }: any) =>
        state.facts
          .filter((f) => matchesWhere(f, where))
          .slice()
          .sort((a, b) => b.version - a.version)
          .map(factView),
      create: async ({ data }: any) => {
        const { sources, ...rest } = data;
        const fact = { id: id("fv"), time: new Date(), ...rest, sources: [] as any[] };
        for (const source of sources?.create ?? []) {
          fact.sources.push({ factId: fact.id, candidateId: source.candidateId });
        }
        state.facts.push(fact);
        return factView(fact);
      },
    },
  } as unknown as ImportDb;
}

test("A06 同名步骤分属不同产品和产线：只生成 IM-02 待核候选，不按名称自动连线", async () => {
  const state: FakeState = {
    plans: [
      { id: "plan1", userId: "owner" },
      { id: "plan2", userId: "owner" },
    ],
    products: [
      { id: "prodA", planId: "plan1", name: "A线产品甲" },
      { id: "prodB", planId: "plan1", name: "B线产品乙" },
      { id: "prodC", planId: "plan2", name: "其他计划产品" },
    ],
    steps: [
      { id: "step-cool-A", productId: "prodA", name: "冷却", order: 2 },
      { id: "step-cool-B", productId: "prodB", name: "冷却", order: 2 },
      { id: "step-pack-B", productId: "prodB", name: "包装", order: 3 },
      { id: "step-cool-C", productId: "prodC", name: "冷却", order: 2 },
    ],
    batches: [
      batch("batch-flow", "plan1", file("flow-file", "工艺流程图.docx", shaA), [
        {
          id: "anchor-cooling",
          at: "T3R2C2",
          raw: "冷却",
          heading: "工序",
          field: "flow.step",
        },
        {
          id: "anchor-pack",
          at: "T3R3C2",
          raw: "包装",
          heading: "工序",
          field: "flow.step",
        },
        {
          id: "anchor-held",
          at: "T9R1C1",
          raw: "冷却",
          heading: "填写提示",
          field: "flow.step",
          hold: "示例或提示",
        },
      ]),
    ],
    stepMatches: [],
    candidates: [],
    facts: [],
  };
  const db = makeDb(state);

  const pure = matchStepCandidates("冷却", [
    { id: "a", name: "冷却", productId: "prodA" },
    { id: "b", name: " 冷却 ", productId: "prodB" },
  ]);
  assert.equal(pure.rule, "IM-02");
  assert.equal(pure.ambiguous, true);
  assert(pure.candidates.every((candidate) => candidate.requiresReview));

  await assert.rejects(
    () => proposeStepMatches(db, other, "plan1", "batch-flow"),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );

  const matches = await proposeStepMatches(db, owner, "plan1", "batch-flow");
  assert.equal(matches.length, 3);
  const cooling = matches.filter((match) => match.anchorId === "anchor-cooling");
  assert.equal(cooling.length, 2);
  assert(cooling.every((match) => match.status === "PENDING" && match.rule === "IM-02"));
  assert.deepEqual(
    new Set(cooling.map((match) => match.processStep.product.id)),
    new Set(["prodA", "prodB"]),
  );
  assert.equal(matches.some((match) => match.processStep.id === "step-cool-C"), false);
  assert.equal(matches.some((match) => match.anchorId === "anchor-held"), false);

  const packing = matches.find((match) => match.anchorId === "anchor-pack")!;
  assert.equal(packing.status, "PENDING");
  assert.equal(packing.rule, null);
  assert(state.stepMatches.every((match) => match.status === "PENDING"));

  // Re-proposing is idempotent and still creates no confirmed link.
  assert.equal((await proposeStepMatches(db, owner, "plan1", "batch-flow")).length, 3);

  const chosen = cooling.find((match) => match.processStep.id === "step-cool-A")!;
  const confirmed = await reviewStepMatch(db, owner, "plan1", chosen.id, {
    status: "CONFIRMED",
    reason: "对照产品甲工艺流程图，确认是甲线的冷却工序",
  });
  assert.equal(confirmed.status, "CONFIRMED");
  assert.equal(confirmed.reviewerId, "owner");
  assert.equal(confirmed.reviewerName, "Owner");
  assert(confirmed.reviewedAt instanceof Date);

  const alternative = cooling.find((match) => match.processStep.id === "step-cool-B")!;
  await assert.rejects(
    () =>
      reviewStepMatch(db, owner, "plan1", alternative.id, {
        status: "CONFIRMED",
        reason: "同名再确认",
      }),
    (error: unknown) => error instanceof ImportError && error.code === "ANCHOR_ALREADY_MATCHED",
  );
  const rejected = await reviewStepMatch(db, owner, "plan1", alternative.id, {
    status: "REJECTED",
    reason: "属于乙产品独立工序，不能与甲线共用",
  });
  assert.equal(rejected.status, "REJECTED");
  assert.equal(
    state.stepMatches.filter(
      (match) => match.anchorId === "anchor-cooling" && match.status === "CONFIRMED",
    ).length,
    1,
  );
  await assert.rejects(
    () =>
      reviewStepMatch(db, owner, "plan1", chosen.id, {
        status: "CONFIRMED",
        reason: "重复提交",
      }),
    (error: unknown) => error instanceof ImportError && error.status === 409,
  );
  await assert.rejects(
    () => listStepMatches(db, other, "plan1"),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  assert.equal((await listStepMatches(db, owner, "plan1")).length, 3);
});

test("A07 两份来源字段相反：保留两处原文，修订带理由、人员、时间并可反向追溯", async () => {
  const state: FakeState = {
    plans: [{ id: "plan1", userId: "owner" }],
    products: [{ id: "prodA", planId: "plan1", name: "产品甲" }],
    steps: [{ id: "step-cool", productId: "prodA", name: "冷却", order: 2 }],
    batches: [
      batch("batch-hazard", "plan1", file("file-hazard", "危害分析表.docx", shaA), [
        {
          id: "anchor-yes",
          at: "T10R3C6",
          raw: "是",
          heading: "显著危害",
          field: "hazard.significant",
        },
      ]),
      batch("batch-control", "plan1", file("file-control", "控制计划.docx", shaB), [
        {
          id: "anchor-no",
          at: "T5R2C4",
          raw: "否",
          heading: "显著危害",
          field: "hazard.significant",
        },
      ]),
    ],
    stepMatches: [],
    candidates: [],
    facts: [],
  };
  const db = makeDb(state);
  const field = "hazard.significant";
  const scope = "product:prodA/step:step-cool";

  const pure = summarizeFieldCandidates([
    { candidateId: "1", value: "是", sourceFileId: "f1" },
    { candidateId: "2", value: "否", sourceFileId: "f2" },
  ]);
  assert.equal(pure.crossSource, true);
  assert.equal(pure.hasConflict, true);

  await assert.rejects(
    () => addFieldCandidate(db, other, "plan1", { anchorId: "anchor-yes", field, scope }),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );

  const first = await addFieldCandidate(db, owner, "plan1", {
    anchorId: "anchor-yes",
    field,
    scope,
  });
  const second = await addFieldCandidate(db, owner, "plan1", {
    anchorId: "anchor-no",
    field,
    scope,
  });
  assert.equal(first.reused, false);
  assert.equal(second.reused, false);
  const replay = await addFieldCandidate(db, owner, "plan1", {
    anchorId: "anchor-yes",
    field,
    scope,
  });
  assert.equal(replay.reused, true);
  assert.equal((await listFieldCandidates(db, owner, "plan1")).length, 2);

  const conflict = (await listFieldConflicts(db, owner, "plan1"))[0];
  assert.equal(conflict.status, "CONFLICT");
  assert.equal(conflict.crossSource, true);
  assert.deepEqual(conflict.distinctValues, ["是", "否"]);
  assert.equal(conflict.candidates.length, 2);
  assert.equal(conflict.latest, null);

  await assert.rejects(
    () =>
      resolveFieldConflict(db, owner, "plan1", {
        field,
        scope,
        candidateIds: [first.candidate.id],
        decision: "REVISE",
        value: "是",
        reason: "只引用了一处来源",
      }),
    (error: unknown) => error instanceof ImportError && error.code === "STALE_FIELD_CONFLICT",
  );
  await assert.rejects(
    () =>
      resolveFieldConflict(db, owner, "plan1", {
        field,
        scope,
        candidateIds: [first.candidate.id, second.candidate.id],
        decision: "SELECT",
        value: "不在原文中",
        reason: "选择值必须来自来源",
      }),
    (error: unknown) => error instanceof ImportError && error.code === "VALUE_NOT_FROM_SOURCE",
  );

  const fact = await resolveFieldConflict(db, owner, "plan1", {
    field,
    scope,
    candidateIds: [first.candidate.id, second.candidate.id],
    decision: "REVISE",
    value: "显著（按复评确认）",
    reason: "两份资料相反，按冷却工序风险评估确认",
    expectedVersion: 0,
  });
  assert.equal(fact.version, 1);
  assert.equal(fact.decision, "REVISE");
  assert.equal(fact.value, "显著（按复评确认）");
  assert.equal(fact.reviewerId, "owner");
  assert.equal(fact.reviewerName, "Owner");
  assert(fact.time instanceof Date);
  assert.equal(fact.sources.length, 2);
  assert.deepEqual(
    fact.sources.map((source: any) => source.candidate.anchor.raw).sort(),
    ["否", "是"].sort(),
  );
  assert.deepEqual(
    fact.sources
      .map((source: any) => source.candidate.anchor.batch.sourceFile.name)
      .sort(),
    ["危害分析表.docx", "控制计划.docx"].sort(),
  );
  assert.equal(state.batches[0].anchors[0].raw, "是");
  assert.equal(state.batches[1].anchors[0].raw, "否");

  const resolved = (await listFieldConflicts(db, owner, "plan1"))[0];
  assert.equal(resolved.status, "RESOLVED");
  assert.equal(resolved.latest!.id, fact.id);

  // Reverse trace: fact -> cited candidates -> original anchors -> source files.
  const traced = await getFactVersion(db, owner, "plan1", fact.id);
  assert.equal(traced.sources.length, 2);
  assert.deepEqual(
    traced.sources
      .map((source: any) => source.candidate.anchor.batch.sourceFile.sha256)
      .sort(),
    [shaA, shaB].sort(),
  );
  await assert.rejects(
    () => getFactVersion(db, other, "plan1", fact.id),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  await assert.rejects(
    () =>
      resolveFieldConflict(db, owner, "plan1", {
        field,
        scope,
        candidateIds: [first.candidate.id, second.candidate.id],
        decision: "REVISE",
        value: "再次修订",
        reason: "并发旧版本",
        expectedVersion: 0,
      }),
    (error: unknown) => error instanceof ImportError && error.code === "STALE_REVISION",
  );

  // A new source re-opens the resolved group instead of being silently ignored.
  state.batches.push(
    batch("batch-third", "plan1", file("file-third", "第三次修订.docx", shaC), [
      {
        id: "anchor-third",
        at: "T1R2C1",
        raw: "否",
        heading: "显著危害",
        field,
      },
    ]),
  );
  await addFieldCandidate(db, owner, "plan1", {
    anchorId: "anchor-third",
    field,
    scope,
  });
  const reopened = (await listFieldConflicts(db, owner, "plan1"))[0];
  assert.equal(reopened.status, "CONFLICT");
  assert.equal(reopened.candidates.length, 3);
  assert.equal(reopened.latest!.id, fact.id);
});
