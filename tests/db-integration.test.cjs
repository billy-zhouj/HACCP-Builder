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
  ]);
  const counts = {
    products, ingredients, steps, hazards, vendors, sops, exports_, recallContacts,
    mockRecalls, team, sourceFiles, batches, anchors, reviews, stepMatches,
    candidates, facts, revisions, reanalyses, evidence, assessments,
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

    // SourceDocument belongs to Organization (shared reference), not Plan; parsedDocumentId on deleted batches is gone via batch cascade.
    assert.ok(await prisma.sourceDocument.findUnique({ where: { id: expired.doc.id } }), '组织级原件不随单一计划删除');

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

test.after(async () => {
  await prisma.$disconnect();
});
