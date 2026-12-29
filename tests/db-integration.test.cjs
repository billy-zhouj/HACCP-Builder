// Real PostgreSQL integration tests (CI Postgres 16 service / local temp database).
// Run via: npm run test:db  (uses tsx --test so TS service modules can be imported).
//
// Safety guard: refuses to run against a non-local database unless CI=true or
// ALLOW_REMOTE_DB_TEST=1, and refuses to run against a non-test local database
// unless its name starts with haccp_test_ or haccp_ci_ (or ALLOW_DEV_DB_TEST=1).
const test = require('node:test');
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  throw new Error('test:db requires DATABASE_URL pointing to a PostgreSQL database');
}
const parsedUrl = new URL(dbUrl);
const isLocal = parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1';
const dbName = parsedUrl.pathname.replace(/^\//, '');
const isTestDbName = dbName.startsWith('haccp_test_') || dbName.startsWith('haccp_ci_');
if (process.env.CI !== 'true' && process.env.ALLOW_REMOTE_DB_TEST !== '1' && !isLocal) {
  throw new Error(`Refusing test:db on non-local host ${parsedUrl.hostname}`);
}
if (process.env.CI !== 'true' && process.env.ALLOW_DEV_DB_TEST !== '1' && isLocal && !isTestDbName) {
  throw new Error(`Refusing test:db on non-test local database "${dbName}" (use haccp_test_* or haccp_ci_*)`);
}

const prisma = new PrismaClient();

async function assertZeroOrphans(planId, tag) {
  const [
    products,
    ingredients,
    steps,
    hazards,
    vendors,
    sops,
    exports_,
    recallContacts,
    mockRecalls,
    team,
    sourceFiles,
    batches,
    anchors,
    reviews,
    stepMatches,
    candidates,
    facts,
    revisions,
    reanalyses,
    evidence,
    assessments,
    fieldFacts,
    fieldFactDecisions,
    analysisSuggestions,
    enterpriseDecisions,
  ] = await Promise.all([
    prisma.product.count({ where: { planId } }),
    prisma.ingredient.count({ where: { product: { planId } } }),
    prisma.processStep.count({ where: { product: { planId } } }),
    prisma.hazard.count({ where: { processStep: { product: { planId } } } }),
    prisma.vendor.count({ where: { planId } }),
    prisma.sop.count({ where: { planId } }),
    prisma.planExport.count({ where: { planId } }),
    prisma.recallContact.count({ where: { planId } }),
    prisma.mockRecallRecord.count({ where: { planId } }),
    prisma.haccpTeamMember.count({ where: { planId } }),
    prisma.sourceFile.count({ where: { planId } }),
    prisma.importBatch.count({ where: { planId } }),
    prisma.sourceAnchor.count({ where: { batch: { planId } } }),
    prisma.reviewRecord.count({ where: { batch: { planId } } }),
    prisma.stepMatch.count({ where: { planId } }),
    prisma.fieldCandidate.count({ where: { planId } }),
    prisma.factVersion.count({ where: { planId } }),
    prisma.planRevision.count({ where: { planId } }),
    prisma.planReanalysis.count({ where: { planId } }),
    prisma.planEvidence.count({ where: { planId } }),
    prisma.planAssessment.count({ where: { planId } }),
    prisma.fieldFact.count({ where: { revision: { planId } } }),
    prisma.fieldFactDecision.count({ where: { fact: { revision: { planId } } } }),
    prisma.analysisSuggestion.count({ where: { planId } }),
    prisma.enterpriseDecision.count({ where: { suggestion: { planId } } }),
  ]);
  const counts = {
    products, ingredients, steps, hazards, vendors, sops, exports_, recallContacts,
    mockRecalls, team, sourceFiles, batches, anchors, reviews, stepMatches,
    candidates, facts, revisions, reanalyses, evidence, assessments,
    fieldFacts, fieldFactDecisions, analysisSuggestions, enterpriseDecisions,
  };
  for (const [k, v] of Object.entries(counts)) {
    assert.equal(v, 0, `[${tag}] expected 0 orphan ${k}, found ${v}`);
  }
}

async function seedPlanTree(prismaClient, { user, org, site, name, retentionExpiresAt }) {
  const plan = await prismaClient.plan.create({
    data: {
      userId: user.id,
      organizationId: org.id,
      siteId: site.id,
      name,
      taskMode: 'CREATE',
      retentionExpiresAt,
      facilityProfile: JSON.stringify({ facilityName: `${name}-厂`, haccpPlanDoc: { docNo: `${name}-01` } }),
    },
  });
  const vendor = await prismaClient.vendor.create({ data: { planId: plan.id, name: `${name}-供应商` } });
  const product = await prismaClient.product.create({ data: { planId: plan.id, name: '抹茶粉', order: 1 } });
  await prismaClient.ingredient.create({ data: { productId: product.id, supplierVendorId: vendor.id, name: '茶鲜叶', order: 1 } });
  const step = await prismaClient.processStep.create({ data: { productId: product.id, name: '蒸汽灭菌', order: 1 } });
  await prismaClient.hazard.create({
    data: { processStepId: step.id, type: 'BIOLOGICAL', description: '致病菌', managementMode: 'CCP', ccpStatus: 'CCP' },
  });
  await prismaClient.sop.create({ data: { planId: plan.id, templateKey: 'ssop_01_water', title: '水安全', content: '# 水' } });
  await prismaClient.recallContact.create({ data: { planId: plan.id, role: '召回协调员', name: '张三' } });
  await prismaClient.mockRecallRecord.create({
    data: { planId: plan.id, performedAt: new Date('2026-01-01T00:00:00Z'), performedBy: '张三', percentTraced: '100%', resultsSummary: 'ok' },
  });
  await prismaClient.haccpTeamMember.create({ data: { planId: plan.id, name: '李组长', role: '组长' } });
  await prismaClient.planExport.create({ data: { planId: plan.id, format: 'docx' } });
  await prismaClient.planReanalysis.create({ data: { planId: plan.id, input: {}, report: {} } });
  await prismaClient.planRevision.create({
    data: { planId: plan.id, revision: 1, createdById: user.id, status: 'DRAFT' },
  });

  const doc = await prismaClient.sourceDocument.create({
    data: { organizationId: org.id, sha256: `${name}-doc-sha`, createdById: user.id },
  });
  const sfv = await prismaClient.sourceFileVersion.create({
    data: { documentId: doc.id, name: `${name}.xlsx`, createdById: user.id },
  });
  const sf = await prismaClient.sourceFile.create({
    data: { planId: plan.id, name: `${name}.xlsx`, sha256: `${name}-file-sha`, parser: 'fixture', uploadedById: user.id },
  });
  const batch = await prismaClient.importBatch.create({
    data: {
      planId: plan.id,
      sourceFileId: sf.id,
      sourceFileVersionId: sfv.id,
      parsedDocumentId: doc.id,
      createdById: user.id,
      parser: 'fixture',
      fingerprint: `${name}-fp`,
    },
  });
  const anchor = await prismaClient.sourceAnchor.create({
    data: { batchId: batch.id, at: 'T1R1C1', raw: '抹茶粉', position: 0 },
  });
  await prismaClient.reviewRecord.create({
    data: {
      batchId: batch.id, anchorId: anchor.id, at: anchor.at, field: 'productName',
      reason: 'ok', status: '核对一致', reviewerId: user.id, reviewerName: user.email,
      raw: '抹茶粉', sha256: doc.sha256, parser: 'fixture',
    },
  });
  await prismaClient.stepMatch.create({ data: { planId: plan.id, anchorId: anchor.id, processStepId: step.id } });
  await prismaClient.fieldCandidate.create({ data: { planId: plan.id, anchorId: anchor.id, field: 'productName', scope: '抹茶粉', createdById: user.id } });
  await prismaClient.factVersion.create({
    data: { planId: plan.id, field: 'productName', scope: '抹茶粉', decision: 'SELECT', value: '抹茶粉', reason: 'ok', version: 1, reviewerId: user.id, reviewerName: user.email },
  });
  const pe = await prismaClient.planEvidence.create({
    data: { planId: plan.id, series: '灭菌工艺说明.docx', revision: 1, payload: {}, actor: user.id },
  });
  await prismaClient.evidenceReview.create({ data: { sourceId: pe.id, position: 0, decision: 'confirm', actor: user.id } });
  await prismaClient.planAssessment.create({
    data: { planId: plan.id, identity: 'SYSTEM_ASSESSMENT', engine: 'test', inputDigest: 'abc', subject: '核对', conclusion: 'ok', report: {}, actor: user.id },
  });
  return { plan, doc };
}

test('Postgres CHECK 与唯一约束在真实库生效', async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const user = await prisma.user.create({ data: { email: `chk-${suffix}@example.test`, passwordHash: 'x' } });
  try {
    await assert.rejects(
      prisma.plan.create({ data: { userId: user.id, name: 'bad-taskMode', taskMode: 'BOGUS' } }),
    );
    await assert.rejects(
      prisma.plan.create({ data: { userId: user.id, name: 'bad-base', taskMode: 'CREATE', baselineId: 'other', baselineAt: new Date() } }),
    );
    const badPlan = await prisma.plan.create({ data: { userId: user.id, name: 'tmp-assess' } });
    await assert.rejects(
      prisma.planAssessment.create({
        data: { planId: badPlan.id, identity: 'ENTERPRISE_FACT', engine: 't', inputDigest: 'x', subject: 's', conclusion: 'c', report: {}, actor: user.id },
      }),
      'PlanAssessment_identity_check must reject non SYSTEM_ASSESSMENT identity',
    );
    const p = await prisma.plan.create({ data: { userId: user.id, name: 'ok', taskMode: 'CREATE' } });
    await prisma.planRevision.create({ data: { planId: p.id, revision: 1, createdById: user.id } });
    await assert.rejects(
      prisma.planRevision.create({ data: { planId: p.id, revision: 1, createdById: user.id } }),
    );
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
    assert.equal(await prisma.plan.count({ where: { userId: user.id } }), 0);
  }
});

test('过期计划经 purgeExpiredPlans 清理后所有子表零孤儿，保留期内的计划不受影响', async () => {
  const { purgeExpiredPlans } = require('../src/modules/plans/retention');
  const { db: serviceDb } = require('../src/infra/db');
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const user = await prisma.user.create({ data: { email: `purge-${suffix}@example.test`, passwordHash: 'x' } });
  const org = await prisma.organization.create({ data: { name: `purge-org-${suffix}` } });
  const site = await prisma.site.create({ data: { organizationId: org.id, name: '默认车间' } });
  await prisma.membership.create({ data: { organizationId: org.id, siteId: site.id, userId: user.id, role: 'AUTHOR' } });

  try {
    const past = new Date(Date.now() - 86_400_000);
    const future = new Date(Date.now() + 30 * 86_400_000);
    const expired = await seedPlanTree(prisma, { user, org, site, name: `exp-${suffix}`, retentionExpiresAt: past });
    const active = await seedPlanTree(prisma, { user, org, site, name: `act-${suffix}`, retentionExpiresAt: future });

    const res = await purgeExpiredPlans();
    assert.ok(res.purgedPlans.some((p) => p.id === expired.plan.id), '过期计划应被本轮 purge 命中');
    assert.ok(!res.purgedPlans.some((p) => p.id === active.plan.id), '未过期计划不得被 purge');

    assert.equal(await prisma.plan.findUnique({ where: { id: expired.plan.id } }), null);
    await assertZeroOrphans(expired.plan.id, 'expired-plan');

    // SourceDocument with zero remaining ImportBatch references is reclaimed in the same transaction (V2 lifecycle closure).
    assert.equal(await prisma.sourceDocument.findUnique({ where: { id: expired.doc.id } }), null, '无其他 ImportBatch 引用的孤儿原件应被同事务回收');

    // Non-expired plan still intact with its full child tree
    assert.ok(await prisma.plan.findUnique({ where: { id: active.plan.id } }));
    assert.equal(await prisma.processStep.count({ where: { product: { planId: active.plan.id } } }), 1);
    assert.equal(await prisma.sourceAnchor.count({ where: { batch: { planId: active.plan.id } } }), 1);

    // Direct plan delete (e.g. owner deletion path) also leaves zero orphans.
    await prisma.plan.delete({ where: { id: active.plan.id } });
    await assertZeroOrphans(active.plan.id, 'direct-delete');
    assert.equal(await prisma.user.findUnique({ where: { id: user.id } }).then(Boolean), true, '删计划不得误删用户');
  } finally {
    await serviceDb.$disconnect();
    await prisma.sourceDocument.deleteMany({ where: { organizationId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } });
    await prisma.user.delete({ where: { id: user.id } });
    const [u, o, s, m] = await Promise.all([
      prisma.user.count({ where: { id: user.id } }),
      prisma.organization.count({ where: { id: org.id } }),
      prisma.site.count({ where: { id: site.id } }),
      prisma.membership.count({ where: { organizationId: org.id } }),
    ]);
    assert.deepEqual([u, o, s, m], [0, 0, 0, 0], '测试结束后不得残留测试组织/站点/成员/用户');
  }
});

