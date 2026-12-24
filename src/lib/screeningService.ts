import { db } from './db';
import { parseFacilityProfile } from './safeJsonParse';
import { screenPlan, type Screening } from './professionalEngine';
import { buildStepOverrides } from './stepSemanticResolver';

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
  return screenPlan(products, facilityProfile?.screeningScope, sops, overrides);
}
