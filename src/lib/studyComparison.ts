// Pure fact comparison & snapshot replay helpers (database-bound Study queries retired in 2B/B0).
import { z } from "zod";
import { StudySetupError } from "@/lib/studySetup";
import { snapshotIntegrity } from "@/lib/snapshotDigest";
import { factContext, proposition, reading } from "@/lib/studyGraphModel";

const source = z.object({
  anchorId: z.string(), at: z.string(), raw: z.string(), batchId: z.string(),
  fileVersionId: z.string().nullable(), fileName: z.string().nullable(), sha256: z.string().nullable(),
});
const fact = z.object({
  context: factContext.optional(), id: z.string(), field: z.string(), scope: z.string(), value: z.string(),
  status: z.enum(["PENDING", "CONFLICT", "NEEDS_EVIDENCE", "REJECTED", "CONFIRMED"]),
  sources: z.array(source).min(1),
});
type Row = z.infer<typeof fact>;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

// Exact text comparison only. A difference is not a conflict decision.
export function compareFacts(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.status === "REJECTED") continue;
    const key = proposition(row);
    const group = groups.get(key) ?? [];
    group.push({ ...row, sources: [...row.sources].sort((a, b) => compare(a.anchorId, b.anchorId)) });
    groups.set(key, group);
  }
  return [...groups.entries()].filter(([, group]) => group.length > 1)
    .sort(([a], [b]) => compare(a, b)).map(([, group]) => {
      const sources = group.flatMap((row) => row.sources);
      const versions = new Set(sources.flatMap((s) => s.fileVersionId ? [s.fileVersionId] : []));
      const hashes = new Set(sources.flatMap((s) => s.sha256 ? [s.sha256] : []));
      return {
        scope: group[0].scope, field: group[0].field,
        comparison: new Set(group.map(reading)).size > 1 ? "TEXT_DIFFERS" : "TEXT_MATCHES",
        fileVersionCount: versions.size, knownContentCount: hashes.size,
        missingProvenance: sources.some((s) => !s.sha256 || !s.fileVersionId),
        facts: group.sort((a, b) => compare(a.id, b.id)),
      };
    });
}

export function replayComparison(snapshot: { payload: unknown; sha256: string } | null, studyId: string, revisionId: string) {
  if (!snapshot || snapshotIntegrity(snapshot) !== "VERIFIED") {
    throw new StudySetupError(409, "COMPARISON_UNVERIFIED", "缺少可验证的冻结快照，无法回放");
  }
  const parsed = z.object({ studyId: z.literal(studyId), revisionId: z.literal(revisionId), facts: z.array(fact) }).safeParse(snapshot.payload);
  if (!parsed.success) throw new StudySetupError(409, "COMPARISON_INVALID", "快照范围或事实结构异常");
  return compareFacts(parsed.data.facts);
}