async function expectStatus(promise, status, code) {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.status, status, `expected status ${status}, got ${e?.status} (${e?.message})`);
    if (code) assert.equal(e.code, code, `expected code ${code}, got ${e.code}`);
    return true;
  });
}

async function createUserWithMembership(orgId, siteId, role, prefix, extra = {}) {
  const u = await prisma.user.create({
    data: { email: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`, passwordHash: 'x', name: prefix },
  });
  const m = await prisma.membership.create({
    data: { organizationId: orgId, userId: u.id, role, siteId, ...extra },
  });
  return { u, m };
}

test('2A 权限矩阵 + FieldFact propose/confirm/撞键不覆盖 + 决策版本并发唯一递增', async () => {
  const { assertCan } = require('../src/modules/organizations/permissions');
  const { proposeFieldFact, decideFieldFact, listFieldFacts } = require('../src/modules/facts/fact.service');

  const suffix = `fact-${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: suffix, isPersonal: false, sodEnabled: true } });
  const site = await prisma.site.create({ data: { organizationId: org.id, name: '一车间' } });
  const otherSite = await prisma.site.create({ data: { organizationId: org.id, name: '二车间' } });
  try {
    const admin = await createUserWithMembership(org.id, null, 'ORG_ADMIN', 'admin');
    const author = await createUserWithMembership(org.id, null, 'AUTHOR', 'author');
    const evaluator = await createUserWithMembership(org.id, null, 'EVALUATOR', 'eval');
    const reviewer = await createUserWithMembership(org.id, null, 'REVIEWER', 'rev');
    const ruleMaintainer = await createUserWithMembership(org.id, null, 'RULE_MAINTAINER', 'rm');
    const expiredAuthor = await createUserWithMembership(org.id, null, 'AUTHOR', 'exp', { activeTo: new Date(Date.now() - 1000) });
    const siteOnly = await createUserWithMembership(org.id, otherSite.id, 'AUTHOR', 'siteB');

    const plan = await prisma.plan.create({
      data: { userId: author.u.id, createdById: author.u.id, organizationId: org.id, siteId: site.id, name: '权限计划', taskMode: 'CREATE', revisions: { create: { revision: 1, createdById: author.u.id, status: 'DRAFT' } } },
      include: { revisions: true },
    });
    const revId = plan.revisions[0].id;

    // Matrix checks against real DB.
    await assertCan(prisma, admin.u.id, { planId: plan.id }, 'plan:freeze');
    await assertCan(prisma, author.u.id, { planId: plan.id }, 'plan:write');
    await expectStatus(assertCan(prisma, evaluator.u.id, { planId: plan.id }, 'plan:write'), 403, 'PERMISSION_DENIED');
    await expectStatus(assertCan(prisma, ruleMaintainer.u.id, { planId: plan.id }, 'plan:read'), 403, 'PERMISSION_DENIED');
    await expectStatus(assertCan(prisma, expiredAuthor.u.id, { planId: plan.id }, 'plan:read'), 404);
    await expectStatus(assertCan(prisma, siteOnly.u.id, { planId: plan.id }, 'plan:write'), 404); // cross-site hidden like t02-access
    await expectStatus(assertCan(prisma, author.u.id, { planId: plan.id }, 'fact:confirm'), 403, 'PERMISSION_DENIED');
    await assertCan(prisma, evaluator.u.id, { planId: plan.id }, 'fact:confirm');

    // Propose -> confirm -> colliding proposal never overwrites confirmed value.
    // Also pass a non-existent anchorId to prove anchorId is a plain indexed column (no FK).
    const p1 = await proposeFieldFact(prisma, author.u, {
      planId: plan.id, revisionId: revId, field: 'criticalLimit', scope: 'CCP1', value: '85℃',
      anchorId: 'non-existent-anchor-id-1', raw: '关键限值：中心温度≥85℃',
    });
    assert.equal(p1.fact.status, 'PENDING');
    assert.equal(p1.decision.version, 1);

    const c1 = await decideFieldFact(prisma, reviewer.u, {
      planId: plan.id, revisionId: revId, factId: p1.fact.id, decision: 'CONFIRM', reason: '原文核对一致',
    });
    assert.equal(c1.fact.status, 'CONFIRMED');
    assert.equal(c1.decision.version, 2);

    const collide = await proposeFieldFact(prisma, author.u, {
      planId: plan.id, revisionId: revId, field: 'criticalLimit', scope: 'CCP1', value: '80℃', reason: '另一份导入提议',
    });
    assert.equal(collide.collision, true);
    assert.equal(collide.fact.status, 'CONFLICTED');
    assert.equal(collide.fact.value, '85℃', '撞键提议不得覆盖已确认事实值');
    assert.equal(collide.decision.version, 3);

    // Concurrent non-proposer decisions on same fact must produce unique monotonic versions (row lock).
    const results = await Promise.all([
      decideFieldFact(prisma, evaluator.u, { planId: plan.id, revisionId: revId, factId: p1.fact.id, decision: 'RESOLVE_CONFLICT', value: '85℃', reason: '裁决为85℃' }),
      decideFieldFact(prisma, admin.u, { planId: plan.id, revisionId: revId, factId: p1.fact.id, decision: 'CONFIRM', reason: '管理员复核确认' }),
    ]);
    const versions = results.map((r) => r.decision.version).sort((a, b) => a - b);
    assert.deepEqual(versions, [4, 5], '并发裁决的决策流水版本必须单调无冲突');
    assert.equal(results[results.length - 1].fact.status, 'CONFIRMED');

    const listed = await listFieldFacts(prisma, admin.u.id, { planId: plan.id, revisionId: revId, status: 'CONFIRMED' });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].decisions.length, 5);

    // Cleanup for this test.
    await prisma.plan.delete({ where: { id: plan.id } });
    await assertZeroOrphans(plan.id, 'fact-test');
  } finally {
    await prisma.organization.delete({ where: { id: org.id } });
  }
});

test('2A 强制断言①：个人空间 ORG_ADMIN 建计划→导入→核对→提交→冻结全流程成功且 selfApproved=true', async () => {
  const { ensurePersonalWorkspace } = require('../src/modules/organizations/personalSpace');
  const { proposeFieldFact, decideFieldFact } = require('../src/modules/facts/fact.service');
  const { submitRevisionForReview, freezePlanRevision } = require('../src/modules/plans/freeze.service');
  const { submitImport } = require('../src/modules/imports/importPersistence');

  const u = await prisma.user.create({
    data: { email: `solo-${Date.now()}@example.test`, passwordHash: 'x', name: '单人企业负责人' },
  });
  try {
    const ws = await ensurePersonalWorkspace(prisma, u.id, '个人抹茶工作室');
    // Idempotency of personal workspace.
    const ws2 = await ensurePersonalWorkspace(prisma, u.id, '另一个名字');
    assert.equal(ws2.organizationId, ws.organizationId);
    assert.equal(ws2.siteId, ws.siteId);

    const plan = await prisma.plan.create({
      data: {
        userId: u.id, createdById: u.id, organizationId: ws.organizationId, siteId: ws.siteId,
        name: '个人空间抹茶计划', taskMode: 'CREATE', facilityProfile: JSON.stringify({ facilityName: '个人抹茶厂' }),
        revisions: { create: { revision: 1, createdById: u.id, status: 'DRAFT' } },
      },
      include: { revisions: true },
    });
    const draft = plan.revisions[0];

    // Import batch attached to current DRAFT revision automatically by submitImport.
    const imp = await submitImport(prisma, { id: u.id, email: u.email, name: u.name }, plan.id, {
      file: { name: 'cc.txt', sha256: 'c'.repeat(64), parser: 'fixture' },
      anchors: [{ at: 'p1', raw: '产品名称：抹茶粉' }],
    });
    assert.equal(imp.batch.revisionId, draft.id, '导入批次应挂到当前唯一 DRAFT 修订');

    const proposed = await proposeFieldFact(prisma, u, {
      planId: plan.id, revisionId: draft.id, field: 'productName', scope: 'global', value: '抹茶粉',
    });
    // Personal space: same ORG_ADMIN proposed and confirms own fact — SoD exempts.
    await decideFieldFact(prisma, u, {
      planId: plan.id, revisionId: draft.id, factId: proposed.fact.id, decision: 'CONFIRM', reason: '个人核对确认',
    });

    const submitted = await submitRevisionForReview(prisma, u, { planId: plan.id, revisionId: draft.id });
    assert.equal(submitted.status, 'IN_REVIEW');
    assert.equal(submitted.submittedById, u.id);

    const frozen = await freezePlanRevision(prisma, u, { planId: plan.id, revisionId: draft.id });
    assert.equal(frozen.selfApproved, true);
    assert.equal(frozen.frozenRevision.status, 'FROZEN');
    assert.equal(frozen.frozenRevision.legacyStatus, 'APPROVED');
    assert.equal(frozen.nextDraftRevision.revision, 2);
    assert.equal(frozen.nextDraftRevision.status, 'DRAFT');
    assert.equal(frozen.nextDraftRevision.parentId, draft.id);

    const fetchedFrozen = await prisma.planRevision.findUniqueOrThrow({ where: { id: draft.id } });
    const { sha256OfCanonical } = require('../src/modules/plans/freeze.service');
    assert.equal(sha256OfCanonical(fetchedFrozen.snapshot), fetchedFrozen.snapshotSha256, 'JSONB 往返后规范化哈希必须可复算一致');
    assert.equal(fetchedFrozen.snapshot.confirmedFieldFacts.length, 1);

    // Carried baseline fact into new DRAFT is already CONFIRMED and editable state consistent.
    const carried = await prisma.fieldFact.findMany({ where: { revisionId: frozen.nextDraftRevision.id } });
    assert.equal(carried.length, 1);
    assert.equal(carried[0].status, 'CONFIRMED');

    await prisma.organization.delete({ where: { id: ws.organizationId } });
    await assertZeroOrphans(plan.id, 'personal-space-cascade-delete');
  } finally {
    await prisma.user.delete({ where: { id: u.id } });
  }
});

