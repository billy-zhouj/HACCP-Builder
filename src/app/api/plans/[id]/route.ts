import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { getAccessiblePlan } from "@/modules/auth/access";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";
import { scopeSchema } from '@/domain/screening/screenContext';
import { parseFacilityProfile, parseFacilityProfilePartial } from "@/shared/safeJsonParse";
import { mergeHaccpPlanDocExtras, readHaccpPlanDocExtras } from "@/domain/plan/haccpPlanExtras";

export const GET = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  // SOP documents make up ~67% of this response (measured: 64.6KB of 96.1KB),
  // yet only the gmp / sops / recall / review-export pages need them. Return
  // them only when explicitly requested via ?include=sops, so the other nine
  // wizard pages fetch a much smaller payload on every navigation.
  const include = new URL(req.url).searchParams.get("include") ?? "";
  const includeSops = include.split(",").includes("sops");
  const screening=include.split(',').includes('screening');

  const accessible = await getAccessiblePlan(db, params.id, user.id);
  if (!accessible) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const plan = await db.plan.findUnique({
    where: { id: accessible.id },
    include: {
      products: {
        include: {
          processSteps: { include: { hazards: true }, orderBy: { order: "asc" } },
          ingredients: { orderBy: { order: "asc" } },
        },
        orderBy: { order: "asc" },
      },
      vendors: { orderBy: { order: "asc" } },
      ...(includeSops ? { sops: true } : {}),
      recallContacts: { orderBy: { order: "asc" } },
      mockRecallRecords: true,
      haccpTeamMembers: { orderBy: { order: "asc" } },
    },
    // relationJoins (preview): fetch the whole nested tree in ONE round trip
    // instead of one query per relation level (measured 11 → 1, identical data).
    relationLoadStrategy: "join",
  });
  if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const facilityProfile=parseFacilityProfile(plan.facilityProfile);
  const reports=screening ? await (await import('@/modules/screening/screeningService')).screenProductsWithPlanContext(plan.products, plan.id, plan.facilityProfile) : undefined;
  return NextResponse.json({
    ...plan, screening:reports,
    facilityProfile,
  });
});

export const PATCH = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  const owned = await getOwnedPlan(params.id, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string") data.name = body.name;
  if (typeof body.status === "string") data.status = body.status;
  if (body.facilityProfile && typeof body.facilityProfile === "object" && !Array.isArray(body.facilityProfile)) {
    if(body.facilityProfile.screeningScope!==undefined&&!scopeSchema.safeParse(body.facilityProfile.screeningScope).success) return NextResponse.json({error:'评价范围输入无效'},{status:400});
    // 合并而非整体覆盖：避免只更新部分字段的页面把 haccpPlanDoc（计划书文控/特性补充）等扩展键清掉。
    const prevRaw = parseFacilityProfilePartial(owned.facilityProfile) as Record<string, unknown>;
    const nextRaw = body.facilityProfile as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...prevRaw, ...nextRaw };
    if (nextRaw.haccpPlanDoc && typeof nextRaw.haccpPlanDoc === "object" && !Array.isArray(nextRaw.haccpPlanDoc)) {
      merged.haccpPlanDoc = mergeHaccpPlanDocExtras(
        readHaccpPlanDocExtras(owned.facilityProfile),
        nextRaw.haccpPlanDoc as Parameters<typeof mergeHaccpPlanDocExtras>[1],
      );
    }
    data.facilityProfile = JSON.stringify(merged);
  }

  const updated = await db.plan.update({ where: { id: owned.id }, data });
  return NextResponse.json({
    ...updated,
    facilityProfile: parseFacilityProfile(updated.facilityProfile),
  });
});

export const DELETE = apiHandler(async (_req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  const owned = await getOwnedPlan(params.id, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.plan.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
