import { candidateConceptKey, hazardConceptKey } from '@/modules/screening/hazardConcept';

export type AcceptCandidate = {
  key?: string;
  type: string;
  description: string;
  existing?: boolean;
  basis: string[];
  materialIds: string[];
  assessment?: import('@/modules/screening/significanceEngine').SuggestedAssessment;
};

export type AcceptStepHazard = {
  id: string;
  type: string;
  description: string;
  originFacts?: unknown;
};

export type AcceptDecision =
  | { kind: 'create'; candidate: AcceptCandidate & { key: string }; conceptKey: string }
  | { kind: 'existing'; hazard: AcceptStepHazard }
  | { kind: 'not_found' };

// Pure decision logic for adopting a screening candidate into a plan:
// - locate the candidate by its stable candidateKey (preferred), exact
//   description+type, or concept-equivalent description;
// - if an equivalent hazard is already recorded on the step, return it instead
//   of creating a duplicate (idempotent adoption).
export function resolveCandidateAccept(
  candidates: AcceptCandidate[],
  body: { type?: unknown; description?: unknown; candidateKey?: unknown },
  stepHazards: AcceptStepHazard[],
): AcceptDecision {
  const candKey = typeof body.candidateKey === 'string' && body.candidateKey.trim() ? body.candidateKey.trim() : undefined;
  let match = candKey ? candidates.find((c) => (c.key ?? candidateConceptKey(c.type, c.description)) === candKey) : undefined;
  if (!match && typeof body.description === 'string') {
    match = candidates.find((c) => c.type === body.type && c.description === body.description);
  }
  if (!match && typeof body.description === 'string' && typeof body.type === 'string') {
    const want = candidateConceptKey(body.type, body.description);
    match = candidates.find((c) => (c.key ?? candidateConceptKey(c.type, c.description)) === want);
  }
  if (!match) return { kind: 'not_found' };

  const key = match.key ?? candidateConceptKey(match.type, match.description);
  const dup = stepHazards.find(
    (h) => h.type === match!.type && hazardConceptKey(h.type, h.description, h.originFacts) === key,
  );
  if (dup) return { kind: 'existing', hazard: dup };
  return { kind: 'create', candidate: { ...match, key }, conceptKey: key };
}