test('2A 强制断言②：企业空间开 SoD 时提交人 freeze 403、换 APPROVER 成功，ORG_ADMIN override 理由受控', async () => {
  const { submitRevisionForReview, freezePlanRevision } = require('../src/modules/plans/freeze.service');
  const org = await prisma.organization.create({ data: { name: `sod-org-${Date.now()}`, isPersonal: false, sodEnabled: true } });
  const site = await prisma.site.create({ data: { organizationId: org.id, name: '主车间' } });
  try {
    const admin1 = await createUserWithMembership(org.id, null, 'ORG_ADMIN', 'admin1');
    const author = await createUserWithMembership(org.id, null, 'AUTHOR', 'author');
    const approver = await createUserWithMembership(org.id, null, 'APPROVER', 'approver');

    const plan = await prisma.plan.create({
      data: {
        userId: admin1.u.id, createdById: admin1.u.id, organizationId: org.id, siteId: site.id,
        name: '企业SoD计划', taskMode: 'CREATE',
        revisions: { create: { revision: 1, createdById: admin1.u.id, status: 'DRAFT' } },
      },
      include: { revisions: true },
    });
    const revId = plan.revisions[0].id;

    // Author submits -> Author freeze denied (403 matrix), APPROVER freeze succeeds with selfApproved=false.
    await submitRevisionForReview(prisma, author.u, { planId: plan.id, revisionId: revId });
    await expectStatus(freezePlanRevision(prisma, author.u, { planId: plan.id, revisionId: revId }), 403, 'PERMISSION_DENIED');
    const ok1 = await freezePlanRevision(prisma, approver.u, { planId: plan.id, revisionId: revId });
    assert.equal(ok1.selfApproved, false);
    assert.equal(ok1.frozenRevision.selfApproved, false);

    // ORG_ADMIN1 submits next DRAFT -> self-freeze without override reason gets specific SOD 403;
    // with explicit ORG_ADMIN override reason succeeds and audits sodAudit; alternative admin2 freezes cleanly.
    const draft2Id = ok1.nextDraftRevision.id;
    await submitRevisionForReview(prisma, admin1.u, { planId: plan.id, revisionId: draft2Id });
    await expectStatus(freezePlanRevision(prisma, admin1.u, { planId: plan.id, revisionId: draft2Id }), 403, 'SOD_SELF_APPROVAL_FORBIDDEN');

    const ok2 = await freezePlanRevision(prisma, admin1.u, {
      planId: plan.id, revisionId: draft2Id, sodOverrideReason: '夜间紧急换版，质量负责人电话会签留痕',
    });
    assert.equal(ok2.selfApproved, true);
    assert.equal(ok2.frozenRevision.snapshot.sodAudit.overrideApplied, true);
    assert.equal(ok2.frozenRevision.snapshot.sodAudit.overrideReason, '夜间紧急换版，质量负责人电话会签留痕');

    await prisma.organization.delete({ where: { id: org.id } });
    await assertZeroOrphans(plan.id, 'sod-plan-cascade');
  } finally {
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('2A 快照与重置金样：冻结 V1→改团队/供应商/SOP/文控/危害/FieldFact/证据→重置回 V1 完全一致', async () => {
  const { freezePlanRevision, resetDraftFromRevision } = require('../src/modules/plans/freeze.service');
  const { proposeFieldFact, decideFieldFact } = require('../src/modules/facts/fact.service');
  const { ensurePersonalWorkspace } = require('../src/modules/organizations/personalSpace');

  const u = await prisma.user.create({ data: { email: `snap-${Date.now()}@example.test`, passwordHash: 'x' } });
  let orgId = null;
  try {
    const ws = await ensurePersonalWorkspace(prisma, u.id, '快照测试组织');
    orgId = ws.organizationId;
    const profileStr = JSON.stringify({
      facilityName: '金样重置食品有限公司',
      address: '昆明市金源路 88 号',
      haccpPlanDoc: {
        docNo: 'HACCP-V1-001', version: 'A/0', author: '张三',
        clBasis: { ccp1: '热分布验证报告 HD-2026-01' }, excludedPrpKeys: ['special_food_defense'],
      },
    });
    const plan = await prisma.plan.create({
      data: { userId: u.id, createdById: u.id, organizationId: orgId, siteId: ws.siteId, name: '重置金样计划', facilityProfile: profileStr },
    });
    const draft = await prisma.planRevision.create({ data: { planId: plan.id, revision: 1, createdById: u.id, status: 'DRAFT' } });

    const vendor = await prisma.vendor.create({ data: { planId: plan.id, name: '云南茶鲜叶基地', status: 'APPROVED' } });
    const product = await prisma.product.create({ data: { planId: plan.id, name: '抹茶粉A', order: 1, intendedUse: '饮料' } });
    await prisma.ingredient.create({ data: { productId: product.id, supplierVendorId: vendor.id, name: '茶鲜叶', order: 1 } });
    const step = await prisma.processStep.create({ data: { productId: product.id, name: '蒸汽灭菌', order: 1 } });
    await prisma.hazard.create({
      data: { processStepId: step.id, type: 'BIOLOGICAL', description: '沙门氏菌', managementMode: 'CCP', ccpStatus: 'CCP', criticalLimit: '121℃/15min' },
    });
    await prisma.haccpTeamMember.create({ data: { planId: plan.id, name: '王组长', role: '组长', order: 1 } });
    await prisma.haccpTeamMember.create({ data: { planId: plan.id, name: '李工艺', role: '工艺工程师', order: 2 } });
    await prisma.sop.create({ data: { planId: plan.id, templateKey: 'allergen_control', title: '过敏原控制程序', content: '# 过敏原\n\n分区存放。' } });
    await prisma.recallContact.create({ data: { planId: plan.id, role: '召回协调员', name: '钱协调', phone: '13800000000' } });
    await prisma.mockRecallRecord.create({ data: { planId: plan.id, performedAt: new Date('2026-02-01T00:00:00Z'), performedBy: '钱协调', percentTraced: '100%', resultsSummary: '追溯成功' } });
    const pe = await prisma.planEvidence.create({ data: { planId: plan.id, series: '工艺说明', revision: 1, payload: { v: 1 }, actor: u.id } });
    await prisma.evidenceReview.create({ data: { sourceId: pe.id, position: 0, decision: 'confirm', actor: u.id } });
    await prisma.planAssessment.create({ data: { planId: plan.id, identity: 'SYSTEM_ASSESSMENT', engine: 'e1', inputDigest: 'abc', subject: '核对', conclusion: '一致', report: { n: 1 }, actor: u.id } });

    const f1 = await proposeFieldFact(prisma, u, { planId: plan.id, revisionId: draft.id, field: 'productName', scope: product.id, value: '抹茶粉A' });
    await decideFieldFact(prisma, u, { planId: plan.id, revisionId: draft.id, factId: f1.fact.id, decision: 'CONFIRM', reason: '确认' });
    await freezePlanRevision(prisma, u, { planId: plan.id, revisionId: draft.id });

    // Mutate EVERYTHING after freeze on the new DRAFT working copy.
    const draft2 = await prisma.planRevision.findFirstOrThrow({ where: { planId: plan.id, status: 'DRAFT' } });
    await prisma.haccpTeamMember.deleteMany({ where: { planId: plan.id } });
    await prisma.haccpTeamMember.create({ data: { planId: plan.id, name: '完全不同的人', role: '代理组长' } });
    await prisma.vendor.update({ where: { id: vendor.id }, data: { name: '错误供应商', status: 'SUSPENDED' } });
    await prisma.sop.updateMany({ where: { planId: plan.id }, data: { content: '# 被篡改的 SOP', title: '篡改标题' } });
    await prisma.sop.create({ data: { planId: plan.id, templateKey: 'ssop_01_water', title: '额外SOP', content: '额外正文' } });
    await prisma.product.updateMany({ where: { planId: plan.id }, data: { name: '被改名的产品' } });
    await prisma.hazard.updateMany({ where: { processStepId: step.id }, data: { criticalLimit: '99℃', managementMode: 'PRP' } });
    await prisma.recallContact.updateMany({ where: { planId: plan.id }, data: { name: '错误联系人' } });
    await prisma.mockRecallRecord.updateMany({ where: { planId: plan.id }, data: { percentTraced: '10%' } });
    await prisma.plan.update({ where: { id: plan.id }, data: { facilityProfile: JSON.stringify({ facilityName: '篡改名', haccpPlanDoc: { docNo: 'WRONG' } }) } });
    const draftFacts = await prisma.fieldFact.findMany({ where: { revisionId: draft2.id } });
    await decideFieldFact(prisma, u, { planId: plan.id, revisionId: draft2.id, factId: draftFacts[0].id, decision: 'MODIFY', value: '错误产品名', reason: '误改' });
    await prisma.planEvidence.deleteMany({ where: { planId: plan.id } });
    await prisma.planAssessment.deleteMany({ where: { planId: plan.id } });

    const reset = await resetDraftFromRevision(prisma, u, { planId: plan.id, sourceRevisionId: draft.id });

    // Compare restored snapshot to frozen snapshot (only draftRevisionId differs by design).
    const frozenRev = await prisma.planRevision.findUniqueOrThrow({ where: { id: draft.id } });
    const expectedSnap = { ...frozenRev.snapshot, draftRevisionId: reset.targetDraftRevisionId };
    // Restored FieldFacts/decisions intentionally get fresh ids/timestamps so they never collide with
    // the frozen revision's own preserved rows; compare their business payload instead.
    const stripVolatile = (s) => {
      const c = JSON.parse(JSON.stringify(s));
      delete c.confirmedFieldFacts;
      delete c.sodAudit;
      if (Array.isArray(c.fieldFacts)) {
        c.fieldFacts = c.fieldFacts
          .map((f) => {
            const { id, revisionId, createdAt, updatedAt, ...rest } = f;
            return rest;
          })
          .sort((a, b) => `${a.field}|${a.scope}`.localeCompare(`${b.field}|${b.scope}`));
      }
      if (Array.isArray(c.fieldFactDecisions)) {
        c.fieldFactDecisions = c.fieldFactDecisions
          .map((d) => {
            const { id, factId, createdAt, ...rest } = d;
            return rest;
          })
          .sort((a, b) => a.version - b.version);
      }
      return c;
    };
    assert.deepEqual(stripVolatile(reset.restored), stripVolatile(expectedSnap), '重置后全部草稿子树/证据/FieldFact 业务值/图谱必须与 V1 快照逐项一致');
    const restoredFactRows = await prisma.fieldFact.findMany({ where: { revisionId: reset.targetDraftRevisionId } });
    assert.equal(restoredFactRows.length, expectedSnap.fieldFacts.length);
    const frozenFactRows = await prisma.fieldFact.findMany({ where: { revisionId: draft.id } });
    assert.equal(frozenFactRows.length, expectedSnap.fieldFacts.length, '原冻结修订的 FieldFact 行不得被重置改动');
    assert.ok(restoredFactRows.every((r) => !frozenFactRows.some((f) => f.id === r.id)), '恢复的 FieldFact 必须使用独立主键');
    assert.equal((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).facilityProfile, profileStr, 'facilityProfile 必须按原字节恢复（含 haccpPlanDoc）');
    assert.equal(reset.restored.haccpTeamMembers.length, 2);
    assert.equal(reset.restored.sops.length, 1);
    assert.equal(reset.restored.confirmedFieldFacts[0].value, '抹茶粉A');

    // Frozen snapshot itself remains untouched.
    const frozenAfter = await prisma.planRevision.findUniqueOrThrow({ where: { id: draft.id } });
    assert.deepEqual(frozenAfter.snapshot, frozenRev.snapshot);

    await prisma.organization.delete({ where: { id: orgId } });
    await assertZeroOrphans(plan.id, 'reset-golden-cleanup');
  } finally {
    if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({ where: { id: u.id } });
  }
});

test('2A 生命周期闭环：purgeExpiredPlans 清理 FieldFact 等子表零孤儿并回收无引用 SourceDocument；删用户/组织级联无残留且不受已下线的 SemanticEvent 约束影响', async () => {
  const { purgeExpiredPlans } = require('../src/modules/plans/retention');

  const suffix = `lc-${Date.now()}`;
  const u = await prisma.user.create({ data: { email: `${suffix}@example.test`, passwordHash: 'x' } });
  const org = await prisma.organization.create({ data: { name: suffix } });
  const site = await prisma.site.create({ data: { organizationId: org.id, name: '车间' } });
  try {
    const mkWithDoc = async (name, expiry) => {
      const plan = await prisma.plan.create({ data: { userId: u.id, createdById: u.id, organizationId: org.id, siteId: site.id, name, retentionExpiresAt: expiry, revisions: { create: { revision: 1, createdById: u.id, status: 'DRAFT' } } }, include: { revisions: true } });
      const draftId = plan.revisions[0].id;
      const doc = await prisma.sourceDocument.create({ data: { organizationId: org.id, sha256: `${name}-sha`, createdById: u.id } });
      const sfv = await prisma.sourceFileVersion.create({ data: { documentId: doc.id, name: `${name}.xlsx`, createdById: u.id } });
      const batch = await prisma.importBatch.create({ data: { planId: plan.id, revisionId: draftId, sourceFileVersionId: sfv.id, parsedDocumentId: doc.id, createdById: u.id, parser: 't', fingerprint: name } });
      const anchor = await prisma.sourceAnchor.create({ data: { batchId: batch.id, at: 'p1', raw: '文本' } });
      await prisma.reviewRecord.create({ data: { batchId: batch.id, anchorId: anchor.id, at: 'p1', field: 'x', reason: 'r', status: '核对一致', reviewerId: u.id, reviewerName: 'u', raw: '文本', sha256: doc.sha256, parser: 't' } });
      const f = await prisma.fieldFact.create({ data: { revisionId: draftId, field: 'x', scope: 'global', value: 'v' } });
      await prisma.fieldFactDecision.create({ data: { factId: f.id, version: 1, decision: 'PROPOSE', value: 'v', reason: 'r', reviewerId: u.id, reviewerName: 'u' } });
      return { plan, doc };
    };
    const past = new Date(Date.now() - 3600_000);
    const future = new Date(Date.now() + 30 * 86_400_000);
    const a = await mkWithDoc(`${suffix}-A`, past);
    const b = await mkWithDoc(`${suffix}-B`, past); // B also expired, but referenced via a separate batch of a future plan?
    // Make B share document with a third non-expired plan C so A purge must NOT reclaim shared doc.
    const planC = await prisma.plan.create({ data: { userId: u.id, createdById: u.id, organizationId: org.id, siteId: site.id, name: `${suffix}-C`, retentionExpiresAt: future } });
    await prisma.importBatch.create({ data: { planId: planC.id, createdById: u.id, parsedDocumentId: a.doc.id, parser: 't', fingerprint: 'fpC-shared' } });
    // Also remove B's reference to a.doc? Keep B's own doc separate:
    const docB = b.doc;

    const r1 = await purgeExpiredPlans({ client: prisma });
    assert.ok(r1.purgedPlans.some((p) => p.id === a.plan.id) && r1.purgedPlans.some((p) => p.id === b.plan.id));
    await assertZeroOrphans(a.plan.id, 'lc-A');
    await assertZeroOrphans(b.plan.id, 'lc-B');
    assert.ok(await prisma.sourceDocument.findUnique({ where: { id: a.doc.id } }), '仍被 C 引用的共享 SourceDocument 不得被回收');
    assert.equal(await prisma.sourceDocument.findUnique({ where: { id: docB.id } }), null, '无引用的孤儿 SourceDocument 应被同事务回收');

    await prisma.plan.delete({ where: { id: planC.id } });
    await assertZeroOrphans(planC.id, 'lc-C');
    await prisma.sourceDocument.deleteMany({ where: { organizationId: org.id } });

    // Post-B0: SemanticEvent table is dropped; deleting a user succeeds without special maintenance flags.
    await prisma.user.delete({ where: { id: u.id } });
    assert.equal(await prisma.user.findUnique({ where: { id: u.id } }), null);
  } finally {
    await prisma.organization.deleteMany({ where: { id: org.id } });
    await prisma.user.deleteMany({ where: { id: u.id } });
  }
});

// NOTE: must run LAST in this file — it applies NOT NULL constraints to Plan.
test('2A 回填脚本 + 回填后约束脚本：分批执行、强制备份文件、幂等、双 DRAFT 与 NOT NULL 数据库兜底', async () => {
  const { spawnSync } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { canWritePlan, getAccessiblePlan } = require('../src/modules/auth/access');

  const suffix = `bf-${Date.now()}`;
  const u1 = await prisma.user.create({ data: { email: `${suffix}-1@example.test`, passwordHash: 'x' } });
  const u2 = await prisma.user.create({ data: { email: `${suffix}-2@example.test`, passwordHash: 'x' } });
  const orgB = await prisma.organization.create({ data: { name: `${suffix}-orgB`, isPersonal: false } });
  const siteB = await prisma.site.create({ data: { organizationId: orgB.id, name: 'B厂默认场所' } });

  const legacy1 = await prisma.plan.create({ data: { userId: u1.id, name: `${suffix}-legacy1` } });
  const legacy2 = await prisma.plan.create({ data: { userId: u1.id, name: `${suffix}-legacy2` } });
  await prisma.planRevision.create({ data: { planId: legacy2.id, revision: 1, createdById: u1.id, status: 'DRAFT' } });

  // Plan with org but null siteId, 3 DRAFTs (1,2,3) and 1 FROZEN (4).
  const orgPlan = await prisma.plan.create({
    data: { userId: u2.id, createdById: u2.id, organizationId: orgB.id, siteId: null, name: `${suffix}-orgPlan` },
  });
  for (const r of [1, 2, 3]) {
    await prisma.planRevision.create({ data: { planId: orgPlan.id, revision: r, createdById: u2.id, status: 'DRAFT' } });
  }
  await prisma.planRevision.create({ data: { planId: orgPlan.id, revision: 4, createdById: u2.id, status: 'FROZEN', frozenAt: new Date(), approvedAt: new Date() } });
  await prisma.importBatch.create({ data: { planId: orgPlan.id, createdById: u2.id, parser: 't', fingerprint: `${suffix}-fp` } });

  const backupPath = path.join(os.tmpdir(), `pg-backup-stub-${suffix}.dump`);
  fs.writeFileSync(backupPath, 'pg_dump custom format stub for backfill gate verification\n', 'utf8');

  const runNode = (script, extraArgs) =>
    spawnSync(process.execPath, [script, ...extraArgs], {
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
      encoding: 'utf8',
      timeout: 120000,
    });

  try {
    // 1. Refuses without backup file.
    const noBackup = runNode('scripts/backfill-phase2a.mjs', []);
    assert.notEqual(noBackup.status, 0, '缺少备份文件参数必须拒绝回填');
    assert.match(noBackup.stderr, /confirm-backup-file/);

    // 2. Dry run with batch-size=1 rolls back all changes.
    const dry = runNode('scripts/backfill-phase2a.mjs', [`--confirm-backup-file=${backupPath}`, '--dry-run', '--batch-size=1']);
    assert.equal(dry.status, 0, `dry-run failed: ${dry.stderr}`);
    assert.equal(JSON.parse(dry.stdout).dryRun, true);
    assert.equal((await prisma.plan.findUniqueOrThrow({ where: { id: legacy1.id } })).organizationId, null, 'dry-run 不得真实落库');
    assert.equal(await prisma.planRevision.count({ where: { planId: orgPlan.id, status: 'DRAFT' } }), 3, 'dry-run 不得改动 DRAFT 数量');

    // 3. Real run with tiny batch size (1 plan per batch -> multiple batches).
    const real = runNode('scripts/backfill-phase2a.mjs', [`--confirm-backup-file=${backupPath}`, '--batch-size=1']);
    assert.equal(real.status, 0, `backfill failed: ${real.stderr}\n${real.stdout}`);
    const summary = JSON.parse(real.stdout);
    assert.ok(summary.batchesCommitted >= 3 && summary.plansProcessed >= 3, `应按小批次多批处理: ${JSON.stringify(summary)}`);

    // 4. Idempotency second run: zero new personal spaces / drafts created.
    const second = runNode('scripts/backfill-phase2a.mjs', [`--confirm-backup-file=${backupPath}`]);
    assert.equal(second.status, 0);
    const s2 = JSON.parse(second.stdout);
    assert.equal(s2.personalSpacesCreated, 0);
    assert.equal(s2.draftsCreated, 0);
    assert.equal(s2.draftsSuperseded, 0);

    // Verify data outcomes.
    const l1 = await prisma.plan.findUniqueOrThrow({ where: { id: legacy1.id } });
    assert.ok(l1.organizationId && l1.siteId && l1.createdById === u1.id);
    const personalOrg = await prisma.organization.findUniqueOrThrow({ where: { id: l1.organizationId } });
    assert.equal(personalOrg.isPersonal, true);
    assert.equal(personalOrg.personalOwnerId, u1.id);
    const l2 = await prisma.plan.findUniqueOrThrow({ where: { id: legacy2.id } });
    assert.equal(l2.organizationId, l1.organizationId, '同一用户多个游离计划归入同一个人空间');

    const orgDrafts = await prisma.planRevision.findMany({ where: { planId: orgPlan.id, status: 'DRAFT' } });
    assert.equal(orgDrafts.length, 1);
    assert.equal(orgDrafts[0].revision, 3, '多条 DRAFT 只保留最新 revision=3');
    const frozen4 = await prisma.planRevision.findFirstOrThrow({ where: { planId: orgPlan.id, revision: 4 } });
    assert.equal(frozen4.status, 'FROZEN', '已有 FROZEN 历史修订不动');
    assert.equal((await prisma.plan.findUniqueOrThrow({ where: { id: orgPlan.id } })).siteId, siteB.id);
    assert.ok((await prisma.importBatch.findFirstOrThrow({ where: { planId: orgPlan.id } })).revisionId === orgDrafts[0].id);

    // Original owners retain membership-based read/write (independent of legacy fallback).
    const orgPlanFresh = await prisma.plan.findUniqueOrThrow({ where: { id: orgPlan.id } });
    assert.equal(await canWritePlan(prisma, l1, u1.id, undefined, { legacyOwnerFallback: false }), true);
    assert.equal(await canWritePlan(prisma, orgPlanFresh, u2.id, undefined, { legacyOwnerFallback: false }), true);
    assert.ok(await getAccessiblePlan(prisma, orgPlanFresh.id, u2.id));

    // 5. Constraints script refuses without confirmation flag; applies with it.
    const noFlag = runNode('scripts/apply-phase2a-constraints.mjs', []);
    assert.notEqual(noFlag.status, 0);
    const apply = runNode('scripts/apply-phase2a-constraints.mjs', ['--confirm-backfill-done']);
    assert.equal(apply.status, 0, `apply constraints failed: ${apply.stderr}`);

    // 6. Partial unique index + NOT NULL enforced by real Postgres now.
    const partialIdx = await prisma.$queryRaw`SELECT indexname FROM pg_indexes WHERE tablename = 'PlanRevision' AND indexname = 'one_draft_revision_per_plan'`;
    assert.equal(partialIdx.length, 1, '部分唯一索引 one_draft_revision_per_plan 必须存在');
    await assert.rejects(
      prisma.planRevision.create({ data: { planId: orgPlan.id, revision: 99, createdById: u2.id, status: 'DRAFT' } }),
      (err) => err.code === 'P2002',
    );
    await assert.rejects(prisma.plan.create({ data: { userId: u1.id, name: 'null-org-should-fail' } }));

    // 7. Deleting Organization cascades cleanly to Plans even with NOT NULL siteId/organizationId.
    await prisma.organization.delete({ where: { id: personalOrg.id } });
    assert.equal(await prisma.plan.findUnique({ where: { id: legacy1.id } }), null);
    await assertZeroOrphans(legacy1.id, 'org-cascade-after-not-null');

    // Cleanup our test plans (all already gone for legacy1; clean orgPlan via orgB delete).
    await prisma.organization.delete({ where: { id: orgB.id } });
    await assertZeroOrphans(orgPlan.id, 'orgB-cascade-after-not-null');
    await prisma.user.deleteMany({ where: { id: { in: [u1.id, u2.id] } } });
  } finally {
    fs.rmSync(backupPath, { force: true });
    await prisma.organization.deleteMany({ where: { id: { in: [orgB.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [u1.id, u2.id] } } });
    // Clean any personal orgs created for u1/u2 (cascades any remaining plans).
    await prisma.organization.deleteMany({ where: { personalOwnerId: { in: [u1.id, u2.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [u1.id, u2.id] } } });
  }
});

test('V3 Stage 1：建议不可变、决策只追加、理由/审批字段边界、跨计划隔离与权限校验', async () => {
  const { createAnalysisSuggestions, listRevisionSuggestions, decideSuggestion, V3_SUGGESTION_FACT_FIELD } = require('../src/modules/plans/suggestions.service');

  const suffix = `v3s1-${Date.now()}`;
  const author = await prisma.user.create({ data: { email: `${suffix}-author@example.test`, passwordHash: 'x', name: '编制人甲' } });
  const reader = await prisma.user.create({ data: { email: `${suffix}-reader@example.test`, passwordHash: 'x', name: '只读评估乙' } });
  const outsider = await prisma.user.create({ data: { email: `${suffix}-out@example.test`, passwordHash: 'x' } });
  const coAuthor = await prisma.user.create({ data: { email: `${suffix}-coauthor@example.test`, passwordHash: 'x', name: '编制人丙' } });
  let orgId = null;
  let org2Id = null;

  try {
    const org = await prisma.organization.create({ data: { name: `${suffix}-org` } });
    const org2 = await prisma.organization.create({ data: { name: `${suffix}-org2` } });
    orgId = org.id; org2Id = org2.id;
    const site = await prisma.site.create({ data: { organizationId: org.id, name: '一车间' } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: author.id, role: 'AUTHOR', siteId: site.id } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: coAuthor.id, role: 'AUTHOR', siteId: site.id } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: reader.id, role: 'EVALUATOR', siteId: site.id } });
    const site2 = await prisma.site.create({ data: { organizationId: org2.id, name: '二车间' } });

    const plan = await prisma.plan.create({
      data: {
        userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id, name: `${suffix}-planA`,
        revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } },
      },
      include: { revisions: true },
    });
    const draftId = plan.revisions[0].id;
    const otherPlan = await prisma.plan.create({
      data: {
        userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id, name: `${suffix}-planB`,
        revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } },
      },
      include: { revisions: true },
    });
    const org2Plan = await prisma.plan.create({
      data: {
        userId: author.id, createdById: author.id, organizationId: org2.id, siteId: site2.id, name: `${suffix}-org2Plan`,
        revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } },
      },
    });
    void otherPlan; void org2Plan;

    const mkInput = (id, result) => ({
      suggestionId: id, planId: plan.id, revisionId: draftId, entryMode: 'CREATE',
      scope: { type: 'PROCESS_STEP', id: 'step-1', label: '杀菌' },
      suggestionType: 'CONTROL_RECOMMENDATION',
      inputFacts: { step: '杀菌' }, result, rationale: '热处理杀菌依据',
      basis: [{ sourceType: 'KNOWLEDGE_CARD', code: 'CCM-1', title: '杀菌控制卡' }],
      limitations: ['未经验证不得直接作为关键限值'],
      knowledgeVersion: 'KB-2026.12.1', ruleVersion: '3.0.0',
      generatedAt: new Date().toISOString(),
    });

    await createAnalysisSuggestions(prisma, {
      planId: plan.id, revisionId: draftId, generatedById: author.id,
      suggestions: [
        mkInput('sug-a', { controlMethod: '85℃/15s' }),
        mkInput('sug-b', { controlMethod: '金属检测' }),
      ],
    });

    // 1. DB triggers & CHECK constraints enforce immutability and append-only history.
    await assert.rejects(
      prisma.analysisSuggestion.update({ where: { id: 'sug-a' }, data: { rationale: '篡改理由' } }),
      /append-only|immutable/,
    );
    await assert.rejects(
      prisma.analysisSuggestion.update({ where: { id: 'sug-a' }, data: { knowledgeVersion: 'KB-HACK' } }),
      /append-only|immutable/,
    );

    // 2. Business validation: reason required, governance fields forbidden, spoof operator rejected.
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: 'sug-a', body: { decision: 'REJECTED', reason: '' } }),
      (e) => e.status === 422 && e.code === 'REASON_REQUIRED',
    );
    for (const extra of [{ reviewerId: author.id }, { approverId: reader.id }, { approvalStatus: 'APPROVED' }]) {
      await assert.rejects(
        decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: 'sug-a', body: { decision: 'ACCEPTED', ...extra } }),
        (e) => e.status === 422 && e.code === 'FORBIDDEN_GOVERNANCE_FIELD',
      );
    }
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: 'sug-a', body: { decision: 'ACCEPTED_WITH_MODIFICATION', reason: '调整参数', modifiedContent: {} } }),
      (e) => e.status === 422 && e.code === 'MODIFIED_CONTENT_REQUIRED',
    );
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: 'sug-a', body: { decision: 'ACCEPTED', operatorId: 'someone-else' } }),
      (e) => e.status === 400 && e.code === 'INVALID_DECISION_PAYLOAD',
    );
    assert.equal(await prisma.enterpriseDecision.count({ where: { suggestionId: 'sug-a' } }), 0, '失败决策不得落库部分数据');

    // DB CHECK constraints also block direct bypass of service (without touching triggers).
    await assert.rejects(
      prisma.enterpriseDecision.create({ data: { suggestionId: 'sug-a', version: 99, decision: 'APPROVED', reason: '越界状态', operatorId: author.id } }),
    );
    await assert.rejects(
      prisma.enterpriseDecision.create({ data: { suggestionId: 'sug-a', version: 98, decision: 'REJECTED', reason: '', operatorId: author.id } }),
    );

    // 3. Append-only history on same suggestion: REJECTED -> DEFERRED -> ACCEPTED.
    const r1 = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-a',
      body: { decision: 'REJECTED', reason: '现有供应商控制已足够' },
    });
    assert.equal(r1.decision.operatorId, author.id);
    const r1Row = await prisma.enterpriseDecision.findUniqueOrThrow({ where: { id: r1.decision.decisionId } });
    assert.equal(r1Row.operatorName, '编制人甲');
    assert.equal(r1.derivedStatus, 'REJECTED');
    assert.equal(r1.draftApplication.appliesToDraft, false);

    await assert.rejects(
      prisma.enterpriseDecision.update({ where: { id: r1.decision.decisionId }, data: { reason: '改历史' } }),
      /append-only|immutable/,
    );

    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-a',
      body: { decision: 'DEFERRED', reason: '等待第三方检测报告' },
    });
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-a',
      body: { decision: 'ACCEPTED' },
    });

    const sugRows = await listRevisionSuggestions(prisma, reader.id, { planId: plan.id, revisionId: draftId });
    assert.equal(sugRows.length, 2);
    const sugA = sugRows.find((r) => r.suggestionId === 'sug-a');
    assert.equal(sugA.decisionCount, 3, '三次决策全部只追加保留');
    assert.equal(sugA.derivedStatus, 'ACCEPTED');
    assert.deepEqual(sugA.result, { controlMethod: '85℃/15s' }, '原建议 result 永不被修改');
    assert.equal(sugRows.find((r) => r.suggestionId === 'sug-b').derivedStatus, 'PENDING');
    assert.equal((await listRevisionSuggestions(prisma, reader.id, { planId: plan.id, revisionId: draftId, status: 'ACCEPTED' })).length, 1);
    assert.equal((await listRevisionSuggestions(prisma, reader.id, { planId: plan.id, revisionId: draftId, status: 'PENDING' })).length, 1);
    await assert.rejects(
      listRevisionSuggestions(prisma, reader.id, { planId: plan.id, revisionId: draftId, status: 'APPROVED' }),
      (e) => e.status === 400,
    );

    // Applied draft FieldFact uses dedicated namespace and never touches human facts.
    const appliedFact = await prisma.fieldFact.findUniqueOrThrow({
      where: { revisionId_field_scope: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD, scope: 'sug-a' } },
    });
    assert.equal(appliedFact.status, 'CONFIRMED');
    assert.deepEqual(appliedFact.value ? JSON.parse(appliedFact.value) : null, { controlMethod: '85℃/15s' });
    assert.equal(appliedFact.context.kind, 'V3_SUGGESTION_DECISION');
    assert.ok(appliedFact.context.decisionId);
    assert.equal(appliedFact.context.originalResult.controlMethod, '85℃/15s');

    // 4. Read-only role (EVALUATOR) can read but cannot decide (403); outsider gets 404.
    await assert.rejects(
      decideSuggestion(prisma, reader, { planId: plan.id, revisionId: draftId, suggestionId: 'sug-b', body: { decision: 'ACCEPTED' } }),
      (e) => e.status === 403,
    );
    await assert.rejects(
      listRevisionSuggestions(prisma, outsider.id, { planId: plan.id, revisionId: draftId }),
      (e) => e.status === 404,
    );

    // 5. Cross-plan / cross-revision / non-DRAFT isolation.
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: otherPlan.id, revisionId: otherPlan.revisions[0].id, suggestionId: 'sug-a', body: { decision: 'ACCEPTED' } }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      listRevisionSuggestions(prisma, author.id, { planId: otherPlan.id, revisionId: draftId }),
      (e) => e.status === 404,
    );
    const frozenOnly = await prisma.planRevision.create({
      data: { planId: plan.id, revision: 50, createdById: author.id, status: 'FROZEN' },
    });
    await createAnalysisSuggestions(prisma, {
      planId: plan.id, revisionId: frozenOnly.id, generatedById: author.id,
      suggestions: [mkInput('sug-frozen', { controlMethod: 'x' })],
    });
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: frozenOnly.id, suggestionId: 'sug-frozen', body: { decision: 'ACCEPTED' } }),
      (e) => e.status === 409 && e.code === 'REVISION_NOT_DRAFT',
    );

    // 6. Deleting a decision operator (not the Plan creator) never touches suggestion/decision rows (no User FK).
    await decideSuggestion(prisma, coAuthor, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-b',
      body: { decision: 'REJECTED', reason: '丙根据现场记录决定不采纳' },
    });
    await prisma.user.delete({ where: { id: coAuthor.id } });
    assert.equal(await prisma.user.findUnique({ where: { id: coAuthor.id } }), null);
    const sugBDecisions = await prisma.enterpriseDecision.findMany({ where: { suggestionId: 'sug-b' } });
    assert.equal(sugBDecisions.length, 1, '删除非计划创建人的操作员后，其决策审计记录仍完整保留');
    assert.equal(sugBDecisions[0].operatorId, coAuthor.id);
    assert.equal(sugBDecisions[0].operatorName, '编制人丙');
    assert.equal((await prisma.enterpriseDecision.findMany({ where: { suggestionId: 'sug-a' } })).length, 3);

    await prisma.organization.delete({ where: { id: org.id } });
    await assertZeroOrphans(plan.id, 'v3s1-cascade-org');
    await prisma.organization.delete({ where: { id: org2.id } });
    orgId = null; org2Id = null;
  } finally {
    if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } });
    if (org2Id) await prisma.organization.deleteMany({ where: { id: org2Id } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, reader.id, outsider.id, coAuthor.id] } } });
  }
});

