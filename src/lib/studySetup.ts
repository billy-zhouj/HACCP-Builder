// Organization master data: production lines, product masters and product groups.
// Authorization is membership-based. Retains the StudySetupError contract (studyRoute.ts)
// and pure graph helper entry points after Phase 2B (B0) retired the parallel Study tree.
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

type MasterDataDb = Pick<
  PrismaClient,
  | "site"
  | "membership"
  | "productionLine"
  | "productMaster"
  | "productGroup"
>;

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

function unique(values: readonly string[]) {
  return [...new Set(values)];
}

async function organizationMemberships(db: MasterDataDb, userId: string, organizationId: string) {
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

async function requireReader(db: MasterDataDb, userId: string, organizationId: string) {
  const memberships = await organizationMemberships(db, userId, organizationId);
  if (!hasReadRole(memberships)) {
    throw new StudySetupError(403, "STUDY_READ_REQUIRED", "当前角色不能读取组织业务对象");
  }
  return memberships;
}

async function requireOrgWideCreator(db: MasterDataDb, userId: string, organizationId: string) {
  const memberships = await organizationMemberships(db, userId, organizationId);
  if (!memberships.some((membership) => PLAN_CREATE_ROLES.has(membership.role) && membership.siteId === null)) {
    throw new StudySetupError(403, "ORG_WIDE_CREATE_REQUIRED", "需要全组织范围的编制/管理权限");
  }
  return memberships;
}

async function requireSiteCreator(
  db: MasterDataDb,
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

async function organizationSiteIds(db: MasterDataDb, organizationId: string) {
  const sites = await db.site.findMany({
    where: { organizationId },
    select: { id: true },
  });
  return sites.map((site) => site.id);
}

async function readableSiteIds(
  db: MasterDataDb,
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

export async function createProductionLine(
  db: MasterDataDb,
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
  db: MasterDataDb,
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
  db: MasterDataDb,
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
  db: MasterDataDb,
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
  db: MasterDataDb,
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
  db: MasterDataDb,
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
