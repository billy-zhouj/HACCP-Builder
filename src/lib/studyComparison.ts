import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { getStudyRevision, StudySetupError } from "@/lib/studySetup";
import { snapshotIntegrity } from "@/lib/studyFacts";

import { factContext, proposition, reading } from "@/lib/studyGraphModel";
const source = z.object({
  anchorId: z.string(), at: z.string(), raw: z.string(), batchId: z.string(),
  fileVersionId: z.string().nullable(), fileName: z.string().nullable(), sha256: z.string().nullable(),
});
const fact = z.object({
  context:factContext.optional(),id: z.string(), field: z.string(), scope: z.string(), value: z.string(),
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
    group.push({ ...row, sources: [...row.sources].sort((a,b) => compare(a.anchorId,b.anchorId)) });
    groups.set(key, group);
  }
  return [...groups.entries()].filter(([, group]) => group.length > 1)
    .sort(([a],[b]) => compare(a,b)).map(([, group]) => {
      const sources = group.flatMap(row => row.sources);
      const versions = new Set(sources.flatMap(s => s.fileVersionId ? [s.fileVersionId] : []));
      const hashes = new Set(sources.flatMap(s => s.sha256 ? [s.sha256] : []));
      return {
        scope: group[0].scope, field: group[0].field,
        comparison: new Set(group.map(reading)).size > 1 ? "TEXT_DIFFERS" : "TEXT_MATCHES",
        fileVersionCount: versions.size, knownContentCount: hashes.size,
        missingProvenance: sources.some(s => !s.sha256 || !s.fileVersionId),
        facts: group.sort((a,b) => compare(a.id,b.id)),
      };
    });
}

export function replayComparison(snapshot: {payload: unknown; sha256: string} | null, studyId: string, revisionId: string) {
  if (!snapshot || snapshotIntegrity(snapshot) !== "VERIFIED") {
    throw new StudySetupError(409, "COMPARISON_UNVERIFIED", "缺少可验证的冻结快照，无法回放");
  }
  const parsed = z.object({studyId: z.literal(studyId), revisionId: z.literal(revisionId), facts: z.array(fact)}).safeParse(snapshot.payload);
  if (!parsed.success) throw new StudySetupError(409, "COMPARISON_INVALID", "快照范围或事实结构异常");
  return compareFacts(parsed.data.facts);
}

export async function getStudyComparison(db: PrismaClient, userId: string, studyId: string, ref: string) {
  const { id } = await getStudyRevision(db, userId, studyId, ref);
  return db.$transaction(async tx => {
    const revision = await tx.studyRevision.findFirstOrThrow({where: {id, studyId}, select: {status:true, snapshot:true}});
    if (revision.status !== "DRAFT" || revision.snapshot) {
      return {revisionId:id, mode:"SNAPSHOT", groups:replayComparison(revision.snapshot, studyId, id)};
    }
    const rows = await tx.studyFact.findMany({where:{studyRevisionId:id, status:{not:"REJECTED"}}, select:{
      id:true, context:true,field:true, scope:true, value:true, status:true,
      sources:{select:{anchor:{select:{id:true, at:true, raw:true, batchId:true, batch:{select:{
        studyRevisionId:true, sourceFileVersionId:true, sourceFileVersion:{select:{name:true}}, parsedDocument:{select:{sha256:true}},
      }}}}}},
    }});
    const facts = rows.map(row => fact.parse({...row, sources:row.sources.map(({anchor:a}) => {
      if (a.batch.studyRevisionId !== id) throw new StudySetupError(409,"COMPARISON_SOURCE_INVALID","证据不属于当前修订");
      return {anchorId:a.id, at:a.at, raw:a.raw, batchId:a.batchId, fileVersionId:a.batch.sourceFileVersionId,
        fileName:a.batch.sourceFileVersion?.name ?? null, sha256:a.batch.parsedDocument?.sha256 ?? null};
    })}));
    return {revisionId:id, mode:"DRAFT", groups:compareFacts(facts)};
  }, {isolationLevel:"RepeatableRead"});
}
