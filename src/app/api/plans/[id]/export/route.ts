import { NextResponse } from "next/server";
import { getCurrentUser } from "@/infra/session";
import { getAccessiblePlan } from "@/modules/auth/access";
import { db } from "@/infra/db";
import { buildPlanDocx } from "@/modules/export/legacyDocx";
import { buildHaccpPlanDocx } from "@/modules/export/planDocx";
import { apiHandler } from "@/infra/apiHandler";
import { parseFacilityProfilePartial } from "@/shared/safeJsonParse";

// Size guard for DOCX export. buildPlanDocx holds the entire document tree
// (one Paragraph/TableCell object per hazard, rendered across three worksheet
// tables) in memory and blocks the event loop while serializing. A plan with
// many hazards can exhaust a 512MB serverless instance or stall the event
// loop for seconds. Measured: ~1800 hazards ≈ ~2s and high peak heap. Reject
// pathological sizes before generation instead of crashing mid-export.
// Tunable via env (lower it on small instances).
const MAX_EXPORT_HAZARDS = Math.max(50, Number(process.env.MAX_EXPORT_HAZARDS ?? 1500));

function attachmentHeader(utf8Name: string, asciiFallback: string): string {
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}

export const GET = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });

  const accessible = await getAccessiblePlan(db, params.id, user.id);
  if (!accessible) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const plan = await db.plan.findUnique({
    where: { id: accessible.id },
    include: {
      products: {
        include: {
          processSteps: { include: { hazards: true }, orderBy: { order: "asc" } },
          ingredients: { include: { supplierVendor: true }, orderBy: { order: "asc" } },
        },
        orderBy: { order: "asc" },
      },
      vendors: { orderBy: { order: "asc" } },
      sops: true,
      recallContacts: { orderBy: { order: "asc" } },
      mockRecallRecords: true,
      haccpTeamMembers: { orderBy: { order: "asc" } },
    },
    // relationJoins (preview): fetch the whole nested tree in ONE round trip
    // instead of one query per relation level (measured 11 → 1, identical data).
    relationLoadStrategy: "join",
  });
  if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });


  // Scale guard: count hazards (the dominant driver of docx object churn) and
  // refuse to generate for plans that would likely OOM / stall the event loop.
  const totalHazards = plan.products.reduce(
    (n, p) => n + p.processSteps.reduce((m, s) => m + s.hazards.length, 0),
    0
  );
  const expandedRows = plan.products.reduce((n,p)=>n+p.processSteps.reduce((m,s)=>m+s.hazards.reduce((sum,h)=>sum+Math.max(1,Array.isArray(h.monitoringTasks)?h.monitoringTasks.length:0),0),0),0);
  if (expandedRows > MAX_EXPORT_HAZARDS && totalHazards <= MAX_EXPORT_HAZARDS) {
    return NextResponse.json({error:`按监控活动展开共 ${expandedRows} 行，超过单次容量 ${MAX_EXPORT_HAZARDS} 行。请按产品拆分导出。`}, {status:413});
  }
  if (totalHazards > MAX_EXPORT_HAZARDS) {
    return NextResponse.json(
      {
        error: `该计划包含 ${totalHazards} 条危害记录，超过单次导出上限 ${MAX_EXPORT_HAZARDS} 条。为避免导出超时或内存溢出，请将计划按产品拆分为多个较小的计划后再导出，或联系客服协助。`,
        totalHazards,
        limit: MAX_EXPORT_HAZARDS,
      },
      { status: 413 }
    );
  }

  const kind = new URL(req.url).searchParams.get("kind");
  const isLegacy = kind === "legacy";
  const buffer = isLegacy ? await buildPlanDocx(plan) : await buildHaccpPlanDocx(plan);
  await db.planExport.create({ data: { planId: plan.id, format: "docx" } });

  const facilityName = parseFacilityProfilePartial(plan.facilityProfile).facilityName?.trim() || "";
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, "").slice(0, 80);
  const utf8Name = isLegacy
    ? `${clean(plan.name)}（旧版全量合订）.docx`
    : `${clean(facilityName)}危害控制计划.docx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": attachmentHeader(utf8Name, isLegacy ? "haccp-plan-legacy.docx" : "haccp-plan.docx"),
    },
  });
});
