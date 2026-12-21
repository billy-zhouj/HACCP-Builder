import test from "node:test";
import assert from "node:assert/strict";
import {
  createProductGroup,
  createProductMaster,
  createProductionLine,
  createStudy,
  createStudyRevision,
  getStudy,
  getStudyRevision,
  listProductGroups,
  listProductMasters,
  listProductionLines,
  listStudies,
  listStudyRevisions,
  StudySetupError,
} from "../src/lib/studySetup";

const day = 86_400_000;
const now = Date.now();
const past = new Date(now - day);
const future = new Date(now + day);

type State = {
  memberships: any[];
  sites: any[];
  lines: any[];
  groups: any[];
  products: any[];
  studies: any[];
  revisions: any[];
};

function makeState(): State {
  return {
    memberships: [
      {
        id: "msite",
        organizationId: "orgA",
        userId: "siteAuthor",
        siteId: "siteA1",
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
        createdAt: past,
      },
      {
        id: "morg",
        organizationId: "orgA",
        userId: "orgAuthor",
        siteId: null,
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
        createdAt: past,
      },
      {
        id: "mreview",
        organizationId: "orgA",
        userId: "reviewer",
        siteId: "siteA1",
        role: "REVIEWER",
        activeFrom: past,
        activeTo: future,
        createdAt: past,
      },
      {
        id: "mb",
        organizationId: "orgB",
        userId: "memberB",
        siteId: "siteB1",
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
        createdAt: past,
      },
      {
        id: "morgB",
        organizationId: "orgB",
        userId: "orgAuthorB",
        siteId: null,
        role: "AUTHOR",
        activeFrom: past,
        activeTo: future,
        createdAt: past,
      },
      {
        id: "mexpired",
        organizationId: "orgA",
        userId: "expired",
        siteId: "siteA1",
        role: "AUTHOR",
        activeFrom: new Date(now - 2 * day),
        activeTo: past,
        createdAt: past,
      },
    ],
    sites: [
      { id: "siteA1", organizationId: "orgA", name: "一车间" },
      { id: "siteA2", organizationId: "orgA", name: "二车间" },
      { id: "siteB1", organizationId: "orgB", name: "一车间" },
    ],
    lines: [],
    groups: [],
    products: [],
    studies: [],
    revisions: [],
  };
}

