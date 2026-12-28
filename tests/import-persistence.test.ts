import test from "node:test";
import assert from "node:assert/strict";
import {
  addAnchor,
  addReview,
  adoptionBlock,
  getImportBatch,
  getSourceFile,
  importFingerprint,
  importStatus,
  ImportError,
  listImportBatches,
  listSourceFiles,
  manualAnchorHold,
  parseImportInput,
  submitImport,
  type ImportActor,
  type ImportDb,
} from "../src/modules/imports/importPersistence";

const owner: ImportActor = { id: "owner", email: "owner@example.com", name: "Owner" };
const other: ImportActor = { id: "other", email: "other@example.com" };
const shaA = "a".repeat(64);
const shaB = "b".repeat(64);

/**
 * Small in-memory stand-in for the Prisma delegates used by the import
 * service. Keeping the model rows plain lets the tests assert both what the
 * service returns and what it did (or refused) to write.
 */
function makeDb(state: { plans: { id: string; userId: string }[]; files: any[]; batches: any[] }) {
  let sequence = 0;
  const id = (prefix: string) => `${prefix}${++sequence}`;
  const fileOf = (batch: any) => state.files.find((f) => f.id === batch.sourceFileId);
  const detail = (batch: any) => ({
    ...batch,
    sourceFile: fileOf(batch),
    reviews: batch.reviews.map((r: any) => ({
      ...r,
      reviewer: { id: r.reviewerId, name: r.reviewerName },
    })),
  });
  const summary = (batch: any) => ({
    id: batch.id,
    planId: batch.planId,
    status: batch.status,
    parser: batch.parser,
    issues: batch.issues,
    createdAt: batch.createdAt,
    sourceFile: fileOf(batch),
    _count: { anchors: batch.anchors.length, reviews: batch.reviews.length },
  });

  const db = {
    plan: {
      findFirst: async ({ where }: any) =>
        state.plans.some((p) => p.id === where.id && p.userId === where.userId)
          ? { id: where.id }
          : null,
      findUnique: async ({ where }: any) =>
        state.plans.find((p) => p.id === where.id) ?? null,
    },
    membership: { findMany: async () => [] },
    sourceFile: {
      findFirst: async ({ where }: any) => {
        const files = state.files
          .filter((f) => Object.entries(where).every(([key, value]) => f[key] === value))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const file = files[0];
        if (!file) return null;
        return where.id
          ? {
              ...file,
              batches: state.batches
                .filter((b) => b.sourceFileId === file.id)
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                .map(summary),
            }
          : { ...file };
      },
      upsert: async ({ where, create }: any) => {
        const key = where.planId_sha256;
        let file = state.files.find((f) => f.planId === key.planId && f.sha256 === key.sha256);
        if (!file) {
          file = { id: id("f"), createdAt: new Date(), ...create };
          state.files.push(file);
        }
        return { ...file };
      },
      findMany: async ({ where }: any) =>
        state.files
          .filter((f) => f.planId === where.planId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((f) => ({
            ...f,
            _count: { batches: state.batches.filter((b) => b.sourceFileId === f.id).length },
          })),
    },
    importBatch: {
      findUnique: async ({ where }: any) => {
        const key = where.sourceFileId_fingerprint;
        const batch = state.batches.find(
          (b) => b.sourceFileId === key.sourceFileId && b.fingerprint === key.fingerprint,
        );
        return batch ? detail(batch) : null;
      },
      findFirst: async ({ where }: any) => {
        const batch = state.batches.find((b) => b.id === where.id && b.planId === where.planId);
        return batch ? detail(batch) : null;
      },
      findMany: async ({ where }: any) =>
        state.batches
          .filter((b) => b.planId === where.planId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map(summary),
      create: async ({ data }: any) => {
        const batch = {
          id: id("b"),
          planId: data.planId,
          sourceFileId: data.sourceFileId,
          createdById: data.createdById,
          status: data.status,
          parser: data.parser,
          issues: data.issues,
          fingerprint: data.fingerprint,
          createdAt: new Date(),
          anchors: [] as any[],
          reviews: [] as any[],
        };
        for (const anchor of data.anchors?.create ?? []) {
          batch.anchors.push({
            id: id("a"),
            batchId: batch.id,
            ...anchor,
            transcriptionBy: null,
            transcriptionAt: null,
            createdAt: new Date(),
          });
        }
        state.batches.push(batch);
        return detail(batch);
      },
    },
    sourceAnchor: {
      findUnique: async ({ where }: any) => {
        const batch = state.batches.find((b) => b.id === where.batchId_at.batchId);
        return batch?.anchors.find((a: any) => a.at === where.batchId_at.at) ?? null;
      },
      findFirst: async ({ where }: any) => {
        const batch = state.batches.find((b) => b.id === where.batchId);
        if (!batch) return null;
        if (where.at) return batch.anchors.find((a: any) => a.at === where.at) ?? null;
        const anchor = batch.anchors.slice().sort((a: any, b: any) => b.position - a.position)[0];
        return anchor ? { position: anchor.position } : null;
      },
      create: async ({ data }: any) => {
        const batch = state.batches.find((b) => b.id === data.batchId);
        const anchor = { id: id("a"), ...data, createdAt: new Date() };
        batch.anchors.push(anchor);
        return anchor;
      },
    },
    reviewRecord: {
      create: async ({ data }: any) => {
        const batch = state.batches.find((b) => b.id === data.batchId);
        const review = { id: id("r"), ...data };
        batch.reviews.push(review);
        return { ...review, reviewer: { id: data.reviewerId, name: data.reviewerName } };
      },
    },
  };
  return db as unknown as ImportDb;
}

const importInput = (overrides: Record<string, any> = {}) => ({
  file: { name: "plan.docx", sha256: shaA, parser: "m1-word-2", ...overrides.file },
  issues: overrides.issues ?? [],
  anchors: overrides.anchors ?? [
    { at: "T1R1C1", raw: "24个月", heading: "保质期", field: "product.life" },
  ],
});

test("服务端规范化导入输入：依赖性质清空候选字段、重复位置和非法字段被拒绝", () => {
  const duplicate = {
    file: { name: " plan.docx ", sha256: shaA.toUpperCase(), parser: "m1-word-2", template: true },
    anchors: [
      { at: " T1R1C1 ", raw: "原文", field: "product.name" },
      { at: "T1R1C1", raw: "重复" },
    ],
  };
  assert.throws(
    () => parseImportInput(duplicate),
    (error: unknown) =>
      error instanceof ImportError && error.code === "DUPLICATE_ANCHOR_LOCATION",
  );

  const parsed = parseImportInput({ ...duplicate, anchors: [duplicate.anchors[0]] });
  assert.equal(parsed.file.name, "plan.docx");
  assert.equal(parsed.file.sha256, shaA);
  assert.deepEqual(parsed.anchors, [
    { at: "T1R1C1", raw: "原文", heading: "", field: null, hold: "模板仅供参考" },
  ]);
  assert.throws(
    () => parseImportInput(importInput({ anchors: [{ at: "A", raw: "x", field: "not.a.field" }] })),
    (error: unknown) => error instanceof ImportError && error.status === 422,
  );
  assert.throws(
    () => parseImportInput(importInput({ file: { sha256: "not-a-sha" } })),
    (error: unknown) => error instanceof ImportError && error.code === "INVALID_IMPORT_INPUT",
  );
});

test("批次指纹与状态：同输出复用，锚点顺序或原文变化生成新批次", () => {
  const base = parseImportInput(
    importInput({
      issues: ["T2 结构异常"],
      anchors: [
        { at: "A", raw: "1" },
        { at: "B", raw: "2" },
      ],
    }),
  );
  assert.equal(importFingerprint(base), importFingerprint(structuredClone(base)));
  assert.equal(importStatus(base), "PARTIAL");
  assert.equal(importStatus({ anchors: [], issues: ["无法解析"] }), "FAILED");
  assert.equal(importStatus({ anchors: base.anchors, issues: [] }), "PARSED");

  const reordered = { ...base, anchors: [...base.anchors].reverse() };
  assert.notEqual(importFingerprint(base), importFingerprint(reordered));
  const changed = {
    ...base,
    anchors: base.anchors.map((anchor, index) => (index ? { ...anchor, raw: "3" } : anchor)),
  };
  assert.notEqual(importFingerprint(base), importFingerprint(changed));
});

test("导入写入按用户和计划隔离，同摘要复用文件版本，同名异内容关联前版", async () => {
  const state = {
    plans: [
      { id: "p1", userId: "owner" },
      { id: "p2", userId: "owner" },
    ],
    files: [] as any[],
    batches: [] as any[],
  };
  const db = makeDb(state);

  await assert.rejects(
    () => submitImport(db, other, "p1", importInput()),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  assert.equal(state.files.length, 0);
  assert.equal(state.batches.length, 0);

  const withHeldAnchor = importInput({
    anchors: [
      { at: "T1R1C1", raw: "24个月", heading: "保质期", field: "product.life" },
      { at: "T1R1C2", raw: "示例值", hold: "示例或提示", field: "product.life" },
    ],
  });
  const first = await submitImport(db, owner, "p1", withHeldAnchor);
  assert.equal(first.reused, false);
  assert.equal(first.batch.anchors[1].field, null);
  assert.equal(first.batch.anchors[1].hold, "示例或提示");
  assert.equal(first.batch.sourceFile!.uploadedById, "owner");

  const again = await submitImport(db, owner, "p1", withHeldAnchor);
  assert.equal(again.reused, true);
  assert.equal(state.files.length, 1);
  assert.equal(state.batches.length, 1);

  const changed = await submitImport(
    db,
    owner,
    "p1",
    importInput({ file: { sha256: shaB } }),
  );
  assert.equal(changed.reused, false);
  assert.equal(state.files.length, 2);
  assert.equal(changed.batch.sourceFile!.previousId, state.files[0].id);

  // A batch inside an owned plan is still invisible when addressed through
  // another plan, even when the same user owns both plans.
  await assert.rejects(
    () => getImportBatch(db, owner, "p2", first.batch.id),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  assert.equal((await getImportBatch(db, owner, "p1", first.batch.id)).id, first.batch.id);
  assert.equal((await listImportBatches(db, owner, "p1")).length, 2);

  for (const call of [
    () => listImportBatches(db, other, "p1"),
    () => getImportBatch(db, other, "p1", first.batch.id),
    () => listSourceFiles(db, other, "p1"),
    () => getSourceFile(db, other, "p1", first.batch.sourceFile!.id),
  ]) {
    await assert.rejects(
      call,
      (error: unknown) => error instanceof ImportError && error.status === 404,
    );
  }
});

test("人工补录与核对记录由会话身份写入，隔离内容不能采纳", async () => {
  const state = { plans: [{ id: "p1", userId: "owner" }], files: [] as any[], batches: [] as any[] };
  const db = makeDb(state);
  const { batch } = await submitImport(
    db,
    owner,
    "p1",
    importInput({
      file: { name: "normal.docx", sha256: shaA },
      anchors: [{ at: "A1", raw: "正常原文" }],
    }),
  );

  await assert.rejects(
    () => addAnchor(db, other, "p1", batch.id, { at: "P1", raw: "现场转录" }),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );
  await assert.rejects(
    () => addAnchor(db, owner, "p1", batch.id, { at: "P1", raw: "现场转录", by: "伪造" }),
    (error: unknown) => error instanceof ImportError && error.code === "INVALID_IMPORT_INPUT",
  );

  const anchor = await addAnchor(db, owner, "p1", batch.id, {
    at: "P1",
    raw: " 现场转录 ",
  });
  assert.equal(anchor.raw, " 现场转录 ");
  assert.equal(anchor.heading, "人工转录");
  assert.equal(anchor.field, null);
  assert.equal(anchor.hold, null);
  assert.equal(anchor.transcriptionBy, "Owner");
  assert(anchor.transcriptionAt instanceof Date);
  await assert.rejects(
    () => addAnchor(db, owner, "p1", batch.id, { at: "P1", raw: "另一个位置" }),
    (error: unknown) => error instanceof ImportError && error.status === 409,
  );

  await assert.rejects(
    () =>
      addReview(db, owner, "p1", batch.id, {
        at: "A1",
        field: "product.name",
        reason: "回看原件",
        status: "核对一致",
        reviewer: "伪造",
      }),
    (error: unknown) => error instanceof ImportError && error.code === "INVALID_IMPORT_INPUT",
  );
  await assert.rejects(
    () => addReview(db, other, "p1", batch.id, {
      at: "A1",
      field: "product.name",
      reason: "回看原件",
      status: "核对一致",
    }),
    (error: unknown) => error instanceof ImportError && error.status === 404,
  );

  const review = await addReview(db, owner, "p1", batch.id, {
    at: "P1",
    field: "product.name",
    reason: " 回看原件确认 ",
    status: "核对一致",
  });
  assert.equal(review.reviewerId, "owner");
  assert.equal(review.reviewerName, "Owner");
  assert.equal(review.raw, " 现场转录 ");
  assert.equal(review.sha256, shaA);
  assert.equal(review.parser, "m1-word-2");
  assert(review.time instanceof Date);

  const template = await submitImport(
    db,
    owner,
    "p1",
    importInput({
      file: { name: "template.dotx", sha256: shaB, template: true },
      anchors: [{ at: "T1R1C1", raw: "请填写", field: "product.name" }],
    }),
  );
  const held = await addAnchor(db, owner, "p1", template.batch.id, {
    at: "P1",
    raw: "人工转录",
  });
  assert.equal(held.hold, "模板仅供参考");
  await assert.rejects(
    () =>
      addReview(db, owner, "p1", template.batch.id, {
        at: held.at,
        field: "product.name",
        reason: "尝试采纳",
        status: "核对一致",
      }),
    (error: unknown) => error instanceof ImportError && error.status === 422,
  );
  // Rejection or deferral is still allowed on isolated content.
  const deferred = await addReview(db, owner, "p1", template.batch.id, {
    at: held.at,
    field: "product.name",
    reason: "等待原件",
    status: "待补证",
  });
  assert.equal(deferred.status, "待补证");
});

test("模板、示例与疑似遮蔽内容只能排除或待补证", () => {
  assert.equal(
    adoptionBlock({ template: false, example: false }, { raw: "正常原文", hold: "示例或提示" }),
    "示例或提示",
  );
  assert.equal(
    adoptionBlock({ template: true, example: false }, { raw: "正常原文" }),
    "模板仅供参考",
  );
  assert.equal(
    adoptionBlock({ template: false, example: true }, { raw: "正常原文" }),
    "示例或提示",
  );
  assert.equal(
    adoptionBlock({ template: false, example: false }, { raw: "****" }),
    "疑似遮蔽或占位",
  );
  assert.equal(adoptionBlock({ template: false, example: false }, { raw: "正常原文" }), null);
  assert.equal(manualAnchorHold({ template: true, example: false }, "原文"), "模板仅供参考");
  assert.equal(manualAnchorHold({ template: false, example: true }, "原文"), "示例或提示");
  assert.equal(manualAnchorHold({ template: false, example: false }, "  "), "空白");
});
