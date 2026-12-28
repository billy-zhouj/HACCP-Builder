// Organization/site/membership management and plan-creation scope checks.
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  ORGANIZATION_ROLES,
  ORG_ADMIN_ROLES,
  PLAN_ACCESS_ROLES,
  PLAN_CREATE_ROLES,
  listActiveMemberships,
} from "@/modules/auth/access";

export class OrganizationError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OrganizationError";
  }
}

type OrganizationDb = Pick<
  PrismaClient,
  "organization" | "site" | "membership" | "user"
>;

const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    siteName: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

const createSiteSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
  })
  .strict();

const addMemberSchema = z
  .object({
    email: z.string().trim().email().max(320),
    role: z.enum(ORGANIZATION_ROLES),
    siteId: z.string().trim().min(1).max(200).optional(),
    activeFrom: z.string().datetime({ offset: true }).optional(),
    activeTo: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

const planScopeSchema = z
  .object({
    organizationId: z.string().trim().min(1).max(200).nullish(),
    siteId: z.string().trim().min(1).max(200).nullish(),
  })
  .passthrough();

function parseInput<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".");
    throw new OrganizationError(
      422,
      "INVALID_ORGANIZATION_INPUT",
      (path ? `${path}: ` : "") + (issue?.message ?? "数据格式无效"),
    );
  }
  return parsed.data;
}

async function requireOrgAdmin(
  db: OrganizationDb,
  userId: string,
  organizationId: string,
) {
  const memberships = await listActiveMemberships(db, userId, organizationId);
  if (!memberships.length) {
    throw new OrganizationError(404, "ORGANIZATION_NOT_FOUND", "未找到该组织");
  }
  if (!memberships.some((membership) => ORG_ADMIN_ROLES.has(membership.role) && membership.siteId === null)) {
    throw new OrganizationError(403, "ORG_ADMIN_REQUIRED", "需要全组织范围的管理员权限");
  }
  return memberships;
}

export async function createOrganization(db: OrganizationDb, userId: string, input: unknown) {
  const parsed = parseInput(createOrganizationSchema, input);
  const organization = await db.organization.create({
    data: {
      name: parsed.name,
      sites: parsed.siteName ? { create: { name: parsed.siteName } } : undefined,
      memberships: { create: { userId, role: "ORG_ADMIN", siteId: null } },
    },
    include: { sites: { orderBy: { createdAt: "asc" } } },
  });
  return organization;
}

