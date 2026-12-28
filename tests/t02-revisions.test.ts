import test from "node:test";
import assert from "node:assert/strict";
import { createPlanRevisionSnapshot } from "../src/modules/plans/planRevisions";

test("T02 计划修订以追加快照保存当前流程，不改写旧修订和原计划记录", async () => {
  let sequence = 0;
  const products = [
    {
      id: "prod-1",
      order: 1,
      processSteps: [
        { id: "step-1", name: "原料接收", order: 1, description: null },
        { id: "step-2", name: "冷却", order: 2, description: "冷却至规定温度" },
      ],
    },
    {
      id: "prod-2",
      order: 2,
      processSteps: [{ id: "step-3", name: "包装", order: 1, description: null }],
    },
  ];
  const before = structuredClone(products);
  const revisions: any[] = [];

  const tx = {
    planRevision: {
      findFirst: async ({ where }: any) => {
        const list = revisions
          .filter((revision) => revision.planId === where.planId)
          .sort((a, b) => b.revision - a.revision);
        return list[0] ?? null;
      },
      create: async ({ data }: any) => {
        const revision = {
          id: `rev-${++sequence}`,
          status: "DRAFT",
          approvedAt: null,
          createdAt: new Date(),
          stepRevisions: [] as any[],
          flowEdges: [] as any[],
          ...data,
        };
        revisions.push(revision);
        return revision;
      },
      findUniqueOrThrow: async ({ where }: any) => {
        const revision = revisions.find((item) => item.id === where.id);
        if (!revision) throw new Error("missing revision");
        return revision;
      },
    },
    product: { findMany: async () => products },
    stepRevision: {
      create: async ({ data }: any) => {
        const revision = revisions.find((item) => item.id === data.planRevisionId);
        const id = `stepRevision-${++sequence}`;
        revision.stepRevisions.push({ id, ...data });
        return { id };
      },
    },
    flowEdge: {
      create: async ({ data }: any) => {
        const revision = revisions.find((item) => item.id === data.planRevisionId);
        revision.flowEdges.push({ id: `edge-${++sequence}`, ...data });
        return data;
      },
    },
  };
  const db = { $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) };

  const first = (await createPlanRevisionSnapshot(db as any, "plan-1", "user-1", "初始快照")) as any;
  assert.equal(first.revision, 1);
  assert.equal(first.parentId, null);
  assert.equal(first.stepRevisions.length, 3);
  assert.equal(first.flowEdges.length, 1);
  assert.equal(first.flowEdges[0].type, "SEQUENCE");
  assert.equal(first.stepRevisions.find((step: any) => step.processStepId === "step-2").name, "冷却");

  const second = (await createPlanRevisionSnapshot(db as any, "plan-1", "user-1", "流程变更")) as any;
  assert.equal(second.revision, 2);
  assert.equal(second.parentId, first.id);
  assert.equal(second.stepRevisions.length, 3);
  assert.equal(revisions.length, 2);
  assert.equal(revisions[0].stepRevisions.length, 3);
  assert.equal(revisions[0].flowEdges.length, 1);
  assert.deepEqual(products, before);
});
