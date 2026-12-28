// M1-1 business master data and study/revision scope.
//
// Organization membership remains the authorization source. Organization-level
// master data (products/groups) needs an organization-wide creator; production
// lines and studies are site-scoped. A rule maintainer cannot read enterprise
// scope data. Every operation validates referenced sites, products, groups and
// lines against the organization/site boundary before writing.
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  PLAN_ACCESS_ROLES,
  PLAN_CREATE_ROLES,
  listActiveMemberships,
  type ActiveMembership,
} from "@/modules/auth/access";

export class StudySetupError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StudySetupError";
  }
}

type StudyDb = Pick<
  PrismaClient,
  | "site"
  | "membership"
  | "productionLine"
  | "productMaster"
  | "productGroup"
  | "haccpStudy"
  | "studyRevision"
  | "studyFact"
  | "studyFactReview"
  | "studyFactSource"
  | "reviewSnapshot"
>;

const dateTime = z.string().datetime({ offset: true });

const lineSchema = z
  .object({
    siteId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    code: z.string().trim().max(100).optional(),
    description: z.string().trim().max(2_000).optional(),
  })
  .strict();

const productGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2_000).optional(),
  })
  .strict();

const productSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    code: z.string().trim().max(100).optional(),
    description: z.string().trim().max(2_000).optional(),
    groupIds: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
    lineIds: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  })
  .strict();

const scopeSchema = z
  .object({
    productId: z.string().trim().min(1).max(200).optional(),
    productGroupId: z.string().trim().min(1).max(200).optional(),
    productionLineId: z.string().trim().min(1).max(200).optional(),
    note: z.string().trim().max(1_000).optional(),
  })
  .strict();

const revisionFields = {
  purpose: z.string().trim().max(1_000).optional(),
  asOf: dateTime.optional(),
  periodFrom: dateTime.optional(),
  periodTo: dateTime.optional(),
  note: z.string().trim().max(2_000).optional(),
  scopes: z.array(scopeSchema).max(500).default([]),
};

const studySchema = z
  .object({
    siteId: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2_000).optional(),
    ...revisionFields,
  })
  .strict();

const revisionSchema = z.object(revisionFields).strict();

function parseInput<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".");
    throw new StudySetupError(
      422,
      "INVALID_STUDY_INPUT",
      (path ? `${path}: ` : "") + (issue?.message ?? "数据格式无效"),
    );
  }
  return parsed.data;
}

export function parseEvaluationPeriod(from?: string, to?: string) {
  const periodFrom = from ? new Date(from) : null;
  const periodTo = to ? new Date(to) : null;
  if (periodFrom && periodTo && periodTo.getTime() <= periodFrom.getTime()) {
    throw new StudySetupError(422, "INVALID_EVALUATION_PERIOD", "评价期间结束时间必须晚于开始时间");
  }
  return { periodFrom, periodTo };
}

function unique(values: readonly string[]) {
  return [...new Set(values)];
}

async function organizationMemberships(db: StudyDb, userId: string, organizationId: string) {
  const memberships = await listActiveMemberships(db, userId, organizationId);
  if (!memberships.length) {
    throw new StudySetupError(404, "ORGANIZATION_NOT_FOUND", "未找到该组织");
  }
  return memberships;
}

function hasReadRole(memberships: readonly ActiveMembership[]) {
  return memberships.some((membership) => PLAN_ACCESS_ROLES.has(membership.role));
}

function hasCreateRole(memberships: readonly ActiveMembership[]) {
  return memberships.some((membership) => PLAN_CREATE_ROLES.has(membership.role));
}

function coversSite(memberships: readonly ActiveMembership[], siteId: string) {
  return memberships.some(
    (membership) =>
      PLAN_CREATE_ROLES.has(membership.role) &&
      (membership.siteId === null || membership.siteId === siteId),
  );
}