export async function listUserOrganizations(db: OrganizationDb, userId: string) {
  const memberships = await listActiveMemberships(db, userId);
  const organizationIds = [...new Set(memberships.map((membership) => membership.organizationId))];
  if (!organizationIds.length) return [];
  const now = new Date();
  return db.organization.findMany({
    where: { id: { in: organizationIds } },
    include: {
      sites: { orderBy: { createdAt: "asc" } },
      memberships: {
        where: {
          userId,
          activeFrom: { lte: now },
          OR: [{ activeTo: null }, { activeTo: { gt: now } }],
        },
        select: {
          id: true,
          role: true,
          siteId: true,
          activeFrom: true,
          activeTo: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });
}

export async function createSite(
  db: OrganizationDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  await requireOrgAdmin(db, userId, organizationId);
  const parsed = parseInput(createSiteSchema, input);
  return db.site.create({
    data: { organizationId, name: parsed.name },
  });
}

export async function listOrganizationSites(
  db: OrganizationDb,
  userId: string,
  organizationId: string,
) {
  const active = await listActiveMemberships(db, userId, organizationId);
  if (!active.length) {
    throw new OrganizationError(404, "ORGANIZATION_NOT_FOUND", "未找到该组织");
  }
  const readable = active.filter((membership) => PLAN_ACCESS_ROLES.has(membership.role));
  if (!readable.length) {
    throw new OrganizationError(403, "PLAN_ACCESS_REQUIRED", "当前角色不能查看组织场所");
  }
  const allSites = readable.some((membership) => membership.siteId === null);
  const siteIds = [
    ...new Set(
      readable
        .map((membership) => membership.siteId)
        .filter((siteId): siteId is string => Boolean(siteId)),
    ),
  ];
  return db.site.findMany({
    where: {
      organizationId,
      ...(allSites ? {} : { id: { in: siteIds } }),
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function addOrganizationMember(
  db: OrganizationDb,
  userId: string,
  organizationId: string,
  input: unknown,
) {
  await requireOrgAdmin(db, userId, organizationId);
  const parsed = parseInput(addMemberSchema, input);
  if (parsed.role === "ORG_ADMIN" && parsed.siteId) {
    throw new OrganizationError(422, "ORG_ADMIN_MUST_BE_ORG_WIDE", "组织管理员必须是全组织范围");
  }
  const member = await db.user.findUnique({
    where: { email: parsed.email.toLowerCase() },
    select: { id: true },
  });
  if (!member) throw new OrganizationError(404, "USER_NOT_FOUND", "未找到该邮箱账号");

  if (parsed.siteId) {
    const site = await db.site.findFirst({
      where: { id: parsed.siteId, organizationId },
      select: { id: true },
    });
    if (!site) throw new OrganizationError(404, "SITE_NOT_FOUND", "未找到该场所");
  }

  const activeFrom = parsed.activeFrom ? new Date(parsed.activeFrom) : new Date();
  const activeTo = parsed.activeTo ? new Date(parsed.activeTo) : null;
  if (activeTo && activeTo.getTime() <= activeFrom.getTime()) {
    throw new OrganizationError(422, "INVALID_ACTIVE_INTERVAL", "授权结束时间必须晚于开始时间");
  }

  const existing = await db.membership.findFirst({
    where: {
      organizationId,
      userId: member.id,
      role: parsed.role,
      siteId: parsed.siteId ?? null,
      activeFrom: { lte: new Date() },
      OR: [{ activeTo: null }, { activeTo: { gt: new Date() } }],
    },
    include: {
      user: { select: { id: true, email: true, name: true } },
      site: { select: { id: true, name: true } },
    },
  });
  if (existing) {
    return { reused: true, membership: existing };
  }

  const membership = await db.membership.create({
    data: {
      organizationId,
      userId: member.id,
      role: parsed.role,
      siteId: parsed.siteId ?? null,
      activeFrom,
      activeTo,
    },
    include: {
      user: { select: { id: true, email: true, name: true } },
      site: { select: { id: true, name: true } },
    },
  });
  return { reused: false, membership };
}

export async function listOrganizationMembers(
  db: OrganizationDb,
  userId: string,
  organizationId: string,
) {
  await requireOrgAdmin(db, userId, organizationId);
  return db.membership.findMany({
    where: { organizationId },
    include: {
      user: { select: { id: true, email: true, name: true } },
      site: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Returns the organization/site fields for a new plan, or nulls for a legacy
 * personal plan. An organization plan is created only when the caller is an
 * active organization admin or author within the requested site scope.
 */
export async function resolvePlanCreateScope(
  db: OrganizationDb,
  userId: string,
  input: unknown,
) {
  const parsed = parseInput(planScopeSchema, input);
  const organizationId = parsed.organizationId ?? null;
  const siteId = parsed.siteId ?? null;
  if (!organizationId) {
    if (siteId) {
      throw new OrganizationError(422, "SITE_REQUIRES_ORGANIZATION", "场所必须属于某个组织");
    }
    return { organizationId: null, siteId: null };
  }

  const memberships = await listActiveMemberships(db, userId, organizationId);
  if (!memberships.length) {
    throw new OrganizationError(404, "ORGANIZATION_NOT_FOUND", "未找到该组织");
  }
  const creators = memberships.filter((membership) => PLAN_CREATE_ROLES.has(membership.role));
  if (!creators.length) {
    throw new OrganizationError(403, "PLAN_CREATE_REQUIRED", "当前角色不能在该组织新建计划");
  }
  if (siteId) {
    const site = await db.site.findFirst({
      where: { id: siteId, organizationId },
      select: { id: true },
    });
    if (!site) throw new OrganizationError(404, "SITE_NOT_FOUND", "未找到该场所");
    if (!creators.some((membership) => membership.siteId === null || membership.siteId === siteId)) {
      throw new OrganizationError(403, "SITE_SCOPE_REQUIRED", "当前授权不包含该场所");
    }
    return { organizationId, siteId };
  }
  if (!creators.some((membership) => membership.siteId === null)) {
    throw new OrganizationError(422, "SITE_SCOPE_REQUIRED", "请选择有权限的场所");
  }
  return { organizationId, siteId: null };
}
