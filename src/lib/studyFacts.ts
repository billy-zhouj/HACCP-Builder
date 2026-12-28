import { evidence, projectGraph, factContext } from "@/lib/studyGraphModel";
import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { StudySetupError, getStudyRevision, lockDraft } from "@/lib/studySetup";

// Normalize dates and optional properties exactly as JSON before sorting keys.
export function snapshotDigest(payload: unknown) {
  function encode(value: any): string {
    if (Array.isArray(value)) return `[${value.map(encode).join(",")}]`;
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${encode(value[k])}`).join(",")}}`;
  }
  return createHash("sha256").update(encode(JSON.parse(JSON.stringify(payload)))).digest("hex");
}

export function snapshotIntegrity(snapshot: { payload: unknown; sha256: string }) {
  const version = (snapshot.payload as {schemaVersion?: number} | null)?.schemaVersion;
  if (version === 1) return "LEGACY_UNVERIFIED";
  if (version !== 2 && version !== 3 && version !== 4 && version !== 5) return "UNSUPPORTED";
  return snapshotDigest(snapshot.payload) === snapshot.sha256 ? "VERIFIED" : "MISMATCH";
}
import { listActiveMemberships, PLAN_ACCESS_ROLES } from "@/modules/auth/access";

type FactDb = PrismaClient;
type FactTx = import("@prisma/client").Prisma.TransactionClient;
const factInput = z.object({ context:factContext.default({}), field: z.string().trim().min(1).max(200), scope: z.string().trim().min(1).max(500), value: z.string().trim().min(1).max(10_000), sourceAnchorIds: z.array(z.string().trim().min(1).max(200)).min(1).max(200) }).strict();
const decisionInput = z.object({ decision: z.enum(["CONFIRM", "CONFLICT", "REJECT", "REQUEST_EVIDENCE"]), value: z.string().trim().max(10_000).optional(), reason: z.string().trim().min(1).max(2_000) }).strict();

export async function writableRevision(db: FactTx, userId: string, studyId: string, revisionId: string,role?:"AUTHOR"|"REVIEWER"|"APPROVER") {
  const revision = await db.studyRevision.findFirst({ where: { id: revisionId, studyId }, select: { id: true, studyId: true, revision: true, status: true, study: { select: { organizationId: true, siteId: true, status: true } } } });
  if (!revision) throw new StudySetupError(404, "STUDY_REVISION_NOT_FOUND", "未找到该研究修订");
  const memberships = await listActiveMemberships(db, userId, revision.study.organizationId);
  if (!memberships.some((m) => PLAN_ACCESS_ROLES.has(m.role) && (m.siteId === null || m.siteId === revision.study.siteId))) throw new StudySetupError(404, "STUDY_REVISION_NOT_FOUND", "未找到该研究修订");
  if (revision.study.status === "ARCHIVED" || revision.status !== "DRAFT") throw new StudySetupError(409, "STUDY_REVISION_FROZEN", "仅草稿修订可核对或调整事实");
  if(role && !memberships.some(m=>(m.siteId===null||m.siteId===revision.study.siteId)&&(m.role===role||m.role==="ORG_ADMIN"))) throw new StudySetupError(403,"FACT_ROLE_REQUIRED","此操作需要相应场所的编制、复核或批准权限");
  await lockDraft(db, revisionId, "STUDY_REVISION_FROZEN");
  return revision;
}

export async function createStudyFact(db: FactDb, userId: string, studyId: string, revisionId: string, input: unknown) {
  const parsed = factInput.safeParse(input);
  if (!parsed.success) throw new StudySetupError(422, "INVALID_STUDY_FACT", parsed.error.issues[0]?.message ?? "事实字段无效");
  return db.$transaction(async (db) => {
  await writableRevision(db, userId, studyId, revisionId,"AUTHOR");
  const anchors = await db.sourceAnchor.findMany({ where: { id: { in: parsed.data.sourceAnchorIds }, batch: { studyRevisionId: revisionId } }, select: { id: true } });
  if (anchors.length !== new Set(parsed.data.sourceAnchorIds).size) throw new StudySetupError(422, "FACT_SOURCE_SCOPE_MISMATCH", "事实证据必须来自该研究修订内的原文锚点");
  return db.studyFact.create({ data: { studyRevisionId: revisionId, context:parsed.data.context, field: parsed.data.field, scope: parsed.data.scope, value: parsed.data.value, status: "PENDING", createdById: userId, sources: { create: parsed.data.sourceAnchorIds.map((anchorId) => ({ anchorId })) } }, include: { sources: { include: { anchor: true } } } });
  });
}

