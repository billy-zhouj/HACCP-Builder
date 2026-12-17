// Same-name step matching is only a candidate stage. Nothing in this module
// confirms a pair; confirmation always requires an explicit reviewer action in
// the persistence layer.

export type StepOption = {
  id: string;
  name: string;
  productId?: string | null;
  productName?: string | null;
  order?: number | null;
};

export type StepMatchCandidate = StepOption & {
  sourceName: string;
  ambiguous: boolean;
  requiresReview: true;
};

export const STEP_PAIRING_RULE = "IM-02" as const;

export function normalizeStepName(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function matchStepCandidates(sourceName: string, steps: readonly StepOption[]) {
  const normalized = normalizeStepName(sourceName);
  if (!normalized) return { candidates: [] as StepMatchCandidate[], ambiguous: false, rule: null };
  const matches = steps.filter((step) => normalizeStepName(step.name) === normalized);
  const ambiguous = matches.length > 1;
  return {
    candidates: matches.map((step) => ({
      ...step,
      sourceName: sourceName.trim(),
      ambiguous,
      requiresReview: true as const,
    })),
    ambiguous,
    rule: ambiguous ? STEP_PAIRING_RULE : null,
  };
}