function makeDb(state: State) {
  let sequence = 0;
  const id = (prefix: string) => `${prefix}${++sequence}`;
  const siteOf = (siteId: string) => state.sites.find((site) => site.id === siteId);
  const lineOf = (lineId: string) => state.lines.find((line) => line.id === lineId);
  const groupOf = (groupId: string) => state.groups.find((group) => group.id === groupId);
  const productOf = (productId: string) => state.products.find((product) => product.id === productId);

  const matches = (row: any, where: any): boolean => {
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
  };

  const lineView = (line: any) => ({ ...line, site: siteOf(line.siteId) });
  const groupView = (group: any) => ({
    ...group,
    _count: { members: state.products.filter((product) => product.groupIds.includes(group.id)).length },
  });
  const productView = (product: any) => ({
    ...product,
    groupMembers: product.groupIds.map((groupId: string) => ({
      groupId,
      group: { id: groupId, name: groupOf(groupId)?.name },
    })),
    lineLinks: product.lineIds.map((lineId: string) => ({
      lineId,
      line: { id: lineId, name: lineOf(lineId)?.name, siteId: lineOf(lineId)?.siteId },
    })),
  });
  const scopeView = (scope: any) => ({
    ...scope,
    product: scope.productId
      ? { id: scope.productId, name: productOf(scope.productId)?.name }
      : null,
    productGroup: scope.productGroupId
      ? { id: scope.productGroupId, name: groupOf(scope.productGroupId)?.name }
      : null,
    productionLine: scope.productionLineId
      ? {
          id: scope.productionLineId,
          name: lineOf(scope.productionLineId)?.name,
          siteId: lineOf(scope.productionLineId)?.siteId,
        }
      : null,
  });
  const revisionView = (revision: any) => ({
    ...revision,
    scopes: revision.scopes.map(scopeView),
    files: [],
    _count: { scopes: revision.scopes.length, files: 0 },
  });
  const studyView = (study: any) => ({
    ...study,
    site: siteOf(study.siteId),
    revisions: state.revisions
      .filter((revision) => revision.studyId === study.id)
      .sort((a, b) => b.revision - a.revision)
      .map(revisionView),
  });

  function createRevisionForStudy(studyId: string, data: any) {
    const revision = {
      id: id("rev"),
      studyId,
      revision: data.revision,
      parentId: data.parentId ?? null,
      status: data.status ?? "DRAFT",
      purpose: data.purpose ?? null,
      asOf: data.asOf ?? null,
      periodFrom: data.periodFrom ?? null,
      periodTo: data.periodTo ?? null,
      note: data.note ?? null,
      createdById: data.createdById,
      createdAt: new Date(),
      frozenAt: null,
      scopes: [] as any[],
    };
    for (const scope of data.scopes?.create ?? []) {
      revision.scopes.push({
        id: id("scope"),
        studyRevisionId: revision.id,
        ...scope,
        createdAt: new Date(),
      });
    }
    state.revisions.push(revision);
    return revision;
  }

  return {
    membership: {
      findMany: async ({ where }: any) =>
        state.memberships.filter((membership) => matches(membership, where)),
    },
    site: {
      findFirst: async ({ where }: any) =>
        state.sites.find((site) => matches(site, where)) ?? null,
      findMany: async ({ where }: any) =>
        state.sites.filter((site) => matches(site, where)),
    },
    productionLine: {
      findMany: async ({ where }: any) =>
        state.lines.filter((line) => matches(line, where)).map(lineView),
      create: async ({ data }: any) => {
        const line = {
          id: id("line"),
          ...data,
          status: "ACTIVE",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.lines.push(line);
        return lineView(line);
      },
    },
    productGroup: {
      findMany: async ({ where }: any) =>
        state.groups.filter((group) => matches(group, where)).map(groupView),
      create: async ({ data }: any) => {
        const group = {
          id: id("group"),
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.groups.push(group);
        return groupView(group);
      },
    },
    productMaster: {
      findMany: async ({ where }: any) =>
        state.products.filter((product) => matches(product, where)).map(productView),
      create: async ({ data }: any) => {
        const product = {
          id: id("product"),
          organizationId: data.organizationId,
          name: data.name,
          code: data.code ?? null,
          description: data.description ?? null,
          status: "ACTIVE",
          createdAt: new Date(),
          updatedAt: new Date(),
          groupIds: (data.groupMembers?.create ?? []).map((row: any) => row.groupId),
          lineIds: (data.lineLinks?.create ?? []).map((row: any) => row.lineId),
        };
        state.products.push(product);
        return productView(product);
      },
    },
    haccpStudy: {
      findMany: async ({ where }: any) =>
        state.studies
          .filter((study) => matches(study, where))
          .map((study) => ({ ...studyView(study), revisions: studyView(study).revisions.slice(0, 1) })),
      findUnique: async ({ where }: any) => {
        const study = state.studies.find((row) => row.id === where.id);
        return study ? studyView(study) : null;
      },
      create: async ({ data }: any) => {
        const study = {
          id: id("study"),
          organizationId: data.organizationId,
          siteId: data.siteId,
          name: data.name,
          description: data.description ?? null,
          status: "DRAFT",
          createdById: data.createdById,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.studies.push(study);
        if (data.revisions?.create) createRevisionForStudy(study.id, data.revisions.create);
        return studyView(study);
      },
    },
    studyRevision: {
      findFirst: async ({ where, orderBy }: any) => {
        let rows = state.revisions.filter((revision) => matches(revision, where));
        if (orderBy?.revision === "desc") {
          rows = rows.slice().sort((a, b) => b.revision - a.revision);
        }
        return rows[0] ? revisionView(rows[0]) : null;
      },
      findMany: async ({ where, orderBy }: any) => {
        let rows = state.revisions.filter((revision) => matches(revision, where));
        if (orderBy?.revision === "desc") {
          rows = rows.slice().sort((a, b) => b.revision - a.revision);
        }
        return rows.map(revisionView);
      },
      create: async ({ data }: any) => {
        const revision = createRevisionForStudy(data.studyId, data);
        return revisionView(revision);
      },
    },
  } as any;
}

test("M1-1 业务对象按组织、场所、角色和有效期隔离", async () => {
  const state = makeState();
  const db = makeDb(state);

  await createProductionLine(db, "siteAuthor", "orgA", {
    siteId: "siteA1",
    name: "A1 生产线",
  });
  await assert.rejects(
    () =>
      createProductionLine(db, "siteAuthor", "orgA", {
        siteId: "siteA2",
        name: "越权生产线",
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  await assert.rejects(
    () =>
      createProductionLine(db, "memberB", "orgA", {
        siteId: "siteA1",
        name: "跨企业生产线",
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await createProductionLine(db, "orgAuthor", "orgA", {
    siteId: "siteA2",
    name: "A2 生产线",
  });
  await createProductionLine(db, "memberB", "orgB", {
    siteId: "siteB1",
    name: "B1 生产线",
  });

  assert.deepEqual(
    (await listProductionLines(db, "siteAuthor", "orgA")).map((line: any) => line.siteId),
    ["siteA1"],
  );
  assert.deepEqual(
    (await listProductionLines(db, "orgAuthor", "orgA")).map((line: any) => line.siteId).sort(),
    ["siteA1", "siteA2"],
  );
  assert.deepEqual(
    (await listProductionLines(db, "memberB", "orgB")).map((line: any) => line.siteId),
    ["siteB1"],
  );
  await assert.rejects(
    () => listProductionLines(db, "expired", "orgA"),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );

  await assert.rejects(
    () => createProductGroup(db, "siteAuthor", "orgA", { name: "越权产品组" }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  const group = await createProductGroup(db, "orgAuthor", "orgA", {
    name: "烘焙产品组",
  });
  await assert.rejects(
    () => createProductGroup(db, "memberB", "orgA", { name: "跨企业产品组" }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );

  const lineA1 = state.lines.find((line) => line.siteId === "siteA1");
  const lineB1 = state.lines.find((line) => line.siteId === "siteB1");
  const product = await createProductMaster(db, "orgAuthor", "orgA", {
    name: "吐司",
    groupIds: [group.id],
    lineIds: [lineA1.id],
  });
  assert.equal(product.groupMembers[0].group.id, group.id);
  assert.equal(product.lineLinks[0].line.id, lineA1.id);
  await assert.rejects(
    () =>
      createProductMaster(db, "orgAuthor", "orgA", {
        name: "跨组织生产线产品",
        lineIds: [lineB1.id],
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await assert.rejects(
    () =>
      createProductMaster(db, "siteAuthor", "orgA", {
        name: "越权产品",
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  await assert.rejects(
    () => listProductGroups(db, "memberB", "orgA"),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  assert.equal((await listProductGroups(db, "siteAuthor", "orgA")).length, 1);
  assert.equal((await listProductMasters(db, "siteAuthor", "orgA")).length, 1);

  const study = await createStudy(db, "siteAuthor", "orgA", {
    siteId: "siteA1",
    name: "吐司基础研究",
    description: "当前计划事实核对",
    scopes: [{ productId: product.id, productionLineId: lineA1.id }],
  });
  assert.equal(study.siteId, "siteA1");
  assert.equal(study.revisions[0].revision, 1);
  assert.equal(study.revisions[0].status, "DRAFT");
  await assert.rejects(
    () => createStudy(db, "siteAuthor", "orgA", { siteId: "siteA2", name: "越权研究" }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  await assert.rejects(
    () => createStudy(db, "memberB", "orgA", { siteId: "siteA1", name: "跨企业研究" }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await assert.rejects(
    () => createStudy(db, "reviewer", "orgA", { siteId: "siteA1", name: "复核人不能创建" }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );
  await createStudy(db, "orgAuthor", "orgA", { siteId: "siteA2", name: "A2 研究" });
  await createStudy(db, "memberB", "orgB", { siteId: "siteB1", name: "B 研究" });

  assert.deepEqual(
    (await listStudies(db, "siteAuthor", "orgA")).map((item: any) => item.siteId),
    ["siteA1"],
  );
  assert.deepEqual(
    (await listStudies(db, "orgAuthor", "orgA")).map((item: any) => item.siteId).sort(),
    ["siteA1", "siteA2"],
  );
  assert.deepEqual(
    (await listStudies(db, "memberB", "orgB")).map((item: any) => item.siteId),
    ["siteB1"],
  );
  assert.equal((await getStudy(db, "reviewer", study.id))!.id, study.id);
  await assert.rejects(
    () => getStudy(db, "memberB", study.id),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
});

test("M1-1 研究修订保存评价期间与范围，并按修订号追加", async () => {
  const state = makeState();
  const db = makeDb(state);
  const lineA1 = await createProductionLine(db, "orgAuthor", "orgA", {
    siteId: "siteA1",
    name: "A1 线",
  });
  const lineA2 = await createProductionLine(db, "orgAuthor", "orgA", {
    siteId: "siteA2",
    name: "A2 线",
  });
  const lineB1 = await createProductionLine(db, "memberB", "orgB", {
    siteId: "siteB1",
    name: "B1 线",
  });
  const group = await createProductGroup(db, "orgAuthor", "orgA", { name: "产品组" });
  const productA = await createProductMaster(db, "orgAuthor", "orgA", {
    name: "产品甲",
    groupIds: [group.id],
    lineIds: [lineA1.id],
  });
  const productA2 = await createProductMaster(db, "orgAuthor", "orgA", {
    name: "产品乙",
  });
  const productB = await createProductMaster(db, "orgAuthorB", "orgB", { name: "产品丙" });

  const study = await createStudy(db, "orgAuthor", "orgA", {
    siteId: "siteA1",
    name: "含期间的研究",
    purpose: "年度复审",
    asOf: "2026-12-21T00:00:00.000Z",
    periodFrom: "2026-01-01T00:00:00.000Z",
    periodTo: "2026-12-31T00:00:00.000Z",
    scopes: [
      { productId: productA.id, productionLineId: lineA1.id, note: "主线" },
      { productGroupId: group.id },
    ],
  });
  const revision1 = study.revisions.find((revision: any) => revision.revision === 1)!;
  assert.equal(revision1.status, "DRAFT");
  assert.equal(revision1.purpose, "年度复审");
  assert.equal(revision1.asOf!.toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(revision1.periodFrom!.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(revision1.periodTo!.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(revision1.scopes.length, 2);
  assert.equal(revision1.scopes[0].product!.id, productA.id);
  assert.equal(revision1.scopes[1].productGroup!.id, group.id);
  assert.equal(revision1.scopes[0].productionLineId, lineA1.id);

  await assert.rejects(
    () =>
      createStudyRevision(db, "orgAuthor", study.id, {
        periodFrom: "2026-12-31T00:00:00.000Z",
        periodTo: "2026-01-01T00:00:00.000Z",
        scopes: [{ productId: productA.id }],
      }),
    (error: unknown) => error instanceof StudySetupError && error.code === "INVALID_EVALUATION_PERIOD",
  );
  await assert.rejects(
    () => createStudyRevision(db, "orgAuthor", study.id, { scopes: [{ note: "空范围" }] }),
    (error: unknown) => error instanceof StudySetupError && error.code === "EMPTY_STUDY_SCOPE",
  );
  await assert.rejects(
    () =>
      createStudyRevision(db, "orgAuthor", study.id, {
        scopes: [{ productId: productB.id }],
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await assert.rejects(
    () =>
      createStudyRevision(db, "orgAuthor", study.id, {
        scopes: [{ productionLineId: lineA2.id }],
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await assert.rejects(
    () =>
      createStudyRevision(db, "orgAuthor", study.id, {
        scopes: [{ productionLineId: lineB1.id }],
      }),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );
  await assert.rejects(
    () =>
      createStudyRevision(db, "orgAuthor", study.id, {
        scopes: [{ productId: productA.id }, { productId: productA.id }],
      }),
    (error: unknown) => error instanceof StudySetupError && error.code === "DUPLICATE_STUDY_SCOPE",
  );
  await assert.rejects(
    () => createStudyRevision(db, "reviewer", study.id, { scopes: [{ productId: productA.id }] }),
    (error: unknown) => error instanceof StudySetupError && error.status === 403,
  );

  const revision2 = await createStudyRevision(db, "orgAuthor", study.id, {
    purpose: "计划变更复审",
    asOf: "2026-12-22T00:00:00.000Z",
    periodFrom: "2026-06-01T00:00:00.000Z",
    periodTo: "2026-12-31T00:00:00.000Z",
    note: "增加产品乙",
    scopes: [{ productId: productA2.id, productionLineId: lineA1.id }],
  });
  assert.equal(revision2.revision, 2);
  assert.equal(revision2.parentId, revision1.id);
  assert.equal(revision2.status, "DRAFT");
  assert.equal(revision2.scopes.length, 1);
  assert.equal(revision2.scopes[0].product!.id, productA2.id);
  assert.equal(revision2.scopes[0].productionLine!.id, lineA1.id);

  const byNumber = await getStudyRevision(db, "orgAuthor", study.id, "2");
  const byId = await getStudyRevision(db, "orgAuthor", study.id, revision2.id);
  assert.equal(byNumber.id, revision2.id);
  assert.equal(byId.id, revision2.id);
  assert.equal((await listStudyRevisions(db, "orgAuthor", study.id)).map((r: any) => r.revision)[0], 2);
  assert.equal((await getStudy(db, "orgAuthor", study.id))!.revisions[0].revision, 2);
  await assert.rejects(
    () => getStudyRevision(db, "memberB", study.id, "2"),
    (error: unknown) => error instanceof StudySetupError && error.status === 404,
  );

  // Versioning is append-only: the first revision and master records stay unchanged.
  assert.equal(revision1.scopes.length, 2);
  assert.equal(state.products.find((item) => item.id === productA.id)?.name, "产品甲");
  assert.equal(state.lines.find((item) => item.id === lineA1.id)?.name, "A1 线");
});