export async function reviewStudyFact(db: FactDb, userId: string, studyId: string, revisionId: string, factId: string, input: unknown) {
  const parsed = decisionInput.safeParse(input);
  if (!parsed.success) throw new StudySetupError(422, "INVALID_FACT_REVIEW", parsed.error.issues[0]?.message ?? "核对决定无效");
  return db.$transaction(async (db) => {
  await writableRevision(db, userId, studyId, revisionId,"REVIEWER");
  const fact = await db.studyFact.findFirst({ where: { id: factId, studyRevisionId: revisionId }, select: { id: true, value: true, status: true,createdById:true } });
  if(fact?.createdById===userId) throw new StudySetupError(403,"FACT_SELF_REVIEW","编制人不得复核本人事实");
  if (!fact) throw new StudySetupError(404, "STUDY_FACT_NOT_FOUND", "未找到该研究事实");
  if (fact.status === "CONFIRMED" || fact.status === "REJECTED") throw new StudySetupError(409, "FACT_ALREADY_RESOLVED", "该事实已裁决；如需更改请创建新事实版本");
  if (parsed.data.decision === "CONFIRM" && fact.status === "CONFLICT") throw new StudySetupError(409, "CONFLICT_RESOLUTION_REQUIRED", "冲突事实需先通过新证据或新事实记录完成处置，不能直接确认");
  const value = parsed.data.value ?? fact.value;
  if (parsed.data.decision === "CONFIRM" && !value.trim()) throw new StudySetupError(422, "CONFIRMED_VALUE_REQUIRED", "确认事实必须有明确值");
  const status = ({ CONFIRM: "CONFIRMED", CONFLICT: "CONFLICT", REJECT: "REJECTED", REQUEST_EVIDENCE: "NEEDS_EVIDENCE" } as const)[parsed.data.decision];
  return db.studyFact.update({ where: { id: factId }, data: { status, value, reviews: { create: { studyRevisionId: revisionId, decision: parsed.data.decision, value: parsed.data.value ?? null, reason: parsed.data.reason, reviewerId: userId } } }, include: { reviews: { orderBy: { reviewedAt: "desc" } }, sources: { include: { anchor: true } } } });
  });
}

