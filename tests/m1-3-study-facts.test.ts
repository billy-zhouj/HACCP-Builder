import test from "node:test";
import assert from "node:assert/strict";
import { createStudyFact, freezeStudyRevision, reviewStudyFact } from "../src/lib/studyFacts";
import { StudySetupError } from "../src/lib/studySetup";

import { snapshotDigest, snapshotIntegrity } from "../src/lib/studyFacts";

test("M1-3 JSONB object order does not affect digest; array order and evidence do", () => {
  const payload = { schemaVersion: 2, evidence: [{ z: new Date(0), a: "原文" }, null] };
  const sha256 = snapshotDigest(payload);
  assert.equal(snapshotDigest({evidence: [{a: "原文", z: new Date(0).toISOString()}, null], schemaVersion: 2}), sha256);
  assert.equal(snapshotIntegrity({payload, sha256}), "VERIFIED");
  assert.equal(snapshotIntegrity({payload: {...payload, schemaVersion: 1}, sha256}), "LEGACY_UNVERIFIED");
  assert.notEqual(snapshotDigest({...payload, evidence: [...payload.evidence].reverse()}), sha256);
  assert.equal(snapshotIntegrity({payload: {...payload, evidence: []}, sha256}), "MISMATCH");
});

function makeDb(status = "DRAFT", initialFactStatus = "PENDING") {
  const state: any = {
    revision: { id: "rev1", studyId: "study1", revision: 1, status, study: { organizationId: "org1", siteId: "site1", status: "DRAFT" } },
    facts: [{ id: "fact1", studyRevisionId: "rev1", field: "冷藏温度", scope: "产品A", value: "≤5℃", status: initialFactStatus, createdById: "author", createdAt: new Date(0), sources: [], reviews: [] }],
    reviews: [], sources: [], snapshots: [],
    memberships: [{ organizationId: "org1", userId: "reviewer", siteId: "site1", role: "REVIEWER", activeFrom: new Date(Date.now() - 60_000), activeTo: null }],
    anchors: [{ id: "anchor1" }],
  };
  let sequence = 0;
  const db: any = {
    state,
    studyRevision: {
      findFirst: async ({ where }: any) => where.id === state.revision.id && where.studyId === state.revision.studyId ? state.revision : null,
      findUnique: async () => ({ ...state.revision, scopes: [], files: [], graphEvents: [] }),
      update: async ({ data }: any) => Object.assign(state.revision, data),
    },
    haccpStudy: {},
    membership: { findMany: async ({where}:any) => state.memberships.map((m:any)=>({...m,userId:where.userId,role:where.userId==="approver"?"APPROVER":where.userId==="author"?"AUTHOR":m.role})) },
    sourceAnchor: { findMany: async ({ where }: any) => state.anchors.filter((a: any) => where.id.in.includes(a.id)) },
    semanticEvent: { findMany: async () => [] },
    studyFact: {
      create: async ({ data }: any) => { const row = { id: `fact${++sequence}`, ...data }; state.facts.push(row); state.sources.push(...data.sources.create.map((s: any) => ({ factId: row.id, ...s }))); return row; },
      findFirst: async ({ where }: any) => state.facts.find((f: any) => f.id === where.id && f.studyRevisionId === where.studyRevisionId) ?? null,
      update: async ({ where, data }: any) => { const row = state.facts.find((f: any) => f.id === where.id); Object.assign(row, { status: data.status, value: data.value }); const review = { id: `review${++sequence}`, ...data.reviews.create }; state.reviews.push(review); return { ...row, reviews: [review], sources: [] }; },
      count: async ({ where }: any) => state.facts.filter((f: any) => f.studyRevisionId === where.studyRevisionId && f.status !== "CONFIRMED" && f.status !== "REJECTED").length,
      findMany: async ({ where }: any) => state.facts.filter((f: any) => f.studyRevisionId === where.studyRevisionId).map((f: any) => ({ ...f, sources: [{ anchorId: "anchor1", anchor: { at: "p1", raw: "≤5℃", heading: "冷藏", batchId: "batch1", locatorKind: "PDF", locator: "page 1", batch: { parsedDocument: { sha256: "a".repeat(64) }, sourceFileVersionId: "version1" } } }], reviews: state.reviews })),
    },
    studyFactReview: {}, studyFactSource: {},
    reviewSnapshot: { create: async ({ data }: any) => { const snapshot = { id: `snapshot${++sequence}`, ...data }; state.snapshots.push(snapshot); return snapshot; } },
    $queryRaw: async () => [state.revision],
    $transaction: async (work: any) => work(db),
  };
  return db;
}

test("M1-3 creates a pending fact only with evidence from its revision", async () => {
  const db = makeDb();
  const fact = await createStudyFact(db, "author", "study1", "rev1", { field: "冷藏温度", scope: "产品A", value: "≤5℃", sourceAnchorIds: ["anchor1"] });
  assert.equal(fact.status, "PENDING");
  assert.equal(db.state.sources.length, 1);
  await assert.rejects(() => createStudyFact(db, "author", "study1", "rev1", { field: "p", scope: "s", value: "v", sourceAnchorIds: ["foreign"] }), (error: unknown) => error instanceof StudySetupError && error.code === "FACT_SOURCE_SCOPE_MISMATCH");
});

test("M1-3 records a human decision and keeps unresolved conflict from freezing", async () => {
  const db = makeDb();
  const result = await reviewStudyFact(db, "reviewer", "study1", "rev1", "fact1", { decision: "CONFLICT", value: "≤8℃", reason: "与现行监控记录不一致" });
  assert.equal(result.status, "CONFLICT");
  assert.equal(db.state.reviews[0].reviewerId, "reviewer");
  await assert.rejects(() => freezeStudyRevision(db, "approver", "study1", "rev1"), (error: unknown) => error instanceof StudySetupError && error.code === "FACTS_UNRESOLVED");
});

test("M1-3 freezes only resolved facts and refuses later writes", async () => {
  const db = makeDb("DRAFT", "CONFIRMED");
  db.state.facts = [];
  const snapshot = await freezeStudyRevision(db, "approver", "study1", "rev1");
  assert.equal(snapshot.studyRevisionId, "rev1");
  assert.match(snapshot.sha256, /^[a-f0-9]{64}$/);
  assert.equal(db.state.revision.status, "FROZEN");
  await assert.rejects(() => freezeStudyRevision(db, "approver", "study1", "rev1"), (error: unknown) => error instanceof StudySetupError && error.code === "STUDY_REVISION_FROZEN");
  await assert.rejects(() => createStudyFact(db, "author", "study1", "rev1", { field: "p", scope: "s", value: "v", sourceAnchorIds: ["anchor1"] }), (error: unknown) => error instanceof StudySetupError && error.code === "STUDY_REVISION_FROZEN");
});
