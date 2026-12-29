import { db } from '@/infra/db';
import { parseFacilityProfile } from '@/shared/safeJsonParse';
import { screenPlan, type Screening } from '@/modules/professional/professionalEngine';
import { buildStepOverrides } from '@/modules/embedding/stepSemanticResolver';
import { applyPackagingScreening } from '@/modules/screening/packagingHazards';
import { applyTeaRouteScreening } from '@/modules/screening/teaRouteHazards';
import { applySignificanceSuggestions } from '@/modules/screening/significanceEngine';
import { scopeHints } from '@/domain/screening/screenContext';
import { quality } from '@/modules/screening/qualityContext';
import { buildCfrProfileSummaries } from '@/modules/screening/cfrHaccpRules';
import { applySeafoodGuideScreening } from '@/modules/screening/seafoodGuideHazards';

type ProductsInput = Parameters<typeof screenPlan>[0];
type ProfileSummary = { id: string; title: string; url: string; level: string; relevant: boolean; checks: string[] };
export type PlanScreeningReport = Omit<Screening, 'profiles'> & { profiles: ProfileSummary[] };

// Single server-side entry point for plan hazard screening so the candidates
// displayed by GET /api/plans/[id]?include=screening and the candidates verified
// by POST .../hazards (adoption) are always computed with identical scope, SOPs
// and semantic overrides.
export async function screenProductsWithPlanContext(
  products: ProductsInput,
  planId: string,
  facilityProfileRaw: string | null,
): Promise<PlanScreeningReport[]> {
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
    const enriched = applySignificanceSuggestions(
      withTea,
      product as Parameters<typeof applySignificanceSuggestions>[1],
    );
    // Append pinned 21 CFR Part 123 / 120 and 9 CFR Part 417 knowledge profiles as a
    // server-side post-pass so frozen screenPlan golden snapshots stay byte-identical.
    const productScope = quality(product.qualityContext).scope ?? facilityProfile?.screeningScope;
    const scopeInfo = scopeHints(productScope ?? {});
    const productText = [product.name, product.foodCategory, product.foodSubcategory, ...product.ingredients.map((i) => i.name)]
      .filter(Boolean)
      .join(' ');
    // FDA 2022 Seafood guidance (non-binding guidance, not Part 123 regulation):
    // species/process hazard candidates from verified guide matrix marks, with
    // source & reference nature written into candidate basis (and thus persisted
    // into originFacts.sources on adoption). Adds no S/L assessment.
    const guidePass = applySeafoodGuideScreening(enriched, product);
    const extraProfiles = [...buildCfrProfileSummaries(scopeInfo.s, productText), ...guidePass.profiles];
    return { ...guidePass.report, profiles: [...guidePass.report.profiles, ...extraProfiles] };
  });
}