import {semanticCommand,loadSemantic} from '@/lib/studySemantic';
export async function recordSemantic(db:FactDb,user:string,study:string,revision:string,input:unknown){
  const parsed=semanticCommand.safeParse(input);
  if(!parsed.success)throw new StudySetupError(422,'INVALID_SEMANTIC_COMMAND','片段或关联字段不完整');
  const body=parsed.data;
  return db.$transaction(async tx=>{
    await writableRevision(tx,user,study,revision,body.action==='PROPOSE'?'AUTHOR':body.action==='REVIEW'?'REVIEWER':'APPROVER');
    await tx.semanticEvent.create({data:{revision,actor:user,body}});
    return loadSemantic(tx,revision);
  });
}
export async function freezeStudyRevision(db: FactDb, userId: string, studyId: string, revisionId: string) {
  return db.$transaction(async (client) => {
    const revision = await writableRevision(client, userId, studyId, revisionId,"APPROVER");
    const unresolved = await client.studyFact.count({ where: { studyRevisionId: revisionId, status: { notIn: ["CONFIRMED", "REJECTED"] } } });
    if (unresolved) throw new StudySetupError(409, "FACTS_UNRESOLVED", "仍有待核对、冲突或待补证事实，不能冻结");
    const factRows = await client.studyFact.findMany({
      where: { studyRevisionId: revisionId },
      orderBy: [{ field: "asc" }, { scope: "asc" }, { createdAt: "asc" }],
      include: {
        sources: {
          include: {
            anchor: {
              include: {
                batch: {
                  include: {
                    parsedDocument: { select: { sha256: true } },
                    sourceFileVersion: { select: { id: true, name: true } },
                  },
                },
              },
            },
          },
        },
        reviews: { orderBy: { reviewedAt: "asc" } },
      },
    });
    const facts = factRows.map((fact) => ({
      id: fact.id,
      field: fact.field,context:fact.context??{},
      scope: fact.scope,
      value: fact.value,
      status: fact.status,
      createdById: fact.createdById,
      createdAt: fact.createdAt,
      sources: fact.sources.map((link) => ({ anchorId: link.anchorId, at: link.anchor.at, raw: link.anchor.raw, heading: link.anchor.heading, hold:link.anchor.hold, contentRole:link.anchor.contentRole, batchId: link.anchor.batchId, locatorKind: link.anchor.locatorKind, locator: link.anchor.locator, sha256: link.anchor.batch.parsedDocument?.sha256 ?? null, fileVersionId: link.anchor.batch.sourceFileVersionId, fileName: link.anchor.batch.sourceFileVersion?.name ?? null })),
      reviews: fact.reviews.map((review) => ({ id: review.id, decision: review.decision, value: review.value, reason: review.reason, reviewerId: review.reviewerId, reviewedAt: review.reviewedAt })),
    }));
    const revisionScope = await client.studyRevision.findUnique({ where: { id: revisionId }, include: { scopes: true, files: true } });
    const frozenAt = new Date();
    if (!revisionScope) throw new StudySetupError(409, "REVISION_MISSING", "研究修订不存在");
    const graph = projectGraph(revisionScope.graphEvents, evidence.array().parse(facts), true);
    if(facts.some(f=>f.createdById===userId||f.reviews.some(r=>r.reviewerId===userId))||graph.events.some(e=>e.actor===userId)) throw new StudySetupError(403,"FREEZE_INDEPENDENCE","冻结批准人不能参与本次事实编制、核对或关系操作");
    const semantic=await loadSemantic(client,revisionId,true);
    if(semantic.events.some(e=>e.actor===userId && semanticCommand.parse(e.body).action!=='FREEZE'))throw new StudySetupError(403,'FREEZE_INDEPENDENCE','批准人参与了语义事实编制或复核');
    const payload = { schemaVersion: 5, ...(semantic.events.length?{semantic}:{}), graph, studyId, revisionId, revision: revision.revision, statusBeforeFreeze: "DRAFT", frozenById: userId, frozenAt: frozenAt.toISOString(), scopes: revisionScope?.scopes ?? [], files: revisionScope?.files ?? [], facts };
    const digest = snapshotDigest(payload);
    const snapshot = await client.reviewSnapshot.create({ data: { studyRevisionId: revisionId, payload, sha256: digest, frozenById: userId, frozenAt } });
    await client.studyRevision.update({ where: { id: revisionId }, data: { status: "FROZEN", frozenAt } });
    return snapshot;
  });
}

export async function getStudyRevisionReview(db: FactDb, userId: string, studyId: string, revisionId: string) {
  const revision = await getStudyRevision(db, userId, studyId, revisionId);
  const result = await db.studyRevision.findUnique({ where: { id: revision.id }, include: { facts: { include: { sources: { include: { anchor: true } }, reviews: { orderBy: { reviewedAt: "asc" } } }, orderBy: [{ field: "asc" }, { scope: "asc" }] }, snapshot: true } });
  return result && { ...result, semantic:result.snapshot?(result.snapshot.payload as {semantic?:unknown})?.semantic??null:await loadSemantic(db,revision.id), snapshotIntegrity: result.snapshot ? snapshotIntegrity(result.snapshot) : null };
}
