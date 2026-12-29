import { logicalKeyOf } from './engines/types';

export type PriorSuggestionLike = {
  id: string;
  revisionId: string;
  inputFacts: unknown;
  createdAt?: Date | string | null;
};

function timeValue(v: Date | string | null | undefined): number {
  if (!v) return 0;
  const ms = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Picks the suggestion to supersede for a logical key on re-analysis:
 * 1) the latest matching suggestion on the CURRENT draft revision (if any);
 * 2) otherwise the latest matching suggestion on an earlier revision of the same plan.
 * Decisions are never copied; the new suggestion always starts PENDING.
 */
export function resolveSupersedesSuggestionId(
  logicalKey: string,
  currentRevisionId: string,
  priorRows: PriorSuggestionLike[],
): string | null {
  const sorted = [...priorRows].sort((a, b) => {
    const diff = timeValue(b.createdAt) - timeValue(a.createdAt);
    return diff !== 0 ? diff : b.id.localeCompare(a.id);
  });
  const sameRev = sorted.find(
    (r) => r.revisionId === currentRevisionId && logicalKeyOf(r.inputFacts) === logicalKey,
  );
  if (sameRev) return sameRev.id;
  const earlier = sorted.find(
    (r) => r.revisionId !== currentRevisionId && logicalKeyOf(r.inputFacts) === logicalKey,
  );
  return earlier ? earlier.id : null;
}

/** Pure bulk mapper for unit tests and service layer. */
export function assignSupersedesIds<T extends { inputFacts: unknown }>(
  drafts: T[],
  currentRevisionId: string,
  priorRows: PriorSuggestionLike[],
): Array<T & { supersedesSuggestionId: string | null }> {
  return drafts.map((draft) => {
    const lk = logicalKeyOf(draft.inputFacts);
    return {
      ...draft,
      supersedesSuggestionId: lk
        ? resolveSupersedesSuggestionId(lk, currentRevisionId, priorRows)
        : null,
    };
  });
}
