import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/infra/db';
import { getCurrentUser } from '@/infra/session';
import { apiHandler } from '@/infra/apiHandler';
import {
  getAccessiblePlan, listActiveMemberships, membershipAllowsPlan, PLAN_CREATE_ROLES,
} from '@/modules/auth/access';
import { buildPrefill, type Candidate, type FacilityKey, type ProductKey } from '@/modules/professional/facts/prefill';

type Params = { params: { id: string } };
const applySchema = z.object({ apply: z.literal(true), includeSteps: z.boolean().optional(), includeIngredients: z.boolean().optional() });

async function context(req: Request, id: string) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: '请登录' }, { status: 401 });
  const plan = await getAccessiblePlan(db, id, user.id);
  if (!plan) return NextResponse.json({ error: '未找到计划' }, { status: 404 });
  const mode = plan.taskMode ?? 'CREATE';
  if (mode !== 'CREATE') return NextResponse.json({ error: '仅新建计划支持提取信息预填' }, { status: 403 });
  const writable = plan.userId === user.id || !!plan.organizationId &&
    (await listActiveMemberships(db, user.id, plan.organizationId)).some((m) => PLAN_CREATE_ROLES.has(m.role) && membershipAllowsPlan(m, plan));
  if (!writable) return NextResponse.json({ error: '仅可查看' }, { status: 403 });
  const scope = { tenant: plan.organizationId || plan.userId, enterprise: plan.organizationId || id, plan: id };
  const rows = await db.planEvidence.findMany({ where: { planId: id }, orderBy: { revision: 'desc' }, include: { decisions: true } });
  const seen = new Set<string>();
  const inputs = rows.filter((r) => {
    const current = !seen.has(r.series);
    seen.add(r.series);
    return current && r.productId === null;
  }).map((r) => {
    const payload = r.payload as unknown as { batch: { claims: Array<{ locator: string }> }; professional?: { items: unknown[] } } | null;
    const allClaims = payload?.batch?.claims || [];
    const excluded = r.decisions.filter((d) => d.decision === 'dismiss').map((d) => allClaims[d.position]?.locator).filter((x): x is string => !!x);
    const excludedSet = new Set(excluded);
    const claims = allClaims.filter((c) => !excludedSet.has(c.locator));
    return {
      id: r.id, planId: r.planId, excluded: [...excludedSet], series: r.series, revision: r.revision,
      productId: r.productId, current: true, eligible: true,
      payload: { ...payload, batch: { ...(payload?.batch || {}), claims }, professional: payload?.professional },
    };
  });
  void req;
  return { plan, scope, inputs, candidates: buildPrefill(inputs as never, scope) };
}

export const GET = apiHandler(async (req: Request, { params }: Params) => {
  const ctx = await context(req, params.id);
  if (ctx instanceof Response) return ctx;
  const [products, steps, ingredients] = await Promise.all([
    db.product.findMany({ where: { planId: params.id } }),
    db.processStep.count({ where: { product: { planId: params.id } } }),
    db.ingredient.count({ where: { product: { planId: params.id } } }),
  ]);
  return NextResponse.json({
    ...ctx.candidates,
    existing: { products: products.length, steps, ingredients, facility: ctx.plan.facilityProfile },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
});

export const POST = apiHandler(async (req: Request, { params }: Params) => {
  const parsed = applySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: '预填请求无效' }, { status: 400 });
  const ctx = await context(req, params.id);
  if (ctx instanceof Response) return ctx;
  const { candidates } = ctx;
  const applied: { facility: string[]; product: string[]; ingredients: number; steps: number; skipped: string[] } =
    { facility: [], product: [], ingredients: 0, steps: 0, skipped: [] };

  await db.$transaction(async (tx) => {
    const facility = (() => {
      try { return ctx.plan.facilityProfile ? JSON.parse(ctx.plan.facilityProfile) : {}; }
      catch { return {}; }
    })();
    for (const [key, candidate] of Object.entries(candidates.facility) as [FacilityKey, Candidate | undefined][]) {
      if (candidate?.value && !String(facility[key] || '').trim()) {
        facility[key] = candidate.value;
        applied.facility.push(key);
      }
    }
    if (applied.facility.length) {
      await tx.plan.update({ where: { id: params.id }, data: { facilityProfile: JSON.stringify(facility) } });
    }

    const products = await tx.product.findMany({ where: { planId: params.id }, orderBy: { order: 'asc' } });
    let productId: string | undefined;
    if (products.length === 0) {
      const created = await tx.product.create({
        data: {
          planId: params.id,
          name: candidates.product.name?.value || '待核实产品',
          order: 0,
          ...(candidates.product.productDescription?.value ? { productDescription: candidates.product.productDescription.value } : {}),
          ...(candidates.product.intendedUse?.value ? { intendedUse: candidates.product.intendedUse.value } : {}),
          ...(candidates.product.intendedConsumer?.value ? { intendedConsumer: candidates.product.intendedConsumer.value } : {}),
          ...(candidates.product.packagingType?.value ? { packagingType: candidates.product.packagingType.value } : {}),
          ...(candidates.product.shelfLifeAndStorage?.value ? { shelfLifeAndStorage: candidates.product.shelfLifeAndStorage.value } : {}),
        },
      });
      productId = created.id;
      applied.product.push('新建产品及描述字段');
    } else if (products.length === 1) {
      productId = products[0].id;
      const patch: Record<string, string> = {};
      for (const [key, candidate] of Object.entries(candidates.product) as [ProductKey, Candidate | undefined][]) {
        const current = String(products[0][key] || '').trim();
        const placeholder = key === 'name' && current === '新产品';
        if (candidate?.value && (!current || placeholder)) patch[key] = candidate.value;
      }
      if (Object.keys(patch).length) {
        await tx.product.update({ where: { id: productId }, data: patch });
        applied.product.push(...Object.keys(patch));
      }
    } else {
      applied.skipped.push('计划中已有多个产品，产品字段未自动填写，请手工选择核对。');
    }

    if (productId) {
      const [ingredientCount, stepCount] = await Promise.all([
        tx.ingredient.count({ where: { productId } }),
        tx.processStep.count({ where: { productId } }),
      ]);
      if (parsed.data.includeIngredients !== false && ingredientCount === 0 && candidates.ingredients.length) {
        await tx.ingredient.createMany({
          data: candidates.ingredients.map((c, i) => ({
            productId,
            name: c.value,
            order: i,
            notes: `从资料预填 · 待核实 · ${[c.source.series, c.source.locator].filter(Boolean).join(' ')}`,
          })),
        });
        applied.ingredients = candidates.ingredients.length;
      } else if (ingredientCount > 0) applied.skipped.push('该产品已有原料记录，未重复导入。');

      if (parsed.data.includeSteps !== false && stepCount === 0 && candidates.steps.length) {
        await tx.processStep.createMany({
          data: candidates.steps.map((c, i) => ({ productId, name: c.value, order: i + 1 })),
        });
        applied.steps = candidates.steps.length;
      } else if (stepCount > 0) applied.skipped.push('该产品已有工序记录，未重复导入。');
    }
  });

  return NextResponse.json({ applied, notes: candidates.notes, excludedJudgments: candidates.excludedJudgments });
});
