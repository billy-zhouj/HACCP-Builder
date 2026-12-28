import type { Prisma, PrismaClient } from "@prisma/client";

type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * Finds or creates a user's personal implicit organization space
 * (isPersonal=true, personalOwnerId=userId) with a default Site and an active
 * org-wide ORG_ADMIN membership (siteId=null). Idempotent.
 */
export async function ensurePersonalWorkspace(db: DbClient, userId: string, label?: string) {
  let organization = await db.organization.findUnique({ where: { personalOwnerId: userId } });
  if (!organization) {
    try {
      organization = await db.organization.create({
        data: {
          name: label?.trim() || "个人空间",
          isPersonal: true,
          personalOwnerId: userId,
          sodEnabled: true, // exempted via isPersonal; policy kept explicit for auditing
          sites: { create: { name: "默认场所" } },
          memberships: { create: { userId, role: "ORG_ADMIN", siteId: null } },
        },
      });
    } catch (err: any) {
      if (err?.code !== "P2002") throw err;
      organization = await db.organization.findUniqueOrThrow({ where: { personalOwnerId: userId } });
    }
  }

  let site = await db.site.findFirst({
    where: { organizationId: organization.id },
    orderBy: { createdAt: "asc" },
  });
  if (!site) {
    site = await db.site.create({ data: { organizationId: organization.id, name: "默认场所" } });
  }

  const now = new Date();
  const existingMembership = await db.membership.findFirst({
    where: { organizationId: organization.id, userId, role: "ORG_ADMIN", siteId: null },
  });
  if (!existingMembership) {
    await db.membership.create({
      data: { organizationId: organization.id, userId, role: "ORG_ADMIN", siteId: null, activeFrom: now, activeTo: null },
    });
  } else if (existingMembership.activeTo || existingMembership.activeFrom > now) {
    await db.membership.update({
      where: { id: existingMembership.id },
      data: { activeFrom: now, activeTo: null },
    });
  }

  return { organizationId: organization.id, siteId: site.id, organization, site };
}