function canReadMembership(memberships: readonly ActiveMembership[], siteId: string) {
  return memberships.some(
    (membership) =>
      PLAN_ACCESS_ROLES.has(membership.role) &&
      (membership.siteId === null || membership.siteId === siteId),
  );
}

async function requireReader(db: StudyDb, userId: string, organizationId: string) {
  const memberships = await organizationMemberships(db, userId, organizationId);
  if (!hasReadRole(memberships)) {
    throw new StudySetupError(403, "STUDY_READ_REQUIRED", "当前角色不能读取组织业务对象");
  }
  return memberships;
}

async function requireOrgWideCreator(db: StudyDb, userId: string, organizationId: string) {
  const memberships = await organizationMemberships(db, userId, organizationId);
  if (!memberships.some((membership) => PLAN_CREATE_ROLES.has(membership.role) && membership.siteId === null)) {
    throw new StudySetupError(403, "ORG_WIDE_CREATE_REQUIRED", "需要全组织范围的编制/管理权限");
  }
  return memberships;
}

async function requireSiteCreator(
  db: StudyDb,
  userId: string,
  organizationId: string,
  siteId: string,
) {
  const memberships = await organizationMemberships(db, userId, organizationId);
  if (!coversSite(memberships, siteId)) {
    throw new StudySetupError(403, "SITE_CREATE_REQUIRED", "当前授权不能在该场所创建对象");
  }
  const site = await db.site.findFirst({
    where: { id: siteId, organizationId },
    select: { id: true },
  });
  if (!site) throw new StudySetupError(404, "SITE_NOT_FOUND", "未找到该场所");
  return memberships;
}

