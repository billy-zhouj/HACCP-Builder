import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedPlan } from "@/infra/session";
import { db } from "@/infra/db";
import { getTemplate } from "@/domain/sop/sopTemplates";
import { EMPTY_FACILITY_PROFILE, type FacilityProfile } from "@/types";
import { apiHandler } from "@/infra/apiHandler";
import { parseFacilityProfile } from "@/shared/safeJsonParse";

export const POST = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const plan = await getOwnedPlan(params.id, user.id);
  if (!plan) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const templateKey = body.templateKey as string | undefined;
  const template = templateKey ? getTemplate(templateKey) : undefined;
  if (!template) return NextResponse.json({ error: "未知模板" }, { status: 400 });

  // Idempotent per plan + templateKey: prevents duplicate docs from double clicks
  // or batch suite generation ("成套生成剩余") colliding with manual clicks.
  const existing = await db.sop.findFirst({
    where: { planId: plan.id, templateKey: template.key },
    orderBy: { createdAt: "asc" },
  });
  if (existing) {
    return NextResponse.json({ ...existing, alreadyExists: true }, { status: 200 });
  }

  const facility: FacilityProfile = parseFacilityProfile(plan.facilityProfile) ?? EMPTY_FACILITY_PROFILE;

  const [products, vendors, recallContacts, mockRecalls, haccpTeam] = await Promise.all([
    db.product.findMany({ where: { planId: plan.id }, orderBy: { order: "asc" }, include: { ingredients: { orderBy: { order: "asc" } } } }),
    db.vendor.findMany({ where: { planId: plan.id }, orderBy: { order: "asc" } }),
    db.recallContact.findMany({ where: { planId: plan.id }, orderBy: { order: "asc" } }),
    db.mockRecallRecord.findMany({ where: { planId: plan.id } }),
    db.haccpTeamMember.findMany({ where: { planId: plan.id }, orderBy: { order: "asc" } }),
  ]);

  const content = template.render({
    facility,
    products: products.map((p) => ({ id: p.id, name: p.name })),
    vendors,
    recallContacts,
    mockRecalls: mockRecalls.map((r) => ({ ...r, performedAt: r.performedAt.toISOString() })),
    haccpTeam,
    productFormulations: products.map((p) => ({
      productId: p.id,
      productName: p.name,
      ingredients: p.ingredients,
    })),
  });

  const sop = await db.sop.create({
    data: { planId: plan.id, templateKey: template.key, title: template.title, content },
  });

  return NextResponse.json(sop, { status: 201 });
});