test('V3 Stage 1：并发乐观锁唯一成功、修改后采纳与再拒绝联动草稿、冻结继承闭环', async () => {
  const { createAnalysisSuggestions, decideSuggestion, V3_SUGGESTION_FACT_FIELD } = require('../src/modules/plans/suggestions.service');
  const { freezePlanRevision } = require('../src/modules/plans/freeze.service');
  const { ensurePersonalWorkspace } = require('../src/modules/organizations/personalSpace');

  const u = await prisma.user.create({ data: { email: `v3s1c-${Date.now()}@example.test`, passwordHash: 'x' } });
  let orgId = null;
  try {
    const ws = await ensurePersonalWorkspace(prisma, u.id, 'V3并发测试空间');
    orgId = ws.organizationId;
    const plan = await prisma.plan.create({
      data: {
        userId: u.id, createdById: u.id, organizationId: orgId, siteId: ws.siteId, name: 'V3并发与冻结计划',
        revisions: { create: { revision: 1, createdById: u.id, status: 'DRAFT' } },
      },
      include: { revisions: true },
    });
    const draftId = plan.revisions[0].id;

    const mk = (id, content) => ({
      suggestionId: id, planId: plan.id, revisionId: draftId, entryMode: 'UPDATE',
      scope: { type: 'CONTROL_MEASURE', id: 'cm-1' },
      suggestionType: 'CONTROL_RECOMMENDATION',
      inputFacts: { a: 1 }, result: content, rationale: '控制机理匹配',
      basis: [{ sourceType: 'KNOWLEDGE_CARD', title: '控制卡' }], limitations: ['需本厂验证'],
      knowledgeVersion: 'KB-2026.12.1', ruleVersion: '3.0.0',
      generatedAt: new Date().toISOString(),
    });
    await createAnalysisSuggestions(prisma, {
      planId: plan.id, revisionId: draftId,
      suggestions: [mk('sug-c', { method: 'A' }), mk('sug-d', { method: 'B' })],
    });

    // 1. Two concurrent requests with the same expectedLatestDecisionId=null: exactly one wins.
    const results = await Promise.allSettled([
      decideSuggestion(prisma, u, {
        planId: plan.id, revisionId: draftId, suggestionId: 'sug-c',
        body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
      }),
      decideSuggestion(prisma, u, {
        planId: plan.id, revisionId: draftId, suggestionId: 'sug-c',
        body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
      }),
    ]);
    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected');
    assert.equal(okCount, 1, '并发相同 expectedLatestDecisionId 只能成功一次');
    assert.equal(failed.length, 1);
    assert.equal(failed[0].reason.code, 'CONCURRENT_DECISION_CONFLICT');
    assert.equal(failed[0].reason.status, 409);
    assert.equal(await prisma.enterpriseDecision.count({ where: { suggestionId: 'sug-c' } }), 1);

    // 2. ACCEPTED_WITH_MODIFICATION writes modifiedContent; subsequent REJECTED marks draft fact REJECTED.
    const modContent = { method: 'B+在线校准', limit: '待本厂验证' };
    const rMod = await decideSuggestion(prisma, u, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-d',
      body: { decision: 'ACCEPTED_WITH_MODIFICATION', reason: '结合本厂在线校准能力', modifiedContent: modContent },
    });
    assert.equal(rMod.draftApplication.source, 'USER_MODIFIED');
    const factD1 = await prisma.fieldFact.findUniqueOrThrow({
      where: { revisionId_field_scope: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD, scope: 'sug-d' } },
    });
    assert.equal(factD1.status, 'CONFIRMED');
    assert.deepEqual(JSON.parse(factD1.value), modContent);
    assert.equal(factD1.context.originalResult.method, 'B');

    await decideSuggestion(prisma, u, {
      planId: plan.id, revisionId: draftId, suggestionId: 'sug-d',
      body: { decision: 'REJECTED', reason: '复核后决定不采用该控制方案' },
    });
    const factD2 = await prisma.fieldFact.findUniqueOrThrow({ where: { id: factD1.id } });
    assert.equal(factD2.status, 'REJECTED', '再拒绝后草稿对应项转为 REJECTED，不进入后续继承');
    assert.equal(factD2.value, factD1.value, '历史采纳值保留在 value 供审计回看');

    // 3. Freeze revision: CONFIRMED v3 suggestion fact carried into new DRAFT; REJECTED one not carried.
    await freezePlanRevision(prisma, u, { planId: plan.id, revisionId: draftId });
    const frozenRow = await prisma.planRevision.findUniqueOrThrow({ where: { id: draftId } });
    const draft2 = await prisma.planRevision.findFirstOrThrow({ where: { planId: plan.id, status: 'DRAFT' } });
    assert.ok(frozenRow.snapshotSha256);
    const snapFields = frozenRow.snapshot.fieldFacts.filter((f) => f.field === V3_SUGGESTION_FACT_FIELD);
    assert.equal(snapFields.length, 2, '冻结快照完整记录建议草稿项');

    const nextDraftFacts = await prisma.fieldFact.findMany({ where: { revisionId: draft2.id, field: V3_SUGGESTION_FACT_FIELD } });
    assert.equal(nextDraftFacts.length, 1);
    assert.equal(nextDraftFacts[0].scope, 'sug-c');
    assert.deepEqual(JSON.parse(nextDraftFacts[0].value), { method: 'A' });

    // Frozen revision remains read-only for new decisions after freeze.
    await assert.rejects(
      decideSuggestion(prisma, u, {
        planId: plan.id, revisionId: draftId, suggestionId: 'sug-c',
        body: { decision: 'REJECTED', reason: '尝试在已冻结版本上修改' },
      }),
      (e) => e.status === 409 && e.code === 'REVISION_NOT_DRAFT',
    );

    await prisma.organization.delete({ where: { id: orgId } });
    await assertZeroOrphans(plan.id, 'v3s1-freeze-cascade');
    orgId = null;
  } finally {
    if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({ where: { id: u.id } });
  }
});

