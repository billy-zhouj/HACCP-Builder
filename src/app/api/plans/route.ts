import { NextResponse } from "next/server";
import { getCurrentUser } from "@/infra/session";
import { db } from "@/infra/db";
import { computeRetentionExpiry } from "@/modules/plans/entitlements";
import { organizationApiHandler } from "@/modules/auth/organizationRoute";
import { getAccessiblePlan, listAccessiblePlanIds } from "@/modules/auth/access";
import {taskInput} from '@/domain/plan/planIntent';
import { resolvePlanCreateScope } from "@/modules/auth/organizations";
import { ensurePersonalWorkspace } from "@/modules/organizations/personalSpace";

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

  const body = await req.json().catch(() => null);
  const task=body && typeof body==='object' && !Array.isArray(body) ? taskInput(body.mode,body.baselineId) : null;
  if(!task)return NextResponse.json({error:'任务或基准无效'},{status:400});
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "未命名 HACCP 计划";
  const scope = await resolvePlanCreateScope(db, user.id, body);

  const baseline=task.base?await getAccessiblePlan(db,task.base,user.id):null;
  if(task.base && (!baseline || baseline.organizationId!==scope.organizationId || baseline.siteId!==scope.siteId || (baseline.taskMode && baseline.taskMode!=='CREATE')))
    return NextResponse.json({error:'请选择同一归属和场所下可访问的原计划'},{status:422});
  // Phase 2A: every new Plan belongs to an Organization + Site (personal workspace when no org given),
  // dual-writes userId and createdById, and gets its single DRAFT revision atomically.
  const personal = scope.organizationId ? null : await ensurePersonalWorkspace(db, user.id, user.name || "个人空间");
  const organizationId = scope.organizationId ?? personal!.organizationId;
  const siteId = scope.siteId ?? personal?.siteId ?? null;
  const plan = await db.plan.create({
    data: {
      taskMode:task.mode,baselineId:baseline?.id,baselineAt:baseline?.updatedAt,
      userId: user.id,
      createdById: user.id,
      name,
      organizationId,
      siteId,
      retentionExpiresAt: computeRetentionExpiry({ from: new Date(), user }),
      revisions: {
        create: { revision: 1, createdById: user.id, note: "初始版本", purpose: "INITIAL" },
      },
    },
  });

  return NextResponse.json(plan, { status: 201 });
});
