import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { db } from "@/lib/db";
import { computeRetentionExpiry } from "@/lib/entitlements";
import { organizationApiHandler } from "@/lib/organizationRoute";
import { listAccessiblePlanIds } from "@/lib/access";
import { resolvePlanCreateScope } from "@/lib/organizations";

export const GET = organizationApiHandler(async () => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  const planIds = await listAccessiblePlanIds(db, user.id);
  const plans = await db.plan.findMany({
    where: { id: { in: planIds } },
    orderBy: { updatedAt: "desc" },
    include: {
      organization: { select: { id: true, name: true } },
      site: { select: { id: true, name: true } },
    },
  });
  return NextResponse.json(plans);
});

export const POST = organizationApiHandler(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "未命名 HACCP 计划";
  const scope = await resolvePlanCreateScope(db, user.id, body);

  const plan = await db.plan.create({
    data: {
      userId: user.id,
      name,
      organizationId: scope.organizationId,
      siteId: scope.siteId,
      retentionExpiresAt: computeRetentionExpiry({ from: new Date(), user }),
      revisions: {
        create: { revision: 1, createdById: user.id, note: "初始版本" },
      },
    },
  });

  return NextResponse.json(plan, { status: 201 });
});