test('V3 Stage 2：共享引擎建议生成、supersedes 关联、知识过期提示与草稿采纳闭环', async () => {
  const {
    generateRevisionSuggestions,
    getSuggestionWorkspace,
  } = require('../src/modules/plans/suggestionGeneration.service');
  const {
    listRevisionSuggestions,
    decideSuggestion,
    createAnalysisSuggestions,
    V3_SUGGESTION_FACT_FIELD,
  } = require('../src/modules/plans/suggestions.service');
  const { freezePlanRevision } = require('../src/modules/plans/freeze.service');
  const { isKnowledgeVersionFormat, isRuleVersionFormat, findForbiddenFieldsDeep } = require('../src/domain/plan/knowledgeVersion');
  const { forbiddenGovernanceFields } = require('../src/domain/plan/suggestionContracts');

  const suffix = `v3s2-${Date.now()}`;
  const author = await prisma.user.create({ data: { email: `${suffix}-author@example.test`, passwordHash: 'x', name: '阶段2编制人' } });
  const reader = await prisma.user.create({ data: { email: `${suffix}-reader@example.test`, passwordHash: 'x' } });
  const outsider = await prisma.user.create({ data: { email: `${suffix}-out@example.test`, passwordHash: 'x' } });
  const orgAdmin = await prisma.user.create({ data: { email: `${suffix}-admin@example.test`, passwordHash: 'x' } });
  let orgId = null;

  try {
    const org = await prisma.organization.create({ data: { name: `${suffix}-org` } });
    orgId = org.id;
    const site = await prisma.site.create({ data: { organizationId: org.id, name: '加工一厂' } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: author.id, role: 'AUTHOR', siteId: site.id } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: reader.id, role: 'EVALUATOR', siteId: site.id } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: orgAdmin.id, role: 'ORG_ADMIN', siteId: null } });

    const plan = await prisma.plan.create({
      data: {
        userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id,
        name: `${suffix}-CREATE-plan`, taskMode: 'CREATE',
        products: {
          create: [{
            name: '冷冻三文鱼排', order: 0, intendedUse: '熟制后食用', intendedConsumer: '一般人群', shelfLifeAndStorage: '冷冻 12 个月',
            ingredients: { create: [{ name: '三文鱼', isAllergen: true, allergenType: '鱼', order: 0 }] },
            processSteps: {
              create: [
                { name: '原料验收', order: 1 },
                { name: '真空包装', order: 2 },
                { name: '金属检测', order: 3 },
              ],
            },
          }],
        },
        revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } },
      },
      include: { products: true, revisions: true },
    });
    const prod = plan.products[0];
    const draftId = plan.revisions[0].id;

    const otherPlan = await prisma.plan.create({
      data: { userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id, name: `${suffix}-other`, revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } } },
      include: { revisions: true },
    });

    // 1. Permission boundary on generation and workspace read.
    await assert.rejects(
      generateRevisionSuggestions(prisma, reader, { planId: plan.id, revisionId: draftId, productId: prod.id }),
      (e) => e.status === 403,
    );
    await assert.rejects(
      generateRevisionSuggestions(prisma, outsider, { planId: plan.id, revisionId: draftId, productId: prod.id }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: otherPlan.revisions[0].id, productId: prod.id }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: draftId, productId: 'non-existent-prod' }),
      (e) => e.status === 404,
    );
    assert.equal(await prisma.analysisSuggestion.count({ where: { planId: plan.id } }), 0, '权限或参数失败不得写入任何建议');

    // 2. Generate suggestions on DRAFT: no FieldFact or Hazard rows created yet.
    const g1 = await generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: draftId, productId: prod.id });
    assert.equal(g1.revision.id, draftId);
    assert.equal(g1.revision.isDraft, true);
    assert.equal(g1.createdCount > 20, true, `三文鱼产品预期生成较丰富的候选与控制建议，实际 ${g1.createdCount}`);
    assert.equal(g1.suggestions.length, g1.createdCount);
    assert.equal(g1.draftFacts.length, 0, '生成建议本身绝不写入草稿采纳项');
    assert.equal(await prisma.fieldFact.count({ where: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD } }), 0);
    assert.equal(await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } }), 0);
    assert.equal(g1.byType.HAZARD_CANDIDATE > 0, true);
    assert.equal(g1.byType.SIGNIFICANCE_ASSESSMENT > 0, true);
    assert.equal(g1.byType.CONTROL_RECOMMENDATION > 0, true);

    for (const s of g1.suggestions) {
      assert.equal(s.entryMode, 'CREATE');
      assert.equal(isKnowledgeVersionFormat(s.knowledgeVersion), true, `knowledgeVersion 格式非法：${s.knowledgeVersion}`);
      assert.equal(isRuleVersionFormat(s.ruleVersion), true);
      assert.equal(isKnowledgeVersionFormat('KB-2026.12.2'), true);
      assert.ok(s.basis.length >= 1 && s.limitations.length >= 1);
      assert.equal(s.derivedStatus, 'PENDING');
      assert.deepEqual(findForbiddenFieldsDeep(s, forbiddenGovernanceFields), []);
    }
    assert.equal(g1.suggestions.some((s) => s.suggestionType === 'HAZARD_CANDIDATE' && s.result.isNonBindingGuidelineReference === true), true, '应含指南参考候选');

    // Workspace readable by EVALUATOR and carries current knowledge release metadata.
    const wsRead = await getSuggestionWorkspace(prisma, reader.id, { planId: plan.id });
    assert.equal(wsRead.revision.id, draftId);
    assert.equal(wsRead.currentKnowledgeVersion, g1.currentKnowledgeVersion);
    assert.equal(wsRead.suggestions.every((s) => s.isKnowledgeStale === false), true);

    // 3. Decision semantics: REJECTED writes no draft fact; ACCEPTED and ACCEPTED_WITH_MODIFICATION write v3.suggestion facts.
    const sHaz = g1.suggestions.find((s) => s.suggestionType === 'HAZARD_CANDIDATE');
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: sHaz.suggestionId, body: { decision: 'REJECTED', reason: '' } }),
      (e) => e.status === 422 && e.code === 'REASON_REQUIRED',
    );
    await assert.rejects(
      decideSuggestion(prisma, author, { planId: plan.id, revisionId: draftId, suggestionId: sHaz.suggestionId, body: { decision: 'ACCEPTED', reviewerId: reader.id } }),
      (e) => e.status === 422 && e.code === 'FORBIDDEN_GOVERNANCE_FIELD',
    );

    const rejected = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: sHaz.suggestionId,
      body: { decision: 'REJECTED', reason: '企业现场证据不支持该候选', expectedLatestDecisionId: null },
    });
    assert.equal(rejected.draftApplication.appliesToDraft, false);
    assert.equal(await prisma.fieldFact.count({ where: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD } }), 0, '不采纳不得写入草稿');

    const accepted = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: sHaz.suggestionId,
      body: { decision: 'ACCEPTED', reason: '', expectedLatestDecisionId: rejected.decision.decisionId },
    });
    assert.equal(accepted.draftApplication.appliesToDraft, true);
    assert.equal(accepted.draftApplication.source, 'ORIGINAL_SUGGESTION');

    // Concurrent/stale optimistic lock -> 409 CONCURRENT_DECISION_CONFLICT, zero partial writes.
    await assert.rejects(
      decideSuggestion(prisma, author, {
        planId: plan.id, revisionId: draftId, suggestionId: sHaz.suggestionId,
        body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
      }),
      (e) => e.status === 409 && e.code === 'CONCURRENT_DECISION_CONFLICT',
    );

    const sCtrl = g1.suggestions.find((s) => s.suggestionType === 'CONTROL_RECOMMENDATION');
    const modifiedPayload = { ...sCtrl.result, enterpriseNote: '企业调整控制频率为每 2 小时' };
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: sCtrl.suggestionId,
      body: { decision: 'ACCEPTED_WITH_MODIFICATION', reason: '按本厂班次调整监控频次', modifiedContent: modifiedPayload, expectedLatestDecisionId: null },
    });
    const factCtrl = await prisma.fieldFact.findUniqueOrThrow({
      where: { revisionId_field_scope: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD, scope: sCtrl.suggestionId } },
    });
    assert.equal(JSON.parse(factCtrl.value).enterpriseNote, '企业调整控制频率为每 2 小时');
    assert.deepEqual(factCtrl.context.originalResult, sCtrl.result, '原建议 result 完整保留在上下文，不被修改');
    assert.deepEqual((await prisma.analysisSuggestion.findUniqueOrThrow({ where: { id: sCtrl.suggestionId } })).result, sCtrl.result);

    // 4. Re-analysis: fresh IDs, supersedes links, no decision inheritance, old decisions & old draft facts retained.
    const g2 = await generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: draftId, productId: prod.id });
    assert.equal(g2.supersededPreviousCount, g1.createdCount, '同一草稿整产品重分析应逐条替代上一轮建议');
    const activeG2 = g2.suggestions.filter((s) => !g2.suggestions.some((o) => o.supersedesSuggestionId === s.suggestionId));
    assert.equal(activeG2.length, g1.createdCount);
    assert.equal(activeG2.every((s) => s.derivedStatus === 'PENDING' && s.latestDecision === null), true, '新建议全部以 PENDING 开始、不继承旧决策');
    const supOfHaz = activeG2.find((s) => s.supersedesSuggestionId === sHaz.suggestionId);
    assert.ok(supOfHaz, '应有新建议通过 supersedesSuggestionId 指向上一轮危害候选建议');
    const oldHazRow = g2.suggestions.find((s) => s.suggestionId === sHaz.suggestionId);
    assert.equal(oldHazRow.derivedStatus, 'ACCEPTED', '旧建议上的企业决策作为历史保留');
    assert.ok(g2.draftFacts.some((f) => f.suggestionId === sHaz.suggestionId), '旧已采纳草稿项不被静默删除，待企业对新建议决策');

    // 5. isKnowledgeStale on persisted rows via listRevisionSuggestions DTO (insert an older version row directly).
    await createAnalysisSuggestions(prisma, {
      planId: plan.id, revisionId: draftId, generatedById: author.id,
      suggestions: [{
        suggestionId: `stale-${suffix}`, planId: plan.id, revisionId: draftId, entryMode: 'CREATE',
        scope: { type: 'PLAN', id: plan.id, label: '全计划' },
        suggestionType: 'HAZARD_CANDIDATE',
        inputFacts: { logicalKey: `STALE_TEST|${suffix}` }, result: { description: '旧知识版本建议' },
        rationale: '用于验证知识版本过期提示', basis: [{ sourceType: 'KNOWLEDGE_CARD', title: '测试知识卡' }],
        limitations: ['测试限制'], knowledgeVersion: 'KB-2026.11.1', ruleVersion: '3.0.0',
        generatedAt: new Date().toISOString(),
      }],
    });
    const rowsWithStale = await listRevisionSuggestions(prisma, reader.id, { planId: plan.id, revisionId: draftId });
    assert.equal(rowsWithStale.find((r) => r.suggestionId === `stale-${suffix}`).isKnowledgeStale, true, '旧 knowledgeVersion 的建议 isKnowledgeStale=true');

    // 6. Freeze protection: frozen revision cannot generate suggestions; default generate lands on next DRAFT and links cross-revision history.
    await freezePlanRevision(prisma, orgAdmin, { planId: plan.id, revisionId: draftId });
    await assert.rejects(
      generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: draftId, productId: prod.id }),
      (e) => e.status === 409 && e.code === 'REVISION_NOT_DRAFT',
    );
    const frozenList = await getSuggestionWorkspace(prisma, reader.id, { planId: plan.id, revisionId: draftId });
    assert.equal(frozenList.revision.isDraft, false);
    assert.ok(frozenList.revision.readOnlyReason);

    const g3 = await generateRevisionSuggestions(prisma, author, { planId: plan.id, productId: prod.id });
    assert.notEqual(g3.revision.id, draftId, '默认生成应落到冻结后新建的 DRAFT 修订而非旧冻结修订');
    assert.equal(g3.revision.isDraft, true);
    assert.ok(g3.suggestions.some((s) => s.supersedesSuggestionId === supOfHaz.suggestionId && supOfHaz.revisionId === draftId), '跨修订首次生成通过 supersedesSuggestionId 关联上一修订最新同键建议');
    assert.ok(g3.draftFacts.length >= 2, '上一版非 REJECTED 的 v3.suggestion 草稿项随冻结继承到新草稿');

    await prisma.organization.delete({ where: { id: org.id } });
    await assertZeroOrphans(plan.id, 'v3s2-cascade');
    await assertZeroOrphans(otherPlan.id, 'v3s2-other-cascade');
    orgId = null;
  } finally {
    if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, reader.id, outsider.id, orgAdmin.id] } } });
  }
});