async function requireStudyReader(db: StudyDb, userId: string, studyId: string) {
  const study = await db.haccpStudy.findUnique({
    where: { id: studyId },
    select: {
      id: true,
      organizationId: true,
      siteId: true,
      name: true,
      description: true,
      status: true,
      createdById: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!study) throw new StudySetupError(404, "STUDY_NOT_FOUND", "未找到该研究");
  const memberships = await listActiveMemberships(db, userId, study.organizationId);
  if (!canReadMembership(memberships, study.siteId)) {
    throw new StudySetupError(404, "STUDY_NOT_FOUND", "未找到该研究");
  }
  return { study, memberships };
}

async function requireStudyCreator(db: StudyDb, userId: string, studyId: string) {
  const { study, memberships } = await requireStudyReader(db, userId, studyId);
  if (!coversSite(memberships, study.siteId)) {
    throw new StudySetupError(403, "STUDY_CREATE_REQUIRED", "当前角色不能修改该研究");
  }
  return study;
}

async function organizationSiteIds(db: StudyDb, organizationId: string) {
  const sites = await db.site.findMany({
    where: { organizationId },
    select: { id: true },
  });
  return sites.map((site) => site.id);
}

async function readableSiteIds(
  db: StudyDb,
  organizationId: string,
  memberships: readonly ActiveMembership[],
) {
  if (memberships.some((membership) => PLAN_ACCESS_ROLES.has(membership.role) && membership.siteId === null)) {
    return organizationSiteIds(db, organizationId);
  }
  return unique(
    memberships
      .filter((membership) => PLAN_ACCESS_ROLES.has(membership.role) && membership.siteId)
      .map((membership) => membership.siteId!),
  );
}

async function normalizeScopes(
  db: StudyDb,
  organizationId: string,
  studySiteId: string,
  scopes: z.infer<typeof scopeSchema>[],
) {
  const seen = new Set<string>();
  const productIds = new Set<string>();
  const groupIds = new Set<string>();
  const lineIds = new Set<string>();

  for (const scope of scopes) {
    if (!scope.productId && !scope.productGroupId && !scope.productionLineId) {
      throw new StudySetupError(422, "EMPTY_STUDY_SCOPE", "每条研究范围至少需要产品或生产线");
    }
    const key = [scope.productId ?? "", scope.productGroupId ?? "", scope.productionLineId ?? ""].join("\u0000");
    if (seen.has(key)) {
      throw new StudySetupError(422, "DUPLICATE_STUDY_SCOPE", "研究范围存在重复项");
    }
    seen.add(key);
    if (scope.productId) productIds.add(scope.productId);
    if (scope.productGroupId) groupIds.add(scope.productGroupId);
    if (scope.productionLineId) lineIds.add(scope.productionLineId);
  }

  if (productIds.size) {
    const rows = await db.productMaster.findMany({
      where: { id: { in: [...productIds] }, organizationId },
      select: { id: true },
    });
    if (rows.length !== productIds.size) {
      throw new StudySetupError(404, "PRODUCT_NOT_FOUND", "研究范围中的产品不在当前组织");
    }
  }
  if (groupIds.size) {
    const rows = await db.productGroup.findMany({
      where: { id: { in: [...groupIds] }, organizationId },
      select: { id: true },
    });
    if (rows.length !== groupIds.size) {
      throw new StudySetupError(404, "PRODUCT_GROUP_NOT_FOUND", "研究范围中的产品组不在当前组织");
    }
  }
  if (lineIds.size) {
    const rows = await db.productionLine.findMany({
      where: { id: { in: [...lineIds] }, siteId: studySiteId },
      select: { id: true },
    });
    if (rows.length !== lineIds.size) {
      throw new StudySetupError(404, "PRODUCTION_LINE_NOT_FOUND", "研究范围中的生产线不在本研究场所");
    }
  }

  return scopes.map((scope) => ({
    ...(scope.productId ? { productId: scope.productId } : {}),
    ...(scope.productGroupId ? { productGroupId: scope.productGroupId } : {}),
    ...(scope.productionLineId ? { productionLineId: scope.productionLineId } : {}),
    ...(scope.note ? { note: scope.note } : {}),
  }));
}

const scopeInclude = {
  product: { select: { id: true, name: true } },
  productGroup: { select: { id: true, name: true } },
  productionLine: { select: { id: true, name: true, siteId: true } },
} as const;

export async function createProductionLine(
  db: StudyDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  const parsed = parseInput(lineSchema, input);
  await requireSiteCreator(db, userId, organizationId, parsed.siteId);
  return db.productionLine.create({
    data: {
      siteId: parsed.siteId,
      name: parsed.name,
      code: parsed.code ?? null,
      description: parsed.description ?? null,
    },
    include: { site: { select: { id: true, name: true } } },
  });
}

export async function listProductionLines(
  db: StudyDb,
  userId: string,
  organizationId: string,
) {
  const memberships = await requireReader(db, userId, organizationId);
  const siteIds = await readableSiteIds(db, organizationId, memberships);
  if (!siteIds.length) return [];
  return db.productionLine.findMany({
    where: { siteId: { in: siteIds } },
    include: { site: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function createProductGroup(
  db: StudyDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  const parsed = parseInput(productGroupSchema, input);
  await requireOrgWideCreator(db, userId, organizationId);
  return db.productGroup.create({
    data: {
      organizationId,
      name: parsed.name,
      description: parsed.description ?? null,
    },
  });
}

export async function listProductGroups(
  db: StudyDb,
  userId: string,
  organizationId: string,
) {
  await requireReader(db, userId, organizationId);
  return db.productGroup.findMany({
    where: { organizationId },
    include: { _count: { select: { members: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function createProductMaster(
  db: StudyDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  const parsed = parseInput(productSchema, input);
  await requireOrgWideCreator(db, userId, organizationId);
  const groupIds = unique(parsed.groupIds);
  const lineIds = unique(parsed.lineIds);

  if (groupIds.length) {
    const rows = await db.productGroup.findMany({
      where: { id: { in: groupIds }, organizationId },
      select: { id: true },
    });
    if (rows.length !== groupIds.length) {
      throw new StudySetupError(404, "PRODUCT_GROUP_NOT_FOUND", "部分产品组不在当前组织");
    }
  }
  if (lineIds.length) {
    const siteIds = await organizationSiteIds(db, organizationId);
    const rows = await db.productionLine.findMany({
      where: { id: { in: lineIds }, siteId: { in: siteIds } },
      select: { id: true },
    });
    if (rows.length !== lineIds.length) {
      throw new StudySetupError(404, "PRODUCTION_LINE_NOT_FOUND", "部分生产线不在当前组织");
    }
  }

  return db.productMaster.create({
    data: {
      organizationId,
      name: parsed.name,
      code: parsed.code ?? null,
      description: parsed.description ?? null,
      ...(groupIds.length
        ? { groupMembers: { create: groupIds.map((groupId) => ({ groupId })) } }
        : {}),
      ...(lineIds.length
        ? { lineLinks: { create: lineIds.map((lineId) => ({ lineId })) } }
        : {}),
    },
    include: {
      groupMembers: { include: { group: { select: { id: true, name: true } } } },
      lineLinks: { include: { line: { select: { id: true, name: true, siteId: true } } } },
    },
  });
}

export async function listProductMasters(
  db: StudyDb,
  userId: string,
  organizationId: string,
) {
  await requireReader(db, userId, organizationId);
  return db.productMaster.findMany({
    where: { organizationId },
    include: {
      groupMembers: { include: { group: { select: { id: true, name: true } } } },
      lineLinks: { include: { line: { select: { id: true, name: true, siteId: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function listStudies(
  db: StudyDb,
  userId: string,
  organizationId: string,
) {
  const memberships = await requireReader(db, userId, organizationId);
  const siteIds = await readableSiteIds(db, organizationId, memberships);
  if (!siteIds.length) return [];
  return db.haccpStudy.findMany({
    where: { organizationId, siteId: { in: siteIds } },
    include: {
      site: { select: { id: true, name: true } },
      revisions: {
        orderBy: { revision: "desc" },
        take: 1,
        select: {
          id: true,
          revision: true,
          status: true,
          purpose: true,
          asOf: true,
          periodFrom: true,
          periodTo: true,
          createdAt: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function createStudy(
  db: StudyDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  const parsed = parseInput(studySchema, input);
  await requireSiteCreator(db, userId, organizationId, parsed.siteId);
  const { periodFrom, periodTo } = parseEvaluationPeriod(parsed.periodFrom, parsed.periodTo);
  const scopes = await normalizeScopes(db, organizationId, parsed.siteId, parsed.scopes);
  const asOf = parsed.asOf ? new Date(parsed.asOf) : null;

  return db.haccpStudy.create({
    data: {
      organizationId,
      siteId: parsed.siteId,
      name: parsed.name,
      description: parsed.description ?? null,
      createdById: userId,
      revisions: {
        create: {
          revision: 1,
          createdById: userId,
          purpose: parsed.purpose ?? null,
          asOf,
          periodFrom,
          periodTo,
          note: parsed.note ?? null,
          ...(scopes.length ? { scopes: { create: scopes } } : {}),
        },
      },
    },
    include: {
      site: { select: { id: true, name: true } },
      revisions: {
        orderBy: { revision: "asc" },
        include: { scopes: { include: scopeInclude } },
      },
    },
  });
}

export async function getStudy(db: StudyDb, userId: string, studyId: string) {
  const { study } = await requireStudyReader(db, userId, studyId);
  return db.haccpStudy.findUnique({
    where: { id: study.id },
    include: {
      site: { select: { id: true, name: true } },
      revisions: {
        orderBy: { revision: "desc" },
        select: {
          id: true,
          revision: true,
          status: true,
          purpose: true,
          asOf: true,
          periodFrom: true,
          periodTo: true,
          createdAt: true,
          frozenAt: true,
          _count: { select: { scopes: true, files: true } },
        },
      },
    },
  });
}

export async function getWritableStudyRevision(
  db: StudyDb,
  userId: string,
  studyId: string,
  revisionRef: string,
) {
  const study = await requireStudyCreator(db, userId, studyId);
  if (study.status === "ARCHIVED") {
    throw new StudySetupError(409, "STUDY_ARCHIVED", "已归档的研究不能继续导入文件");
  }
  const revisionNumber = /^\d+$/.test(revisionRef) ? Number(revisionRef) : null;
  const revision = await db.studyRevision.findFirst({
    where: {
      studyId: study.id,
      ...(revisionNumber === null ? { id: revisionRef } : { revision: revisionNumber }),
    },
    select: { id: true, studyId: true, revision: true, status: true },
  });
  if (!revision) throw new StudySetupError(404, "STUDY_REVISION_NOT_FOUND", "未找到该研究修订");
  if (revision.status !== "DRAFT") {
    throw new StudySetupError(409, "STUDY_REVISION_WRITABLE_REQUIRED", "只有草稿修订可以继续导入文件");
  }
  return { study, revision };
}

export async function createStudyRevision(
  db: StudyDb,
  userId: string,
  studyId: string,
  input: unknown,
) {
  const study = await requireStudyCreator(db, userId, studyId);
  const parsed = parseInput(revisionSchema, input);
  const { periodFrom, periodTo } = parseEvaluationPeriod(parsed.periodFrom, parsed.periodTo);
  const scopes = await normalizeScopes(db, study.organizationId, study.siteId, parsed.scopes);
  const latest = await db.studyRevision.findFirst({
    where: { studyId: study.id },
    orderBy: { revision: "desc" },
    select: { id: true, revision: true },
  });
  const asOf = parsed.asOf ? new Date(parsed.asOf) : null;

  try {
    return await db.studyRevision.create({
    data: {
      studyId: study.id,
      revision: (latest?.revision ?? 0) + 1,
      parentId: latest?.id ?? null,
      createdById: userId,
      purpose: parsed.purpose ?? null,
      asOf,
      periodFrom,
      periodTo,
      note: parsed.note ?? null,
      ...(scopes.length ? { scopes: { create: scopes } } : {}),
    },
    include: { scopes: { include: scopeInclude } },
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      throw new StudySetupError(409, "STUDY_REVISION_CONFLICT", "研究修订号已被并发请求占用，请刷新后重试");
    }
    throw error;
  }
}

export async function listStudyRevisions(
  db: StudyDb,
  userId: string,
  studyId: string,
) {
  const { study } = await requireStudyReader(db, userId, studyId);
  return db.studyRevision.findMany({
    where: { studyId: study.id },
    orderBy: { revision: "desc" },
    include: { _count: { select: { scopes: true, files: true } } },
  });
}

// Call only inside the transaction that writes the revision's evidence.
export async function lockDraft(tx: Pick<PrismaClient, "$queryRaw">, id: string, code: string) {
  const rows = await tx.$queryRaw<{status: string}[]>`
    SELECT status FROM "StudyRevision" WHERE id = ${id} FOR UPDATE`;
  if (rows[0]?.status !== "DRAFT") throw new StudySetupError(409, code, "修订已冻结或不可写");
}

export async function getStudyRevision(
  db: StudyDb,
  userId: string,
  studyId: string,
  revisionRef: string,
) {
  const { study } = await requireStudyReader(db, userId, studyId);
  const revisionNumber = /^\d+$/.test(revisionRef) ? Number(revisionRef) : null;
  const revision = await db.studyRevision.findFirst({
    where: {
      studyId: study.id,
      ...(revisionNumber === null ? { id: revisionRef } : { revision: revisionNumber }),
    },
    include: {
      scopes: { include: scopeInclude },
      files: {
        include: {
          fileVersion: {
            include: {
              document: {
                select: { id: true, sha256: true, mimeType: true, byteSize: true },
              },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!revision) throw new StudySetupError(404, "STUDY_REVISION_NOT_FOUND", "未找到该研究修订");
  return revision;
}
