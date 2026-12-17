// Cross-source field value comparison. Values are compared only after
// whitespace normalization; no unit conversion or semantic rewriting happens
// here, so different expressions stay visible as a conflict.

export type FieldCandidateValue = {
  candidateId: string;
  value: string;
  sourceFileId: string;
};

export type FieldGroupStatus = "CONSISTENT" | "CONFLICT" | "RESOLVED";

export function normalizeFieldValue(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function summarizeFieldCandidates(candidates: readonly FieldCandidateValue[]) {
  const distinctValues = [
    ...new Set(candidates.map((candidate) => normalizeFieldValue(candidate.value)).filter(Boolean)),
  ];
  const sourceFileIds = new Set(candidates.map((candidate) => candidate.sourceFileId));
  return {
    distinctValues,
    sourceFileCount: sourceFileIds.size,
    crossSource: sourceFileIds.size > 1,
    hasConflict: distinctValues.length > 1,
  };
}

/** True only when the fact version cites every current candidate. */
export function resolutionCovers(
  candidateIds: readonly string[],
  factSourceIds: readonly string[],
) {
  const covered = new Set(factSourceIds);
  return candidateIds.every((id) => covered.has(id));
}

export function fieldGroupStatus(
  candidates: readonly FieldCandidateValue[],
  latestSourceIds: readonly string[] | null,
): FieldGroupStatus {
  const summary = summarizeFieldCandidates(candidates);
  if (summary.distinctValues.length <= 1) return "CONSISTENT";
  if (
    latestSourceIds &&
    resolutionCovers(
      candidates.map((candidate) => candidate.candidateId),
      latestSourceIds,
    )
  )
    return "RESOLVED";
  return "CONFLICT";
}