test('V3 Stage 3：新建计划采纳项显式物化到危害草稿、幂等/人工保护/撤回、一致性概览与冻结恢复闭环', async () => {
  const { generateRevisionSuggestions } = require('../src/modules/plans/suggestionGeneration.service');
  const { decideSuggestion, V3_SUGGESTION_FACT_FIELD } = require('../src/modules/plans/suggestions.service');
  const { freezePlanRevision, resetDraftFromRevision } = require('../src/modules/plans/freeze.service');
  const { getDraftClosureOverview, materializeDraftSuggestions } = require('../src/modules/plans/draftClosure.service');

  const suffix = `v3s3-${Date.now()}`;
  const author = await prisma.user.create({ data: { email: `${suffix}-author@example.test`, passwordHash: 'x', name: '阶段3编制人' } });
  const orgAdmin = await prisma.user.create({ data: { email: `${suffix}-admin@example.test`, passwordHash: 'x' } });
  const reader = await prisma.user.create({ data: { email: `${suffix}-reader@example.test`, passwordHash: 'x' } });
  const outsider = await prisma.user.create({ data: { email: `${suffix}-out@example.test`, passwordHash: 'x' } });
  let orgId = null;

  try {
    const org = await prisma.organization.create({ data: { name: `${suffix}-org` } });
    orgId = org.id;
    const site = await prisma.site.create({ data: { organizationId: org.id, name: '加工一厂' } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: author.id, role: 'AUTHOR', siteId: site.id } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: orgAdmin.id, role: 'ORG_ADMIN', siteId: null } });
    await prisma.membership.create({ data: { organizationId: org.id, userId: reader.id, role: 'EVALUATOR', siteId: site.id } });

    const plan = await prisma.plan.create({
      data: {
        userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id,
        name: `${suffix}-CREATE-plan`, taskMode: 'CREATE',
        products: {
          create: [{
            name: '冷冻三文鱼排', order: 0, intendedUse: '熟制后食用', intendedConsumer: '一般人群', shelfLifeAndStorage: '冷冻 12 个月',
            ingredients: { create: [{ name: '三文鱼', isAllergen: true, allergenType: '鱼', order: 0 }] },
            processSteps: {
              create: [
                { name: '原料验收', order: 1 },
                { name: '金属检测', order: 2 },
              ],
            },
          }],
        },
        revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } },
      },
      include: { products: { include: { processSteps: true } }, revisions: true },
    });
    const prod = plan.products[0];
    const steps = [...prod.processSteps].sort((a, b) => a.order - b.order);
    const draftId = plan.revisions[0].id;
    const stepIds = new Set(steps.map((s) => s.id));

    const otherPlan = await prisma.plan.create({
      data: { userId: author.id, createdById: author.id, organizationId: org.id, siteId: site.id, name: `${suffix}-other`, revisions: { create: { revision: 1, createdById: author.id, status: 'DRAFT' } } },
      include: { revisions: true },
    });

    // 1. Initial overview: GET is read-only (no revision or hazard creation), clean DTO without governance columns.
    const initOv = await getDraftClosureOverview(prisma, reader.id, { planId: plan.id });
    assert.equal(initOv.viewMode, 'DRAFT');
    assert.equal(initOv.revision.id, draftId);
    assert.equal(initOv.draftFacts.length, 0);
    assert.equal(initOv.suggestions.length, 0);
    assert.equal(await prisma.planRevision.count({ where: { planId: plan.id } }), 1);
    const initOvJson = JSON.stringify(initOv);
    for (const banned of ['selfApproved', 'approvedAt', 'submittedById', 'reviewerId', 'approverId', 'approvalChain']) {
      assert.equal(initOvJson.includes(banned), false, `概览 DTO 不得包含 ${banned}`);
    }

    // 2. Permission & cross-plan boundaries.
    await assert.rejects(materializeDraftSuggestions(prisma, reader, { planId: plan.id }), (e) => e.status === 403);
    await assert.rejects(materializeDraftSuggestions(prisma, outsider, { planId: plan.id }), (e) => e.status === 404);
    await assert.rejects(getDraftClosureOverview(prisma, outsider.id, { planId: plan.id }), (e) => e.status === 404);
    await assert.rejects(
      materializeDraftSuggestions(prisma, author, { planId: plan.id, revisionId: otherPlan.revisions[0].id }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      getDraftClosureOverview(prisma, author.id, { planId: plan.id, revisionId: otherPlan.revisions[0].id }),
      (e) => e.status === 404,
    );

    // 3. Generate suggestions -> still zero Hazard rows from V3.
    const g1 = await generateRevisionSuggestions(prisma, author, { planId: plan.id, revisionId: draftId, productId: prod.id });
    assert.equal(g1.suggestions.every((s) => stepIds.has(s.result.targetStepId) || s.suggestionType !== 'HAZARD_CANDIDATE' || stepIds.has(s.result.targetStepId)), true);

    const hazCands = g1.suggestions.filter((s) => s.suggestionType === 'HAZARD_CANDIDATE' && s.result.targetStepId && s.result.candidateKey);
    const guideCand = hazCands.find((s) => s.result.isNonBindingGuidelineReference === true);
    assert.ok(guideCand, '水产品三文鱼计划应含指南参考候选');

    const trio = hazCands
      .filter((s) => s.result.isNonBindingGuidelineReference !== true)
      .map((hc) => ({
        hc,
        sig: g1.suggestions.find((s) => s.suggestionType === 'SIGNIFICANCE_ASSESSMENT' && s.result.candidateKey === hc.result.candidateKey && s.result.targetStepId === hc.result.targetStepId),
        ctrl: g1.suggestions.find((s) => s.suggestionType === 'CONTROL_RECOMMENDATION' && s.result.candidateKey === hc.result.candidateKey && s.result.targetStepId === hc.result.targetStepId),
      }))
      .find((x) => x.hc.suggestionId !== guideCand.suggestionId && x.sig && x.ctrl);
    assert.ok(trio, '应存在同时具备危害候选、显著性与控制建议的同概念候选组');

    const manualLinkCand = hazCands.find(
      (s) => s.suggestionId !== guideCand.suggestionId && s.suggestionId !== trio.hc.suggestionId && s.result.targetStepId,
    );
    assert.ok(manualLinkCand, '应有可测试人工已有危害关联的候选');
    const manualSig = g1.suggestions.find(
      (s) => s.suggestionType === 'SIGNIFICANCE_ASSESSMENT' && s.result.candidateKey === manualLinkCand.result.candidateKey && s.result.targetStepId === manualLinkCand.result.targetStepId,
    );

    const modHazCand = hazCands.find(
      (s) => ![guideCand.suggestionId, trio.hc.suggestionId, manualLinkCand.suggestionId].includes(s.suggestionId) && s.result.targetStepId,
    );
    assert.ok(modHazCand, '应有可用于修改后采纳测试的候选');

    // Pre-existing manual hazard with matching conceptKey and non-PENDING S/L, plus an unrelated manual hazard.
    const manualLinked = await prisma.hazard.create({
      data: {
        processStepId: manualLinkCand.result.targetStepId,
        type: manualLinkCand.result.hazardType,
        description: '人工先录危害描述（不得被系统覆盖）',
        originFacts: { conceptKey: manualLinkCand.result.candidateKey },
        severity: 'SEVERE', likelihood: 'POSSIBLE', significance: 'YES',
        requiresPreventiveControl: true, isLikelyToOccur: true, justification: '企业历史批次检测证据',
      },
    });
    const manualUnrelated = await prisma.hazard.create({
      data: { processStepId: steps[0].id, type: 'CHEMICAL', description: '人工独立化学危害记录', severity: 'MODERATE', likelihood: 'RARE' },
    });
    const baselineHazardCount = await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } });
    assert.equal(baselineHazardCount, 2);

    // 4. Adopt facts via decideSuggestion -> FieldFact written, Hazard count unchanged until explicit materialize.
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: trio.hc.suggestionId,
      body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
    });
    const sigDec = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: trio.sig.suggestionId,
      body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
    });
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: trio.ctrl.suggestionId,
      body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
    });
    const guideDec = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: guideCand.suggestionId,
      body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
    });
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: manualLinkCand.suggestionId,
      body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
    });
    if (manualSig) {
      await decideSuggestion(prisma, author, {
        planId: plan.id, revisionId: draftId, suggestionId: manualSig.suggestionId,
        body: { decision: 'ACCEPTED', expectedLatestDecisionId: null },
      });
    }
    const modDec = await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: modHazCand.suggestionId,
      body: {
        decision: 'ACCEPTED_WITH_MODIFICATION',
        reason: '按本厂原料实际形态修正危害描述',
        modifiedContent: { ...modHazCand.result, description: '企业修改后采纳的异物描述' },
        expectedLatestDecisionId: null,
      },
    });

    assert.equal(
      await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } }),
      baselineHazardCount,
      '仅做采纳决策不自动物化到 Hazard 表',
    );
    const preSyncOv = await getDraftClosureOverview(prisma, reader.id, { planId: plan.id });
    assert.equal(preSyncOv.consistency.syncState, 'NEEDS_SYNC');
    assert.ok(preSyncOv.consistency.issues.some((i) => i.code === 'UNSYNCED_ADOPTED_FACTS' && i.level === 'ACTION'));

    const decisionCountBefore = await prisma.enterpriseDecision.count({ where: { suggestion: { planId: plan.id } } });

    // 5. Explicit materialization.
    const m1 = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    assert.equal(m1.viewMode, 'DRAFT');
    assert.equal(m1.revision.id, draftId);
    assert.equal(m1.consistency.syncState, 'IN_SYNC', '物化完成后重算概览应为 IN_SYNC: ' + JSON.stringify({ items: m1.materializationPreview && m1.materializationPreview.items, summary: m1.materializationPreview && m1.materializationPreview.summary }));
    assert.equal(m1.materializationPreview.summary.pendingWriteCount, 0);
    assert.equal(m1.materialization.appliedCounts.dbCreatedHazardRows >= 3, true);
    assert.equal(
      await prisma.enterpriseDecision.count({ where: { suggestion: { planId: plan.id } } }),
      decisionCountBefore,
      '物化绝不新增或修改企业决策',
    );
    assert.equal(
      await prisma.fieldFactDecision.count({ where: { fact: { revisionId: draftId, field: V3_SUGGESTION_FACT_FIELD } } }),
      0,
      'V3 采纳项与物化均不写带 reviewerId 的 FieldFactDecision',
    );

    // Guide candidate S/L stays PENDING.
    const guideHazards = (await prisma.hazard.findMany({ where: { processStep: { product: { planId: plan.id } } } }))
      .filter((h) => h.originFacts && h.originFacts.v3 && h.originFacts.v3.hazardSources && h.originFacts.v3.hazardSources[guideCand.suggestionId]);
    assert.equal(guideHazards.length, 1);
    assert.equal(guideHazards[0].severity, 'PENDING');
    assert.equal(guideHazards[0].likelihood, 'PENDING');
    assert.equal(guideHazards[0].significance, 'PENDING');
    assert.equal(guideHazards[0].managementMode, 'AUTO');
    assert.equal(guideHazards[0].criticalLimit, null);
    assert.equal(guideHazards[0].originFacts.v3.isNonBindingGuidelineReference, true);

    // Trio hazard got S/L from sig suggestion and control name from control suggestion, managementMode still AUTO.
    const trioHazards = (await prisma.hazard.findMany({ where: { processStep: { product: { planId: plan.id } } } }))
      .filter((h) => h.originFacts && h.originFacts.v3 && h.originFacts.v3.hazardSources && h.originFacts.v3.hazardSources[trio.hc.suggestionId]);
    assert.equal(trioHazards.length, 1);
    assert.equal(trioHazards[0].severity, trio.sig.result.severity);
    assert.equal(trioHazards[0].likelihood, trio.sig.result.likelihood);
    assert.ok((trioHazards[0].controlMethod ?? '').includes(trio.ctrl.result.controlName));
    assert.equal(trioHazards[0].managementMode, 'AUTO');

    // Manual hazard linked without overwrite and without duplicate.
    const manualLinkedAfter = await prisma.hazard.findUniqueOrThrow({ where: { id: manualLinked.id } });
    assert.equal(manualLinkedAfter.description, '人工先录危害描述（不得被系统覆盖）');
    assert.equal(manualLinkedAfter.severity, 'SEVERE');
    assert.equal(manualLinkedAfter.significance, 'YES');
    assert.equal(manualLinkedAfter.justification, '企业历史批次检测证据');
    assert.ok(manualLinkedAfter.originFacts.v3.hazardSources[manualLinkCand.suggestionId]);
    assert.equal(
      await prisma.hazard.count({ where: { processStepId: manualLinkCand.result.targetStepId } }) >= 1,
      true,
    );
    // Modified content used; original suggestion result unchanged.
    assert.ok(
      await prisma.hazard.findFirst({
        where: { processStep: { product: { planId: plan.id } }, description: '企业修改后采纳的异物描述' },
      }),
    );
    assert.deepEqual(
      (await prisma.analysisSuggestion.findUniqueOrThrow({ where: { id: modHazCand.suggestionId } })).result,
      modHazCand.result,
    );
    const unrelatedAfter = await prisma.hazard.findUniqueOrThrow({ where: { id: manualUnrelated.id } });
    assert.equal(unrelatedAfter.originFacts, null);

    // 6. Idempotency: second sync performs zero DB row writes.
    const m2 = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    assert.deepEqual(m2.materialization.appliedCounts, {
      dbCreatedHazardRows: 0, dbUpdatedHazardRows: 0, dbDeletedHazardRows: 0,
    });

    // 7a. Reject pristine modified-candidate adoption -> fact becomes REJECTED, hazard removed only on explicit sync.
    const beforeRejectCount = await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } });
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: modHazCand.suggestionId,
      body: { decision: 'REJECTED', reason: '复核原料形态后决定不列入', expectedLatestDecisionId: modDec.decision.decisionId },
    });
    assert.ok(
      await prisma.hazard.findFirst({ where: { description: '企业修改后采纳的异物描述' } }),
      '拒绝决策本身不直接删 Hazard，需显式同步',
    );
    const afterRejectSync = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    assert.equal(
      await prisma.hazard.findFirst({ where: { description: '企业修改后采纳的异物描述' } }),
      null,
      '纯净无人工改动的物化行在同步时撤回',
    );
    assert.ok(afterRejectSync.materialization.appliedCounts.dbDeletedHazardRows >= 1);
    assert.ok(beforeRejectCount > await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } }));

    // 7b. Reject guide candidate AFTER user manually adds criticalLimit -> hazard kept and flagged for review.
    await prisma.hazard.update({ where: { id: guideHazards[0].id }, data: { criticalLimit: '人工补充关键限值 72℃' } });
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: guideCand.suggestionId,
      body: { decision: 'REJECTED', reason: '改为其他途径管控', expectedLatestDecisionId: guideDec.decision.decisionId },
    });
    const afterGuideReject = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    const guideKept = await prisma.hazard.findUniqueOrThrow({ where: { id: guideHazards[0].id } });
    assert.equal(guideKept.criticalLimit, '人工补充关键限值 72℃', '人工填写的关键限值绝不因撤回而删除');
    assert.equal(guideKept.originFacts.v3.hazardSources[guideCand.suggestionId], undefined);
    assert.ok(afterGuideReject.consistency.issues.some((i) => i.code === 'WITHDRAWN_HAZARD_KEPT'));
    assert.ok(guideKept.originFacts.v3.reviewNotes.length > 0);

    // Also reject trio.sig decisionId to confirm S/L is not silently wiped.
    await decideSuggestion(prisma, author, {
      planId: plan.id, revisionId: draftId, suggestionId: trio.sig.suggestionId,
      body: { decision: 'DEFERRED', reason: '待补充企业实测 S/L 数据后再确认', expectedLatestDecisionId: sigDec.decision.decisionId },
    });
    await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    const trioAfterSigDefer = await prisma.hazard.findUniqueOrThrow({ where: { id: trioHazards[0].id } });
    assert.equal(trioAfterSigDefer.severity, trio.sig.result.severity, 'S/L 建议后续暂缓不静默抹掉已写入 S/L');

    // 8. Freeze by orgAdmin -> snapshot holds hazards and v3.suggestion facts; old revision read-only; next draft inherits facts.
    const fr = await freezePlanRevision(prisma, orgAdmin, { planId: plan.id, revisionId: draftId });
    assert.equal(fr.frozenRevision.status, 'FROZEN');
    const frozenId = draftId;
    const nextDraftId = fr.nextDraftRevision.id;
    const hazardCountAtFreeze = await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } });

    await assert.rejects(
      materializeDraftSuggestions(prisma, author, { planId: plan.id, revisionId: frozenId }),
      (e) => e.status === 409 && e.code === 'REVISION_NOT_DRAFT',
    );
    await assert.rejects(
      materializeDraftSuggestions(prisma, reader, { planId: plan.id }),
      (e) => e.status === 403,
    );

    const frozenView = await getDraftClosureOverview(prisma, reader.id, { planId: plan.id, revisionId: frozenId });
    assert.equal(frozenView.viewMode, 'READONLY_REVISION');
    assert.equal(frozenView.materializationPreview, null);
    assert.equal(frozenView.consistency.syncState, 'READONLY');
    assert.equal(frozenView.snapshotSummary.hazardCount, hazardCountAtFreeze);
    assert.ok(frozenView.snapshotSummary.confirmedSuggestionFactCount >= 3);
    assert.equal(JSON.stringify(frozenView).includes('sodAudit'), false, '快照摘要 DTO 不暴露内部 SoD 审计字段');

    // Default workspace now resolves next DRAFT with carried CONFIRMED facts; materialization on it is idempotent via cross-revision lookup.
    const nextOv = await getDraftClosureOverview(prisma, reader.id, { planId: plan.id });
    assert.equal(nextOv.revision.id, nextDraftId);
    assert.ok(nextOv.draftFacts.filter((f) => f.status === 'CONFIRMED').length >= 3, 'CONFIRMED v3.suggestion 继承到新草稿');
    const mOnNext = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    assert.equal(mOnNext.revision.id, nextDraftId);
    assert.deepEqual(mOnNext.materialization.appliedCounts, {
      dbCreatedHazardRows: 0, dbUpdatedHazardRows: 0, dbDeletedHazardRows: 0,
    });

    // 9. Mutate current working child tables then resetDraftFromRevision from frozen snapshot -> restores hazards & facts; materialize stays idempotent.
    await prisma.hazard.create({
      data: { processStepId: steps[0].id, type: 'PHYSICAL', description: '快照后新增的临时危害' },
    });
    await prisma.hazard.update({ where: { id: trioHazards[0].id }, data: { controlMethod: '快照后人工临时改动' } });
    const restored = await resetDraftFromRevision(prisma, author, { planId: plan.id, sourceRevisionId: frozenId });
    assert.equal(restored.targetDraftRevisionId, nextDraftId);
    assert.equal(
      await prisma.hazard.count({ where: { description: '快照后新增的临时危害' } }),
      0,
      'reset-draft 从快照恢复产品/危害子表',
    );
    const afterResetCount = await prisma.hazard.count({ where: { processStep: { product: { planId: plan.id } } } });
    assert.equal(afterResetCount, hazardCountAtFreeze);
    const mAfterReset = await materializeDraftSuggestions(prisma, author, { planId: plan.id });
    assert.deepEqual(
      mAfterReset.materialization.appliedCounts,
      { dbCreatedHazardRows: 0, dbUpdatedHazardRows: 0, dbDeletedHazardRows: 0 },
      '从快照恢复的 Hazard 已含 originFacts.v3 与快照 FieldFact，同步立即幂等',
    );

    // 10. Cascade cleanup leaves zero orphans.
    await prisma.organization.delete({ where: { id: org.id } });
    await assertZeroOrphans(plan.id, 'v3s3-cascade');
    await assertZeroOrphans(otherPlan.id, 'v3s3-other-cascade');
    orgId = null;
  } finally {
    if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.user.deleteMany({ where: { id: { in: [author.id, orgAdmin.id, reader.id, outsider.id] } } });
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
