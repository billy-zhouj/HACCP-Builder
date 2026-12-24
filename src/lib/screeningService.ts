import { db } from './db';
import { parseFacilityProfile } from './safeJsonParse';
import { screenPlan, type Screening } from './professionalEngine';
import { buildStepOverrides } from './stepSemanticResolver';
import { applyPackagingScreening } from './packagingHazards';
import { applyTeaRouteScreening } from './teaRouteHazards';
import { applySignificanceSuggestions } from './significanceEngine';

type ProductsInput = Parameters<typeof screenPlan>[0];

// Single server-side entry point for plan hazard screening so the candidates
// displayed by GET /api/plans/[id]?include=screening and the candidates verified
// by POST .../hazards (adoption) are always computed with identical scope, SOPs
// and semantic overrides.
export async function screenProductsWithPlanContext(
  products: ProductsInput,
  planId: string,
  facilityProfileRaw: string | null,
): Promise<Screening[]> {
  const facilityProfile = parseFacilityProfile(facilityProfileRaw);
  const sops = await db.sop.findMany({
    where: { planId },
    select: { templateKey: true, title: true, isCustom: true },
  });
  const overrides = await buildStepOverrides(products);
  const base = screenPlan(products, facilityProfile?.screeningScope, sops, overrides);
  return base.map((rep, i) => {
    const product = products[i];
    const withPack = applyPackagingScreening(
      rep,
      product as Parameters<typeof applyPackagingScreening>[1],
    );
    const withTea = applyTeaRouteScreening(
      withPack,
      product as Parameters<typeof applyTeaRouteScreening>[1],
    );
    return applySignificanceSuggestions(
      withTea,
      product as Parameters<typeof applySignificanceSuggestions>[1],
    );
  });
}
