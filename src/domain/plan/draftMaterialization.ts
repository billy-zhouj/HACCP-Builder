// V3.0 Stage 3: pure, deterministic materialization planner.
//
// Maps CONFIRMED draft suggestion facts (FieldFact field='v3.suggestion') into
// product-level Hazard draft rows so downstream wizard steps (CCP decision tree,
// preventive controls) and the Word exporter — which read plan-level Hazard rows —
// see explicitly adopted suggestions. Pure function: no DB, no side effects.
//
// Hard business boundaries:
//   - Never runs implicitly on decide/generate; invoked only by explicit sync.
//   - Never sets managementMode / ccpStatus / CCP four-question answers / criticalLimit
//     or actionCriterion from a suggestion. Control names only go to controlMethod.
//   - HAZARD_CANDIDATE never carries S/L. Guide candidates always start with S/L=PENDING.
//     S/L only changes when a SIGNIFICANCE_ASSESSMENT is adopted (and not manually set).
//   - Manual edits are protected: fields changed since the last materializer write are
//     left untouched; pre-existing manual hazards are linked, never overwritten blindly.
//   - Withdrawing an adoption (later REJECTED / DEFERRED / NEEDS_MORE_INFORMATION or a
//     superseded decisionId) removes the V3 link. A materialized hazard row is deleted
//     ONLY if it still has no other active source and shows no manual edits/inputs.

import { matrixSignificanceOrPending } from '../screening/planAssessment';

const HAZARD_TYPES = ['BIOLOGICAL', 'CHEMICAL', 'PHYSICAL', 'RADIOLOGICAL'] as const;
const SEVERITIES = ['PENDING', 'LOW', 'MODERATE', 'HIGH', 'SEVERE'] as const;
const LIKELIHOODS = ['PENDING', 'RARE', 'POSSIBLE', 'LIKELY', 'ALMOST_CERTAIN'] as const;
const SIGNIFICANCES = ['PENDING', 'INSUFFICIENT', 'YES', 'NO'] as const;

export type MaterializationFact = {
  suggestionId: string;
  status: string;
  value: Record<string, unknown> | null;
  context: Record<string, unknown>;
  activeDecisionId: string | null;
};

export type MaterializationSuggestion = {
  suggestionId: string;
  revisionId: string;
  suggestionType: string;
  result: Record<string, unknown>;
  inputFacts: Record<string, unknown>;
  basisTitles: string[];
  knowledgeVersion: string;
  generatedAt?: string | null;
};

export type MaterializationStep = {
  id: string;
  productId: string;
  productName: string;
  name: string;
  order: number;
};

export type MaterializationHazard = {
  id: string;
  processStepId: string;
  type: string;
  description: string;
  isLikelyToOccur: boolean;
  severity: string;
  likelihood: string;
  significance: string;
  justification: string | null;
  requiresPreventiveControl: boolean;
  controlMethod: string | null;
  managementMode: string;
  actionCriterion: string | null;
  otherCriterion: string | null;
  criticalLimit: string | null;
  ccpQ1CanBeControlledByPrp: boolean | null;
  ccpQ2HasSpecificControlMeasures: boolean | null;
  ccpQ3WillLaterStepPreventOrEliminate: boolean | null;
  ccpQ4CanStepPreventOrEliminate: boolean | null;
  monitoringTasks?: unknown;
  originFacts?: unknown;
};

/** Fields materialization is ever allowed to UPDATE on an existing Hazard row. */
export type MaterializedHazardUpdateData = {
  type: string;
  description: string;
  severity: string;
  likelihood: string;
  significance: string;
  isLikelyToOccur: boolean;
  requiresPreventiveControl: boolean;
  justification: string | null;
  controlMethod: string | null;
  originFacts: Record<string, unknown>;
};

export type MaterializedHazardCreateData = MaterializedHazardUpdateData & {
  processStepId: string;
  managementMode: string;
  ccpStatus: string;
  ccpQ1CanBeControlledByPrp: null;
  ccpQ2HasSpecificControlMeasures: null;
  ccpQ3WillLaterStepPreventOrEliminate: null;
  ccpQ4CanStepPreventOrEliminate: null;
  criticalLimit: null;
  actionCriterion: null;
  otherCriterion: null;
};

export type MaterializationItemReport = {
  suggestionId: string;
  suggestionType: string;
  decisionId: string | null;
  outcome:
    | 'CREATED'
    | 'UPDATED'
    | 'UNCHANGED'
    | 'LINKED_EXISTING'
    | 'SKIPPED'
    | 'TRACKED_AS_FACT'
    | 'WITHDRAWN'
    | 'WITHDRAWN_KEPT_FOR_REVIEW';
  hazardId?: string | null;
  clientKey?: string | null;
  targetStepId?: string | null;
  reason?: string;
  protectedFields?: string[];
};

export type DraftMaterializationPlan = {
  creates: Array<{ clientKey: string; data: MaterializedHazardCreateData }>;
  updates: Array<{ hazardId: string; data: MaterializedHazardUpdateData }>;
  deletes: string[];
  itemReports: MaterializationItemReport[];
  summary: {
    createdCount: number;
    updatedCount: number;
    deletedCount: number;
    linkedExistingCount: number;
    unchangedCount: number;
    skippedCount: number;
    withdrawnCount: number;
    pendingWriteCount: number;
  };
};

export type MaterializationInput = {
  facts: MaterializationFact[];
  suggestions: MaterializationSuggestion[];
  steps: MaterializationStep[];
  existingHazards: MaterializationHazard[];
  currentKnowledgeVersion: string;
};

type V3Meta = {
  managedBy: string;
  materializationKey: string;
  isNonBindingGuidelineReference?: boolean;
  linkedExisting?: boolean;
  hazardSources: Record<string, { decisionId: string | null; source: string | null; knowledgeVersion?: string | null }>;
  controlSources: Record<string, { decisionId: string | null; line: string; lineKey: string }>;
  appliedSnapshot: {
    description?: string;
    type?: string;
    controlMethod?: string | null;
    justification?: string | null;
  };
  appliedSl: { severity: string; likelihood: string } | null;
  prevAutoLines: string[];
  reviewNotes: string[];
};

type SimRow = MaterializationHazard & { __isNew: boolean; __dirty: boolean; __clientKey: string | null };

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function oneOf(v: unknown, allowed: readonly string[]): string | null {
  return typeof v === 'string' && allowed.includes(v) ? v : null;
}

function readV3(originFacts: unknown): V3Meta | null {
  const o = asObj(originFacts);
  const v = o ? asObj(o.v3) : null;
  if (!v || typeof v.materializationKey !== 'string') return null;
  return {
    managedBy: 'V3_MATERIALIZATION',
    materializationKey: v.materializationKey,
    ...(typeof v.isNonBindingGuidelineReference === 'boolean'
      ? { isNonBindingGuidelineReference: v.isNonBindingGuidelineReference }
      : {}),
    ...(typeof v.linkedExisting === 'boolean' ? { linkedExisting: v.linkedExisting } : {}),
    hazardSources:
      (asObj(v.hazardSources) as V3Meta['hazardSources'] | null) && typeof v.hazardSources === 'object'
        ? JSON.parse(JSON.stringify(v.hazardSources))
        : {},
    controlSources:
      (asObj(v.controlSources) as V3Meta['controlSources'] | null) && typeof v.controlSources === 'object'
        ? JSON.parse(JSON.stringify(v.controlSources))
        : {},
    appliedSnapshot: (asObj(v.appliedSnapshot) as V3Meta['appliedSnapshot'] | null) ?? {},
    appliedSl:
      v.appliedSl && typeof (v.appliedSl as Record<string, unknown>).severity === 'string'
        ? (JSON.parse(JSON.stringify(v.appliedSl)) as V3Meta['appliedSl'])
        : null,
    prevAutoLines: Array.isArray(v.prevAutoLines)
      ? v.prevAutoLines.filter((x): x is string => typeof x === 'string')
      : [],
    reviewNotes: [],
  };
}

function writeV3(row: SimRow, v3: V3Meta, originExtras?: Record<string, unknown>) {
  const origin = asObj(row.originFacts) ?? {};
  row.originFacts = {
    ...origin,
    ...(originExtras ?? {}),
    v3,
  };
}

function rowKeyOf(h: Pick<MaterializationHazard, 'type' | 'description' | 'originFacts'>): string {
  const origin = asObj(h.originFacts);
  const ck = origin && typeof origin.conceptKey === 'string' ? origin.conceptKey.trim() : '';
  return ck || `${h.type}|${h.description.trim()}`;
}

function makeMaterializationKey(stepId: string, candidateKey: string): string {
  return `HAZARD_CANDIDATE|${stepId}|${candidateKey}`;
}

function snapshotRow(row: SimRow): V3Meta['appliedSnapshot'] {
  return {
    description: row.description,
    type: row.type,
    controlMethod: row.controlMethod,
    justification: row.justification,
  };
}

function isRowPristineForDeletion(row: SimRow): boolean {
  const v3 = readV3(row.originFacts);
  const snap = v3?.appliedSnapshot ?? {};
  return (
    (snap.description === undefined || row.description === snap.description) &&
    (snap.type === undefined || row.type === snap.type) &&
    row.controlMethod === (snap.controlMethod ?? null) &&
    row.justification === (snap.justification ?? null) &&
    row.managementMode === 'AUTO' &&
    row.criticalLimit == null &&
    row.actionCriterion == null &&
    row.otherCriterion == null &&
    row.ccpQ1CanBeControlledByPrp == null &&
    row.ccpQ2HasSpecificControlMeasures == null &&
    row.ccpQ3WillLaterStepPreventOrEliminate == null &&
    row.ccpQ4CanStepPreventOrEliminate == null &&
    (row.monitoringTasks == null || (Array.isArray(row.monitoringTasks) && row.monitoringTasks.length === 0)) &&
    v3?.appliedSl == null &&
    Object.keys(v3?.controlSources ?? {}).length === 0 &&
    row.severity === 'PENDING' &&
    row.likelihood === 'PENDING' &&
    row.significance === 'PENDING'
  );
}

function composeControlMethod(lines: string[]): string | null {
  return lines.length ? lines.join('；') : null;
}

/**
 * Merges active adopted control names into controlMethod while preserving every
 * manual piece. Only pieces recorded in prevAutoLines as auto-owned are removed
 * on withdrawal or reorder; user-entered pieces stay verbatim and idempotent.
 */
function mergeAutoControlLines(
  current: string | null,
  controlSources: V3Meta['controlSources'],
  v3: V3Meta,
): string | null {
  const uniqueLines = [...new Map(Object.values(controlSources).map((cs) => [cs.lineKey, cs.line])).values()].sort(
    (a, b) => a.localeCompare(b, 'zh-CN'),
  );
  const allPieces = String(current ?? '')
    .split(/[;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const prevAuto = v3.prevAutoLines ?? [];
  const keptManual = allPieces.filter((p) => !prevAuto.includes(p));
  const ownedAuto = uniqueLines.filter((l) => !keptManual.includes(l));
  const merged = [...keptManual, ...ownedAuto];
  v3.prevAutoLines = ownedAuto;
  v3.appliedSnapshot.controlMethod = merged.length ? merged.join('；') : null;
  return composeControlMethod(merged);
}

/** Key-sorted canonical JSON so Postgres jsonb key reordering never causes false diffs. */
export function canonicalJsonString(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(norm);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const val = norm((v as Record<string, unknown>)[k]);
      if (val !== undefined) out[k] = val;
    }
    return out;
  };
  return JSON.stringify(norm(value));
}

function toCreateData(row: SimRow): MaterializedHazardCreateData {
  return {
    processStepId: row.processStepId,
    type: row.type,
    description: row.description,
    severity: row.severity,
    likelihood: row.likelihood,
    significance: row.significance,
    isLikelyToOccur: row.isLikelyToOccur,
    requiresPreventiveControl: row.requiresPreventiveControl,
    justification: row.justification,
    controlMethod: row.controlMethod,
    managementMode: 'AUTO',
    ccpStatus: 'NOT_EVALUATED',
    ccpQ1CanBeControlledByPrp: null,
    ccpQ2HasSpecificControlMeasures: null,
    ccpQ3WillLaterStepPreventOrEliminate: null,
    ccpQ4CanStepPreventOrEliminate: null,
    criticalLimit: null,
    actionCriterion: null,
    otherCriterion: null,
    originFacts: JSON.parse(JSON.stringify(row.originFacts ?? {})),
  };
}

function toUpdateData(row: SimRow): MaterializedHazardUpdateData {
  const origin = JSON.parse(JSON.stringify(row.originFacts ?? {}));
  // Strip undefined keys so Prisma JSON column never receives undefined values.
  return JSON.parse(
    JSON.stringify({
      type: row.type,
      description: row.description,
      severity: row.severity,
      likelihood: row.likelihood,
      significance: row.significance,
      isLikelyToOccur: row.isLikelyToOccur,
      requiresPreventiveControl: row.requiresPreventiveControl,
      justification: row.justification,
      controlMethod: row.controlMethod,
      originFacts: origin,
    }),
  );
}

export function planDraftMaterialization(input: MaterializationInput): DraftMaterializationPlan {
  const factById = new Map(input.facts.map((f) => [f.suggestionId, f]));
  const suggById = new Map(input.suggestions.map((s) => [s.suggestionId, s]));
  const stepMap = new Map(input.steps.map((s) => [s.id, s]));

  let newSeq = 0;
  const rows: SimRow[] = input.existingHazards.map((h) => ({
    ...JSON.parse(JSON.stringify(h)),
    __isNew: false,
    __dirty: false,
    __clientKey: null,
  }));
  const deletedIds = new Set<string>();
  const itemReports: MaterializationItemReport[] = [];
  const activeFacts = new Map<string, MaterializationFact>();

  const factTypeOf = (f: MaterializationFact): string =>
    suggById.get(f.suggestionId)?.suggestionType ?? str(f.value?.kind);

  for (const f of input.facts) {
    if (f.status === 'CONFIRMED') activeFacts.set(f.suggestionId, f);
  }

  const aliveRows = () => rows.filter((r) => !deletedIds.has(r.id));

  // 1. Withdraw stale hazardSources (fact no longer CONFIRMED, or decisionId superseded).
  for (const row of aliveRows()) {
    const v3 = readV3(row.originFacts);
    if (!v3) continue;
    const entries = Object.entries(v3.hazardSources);
    if (!entries.length) continue;
    const removedSuggIds: string[] = [];
    for (const [sid, entry] of entries) {
      const f = factById.get(sid);
      const stillActive =
        !!f &&
        f.status === 'CONFIRMED' &&
        factTypeOf(f) === 'HAZARD_CANDIDATE';
      if (!stillActive) {
        delete v3.hazardSources[sid];
        removedSuggIds.push(sid);
      }
    }
    if (!removedSuggIds.length) continue;

    row.__dirty = true;
    writeV3(row, v3);
    if (Object.keys(v3.hazardSources).length === 0 && isRowPristineForDeletion(row)) {
      if (!row.__isNew) deletedIds.add(row.id);
      else row.__dirty = false;
      for (const sid of removedSuggIds) {
        itemReports.push({
          suggestionId: sid,
          suggestionType: 'HAZARD_CANDIDATE',
          decisionId: factById.get(sid)?.activeDecisionId ?? null,
          outcome: 'WITHDRAWN',
          hazardId: row.__isNew ? null : row.id,
          targetStepId: row.processStepId,
          reason: '建议已改为不采纳或暂缓，已撤回未被人工修改且无其他采纳来源的物化危害行',
        });
      }
    } else {
      for (const sid of removedSuggIds) {
        itemReports.push({
          suggestionId: sid,
          suggestionType: 'HAZARD_CANDIDATE',
          decisionId: factById.get(sid)?.activeDecisionId ?? null,
          outcome: 'WITHDRAWN_KEPT_FOR_REVIEW',
          hazardId: row.__isNew ? null : row.id,
          targetStepId: row.processStepId,
          reason: '对应危害已被人工修改、仍有其他采纳来源或已填写控制/判定信息；已解除本建议来源关联并保留危害行，请人工核对',
        });
      }
    }
  }

  // 2. Active HAZARD_CANDIDATE facts (sorted by suggestionId for determinism).
  const hazardFacts = [...activeFacts.values()]
    .filter((f) => factTypeOf(f) === 'HAZARD_CANDIDATE')
    .sort((a, b) => a.suggestionId.localeCompare(b.suggestionId));

  for (const f of hazardFacts) {
    const sugg = suggById.get(f.suggestionId) ?? null;
    const content = f.value ?? {};
    const inputFacts = sugg?.inputFacts ?? {};
    const targetStepId = str(content.targetStepId) || str(inputFacts.stepId);
    const type = oneOf(content.hazardType || inputFacts.hazardType, HAZARD_TYPES);
    const description = str(content.description).trim().slice(0, 500);
    const candidateKey =
      str(content.candidateKey) ||
      str(inputFacts.candidateKey) ||
      `${type ?? 'UNKNOWN'}|${description}`;
    const isGuide =
      content.isNonBindingGuidelineReference === true || content.sourceKind === 'FDA_SEAFOOD_GUIDE_2022';
    const materializationKey = makeMaterializationKey(targetStepId, candidateKey);
    const materialIds = Array.isArray(content.materialIds)
      ? content.materialIds.filter((x): x is string => typeof x === 'string').slice(0, 30)
      : [];

    if (!stepMap.has(targetStepId)) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'HAZARD_CANDIDATE', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId: targetStepId || null,
        reason: '目标工序不存在或不属于本计划（可能已被重置草稿移除），未写入 Hazard',
      });
      continue;
    }
    if (!type || !description) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'HAZARD_CANDIDATE', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId,
        reason: '危害类型不在允许的 4 类之内或危害描述为空（常见于修改后采纳内容缺字段），未写入 Hazard',
      });
      continue;
    }

    let target = aliveRows().find(
      (r) => r.processStepId === targetStepId && readV3(r.originFacts)?.materializationKey === materializationKey,
    );
    if (!target) {
      target = aliveRows().find(
        (r) => r.processStepId === targetStepId && rowKeyOf(r) === candidateKey,
      );
    }

    if (!target) {
      newSeq += 1;
      const clientKey = `new:${newSeq}`;
      const justification = isGuide
        ? '由企业采纳水产品指南参考候选列入草稿（非约束性行业指南，非 21 CFR 123 法规正文）；指南不提供本步骤 S/L 分值，显著性待企业评价。'
        : '由企业采纳 V3 危害候选建议列入草稿；显著性（S/L）待企业评价或采纳独立显著性建议后写入。';
      const v3: V3Meta = {
        managedBy: 'V3_MATERIALIZATION',
        materializationKey,
        isNonBindingGuidelineReference: isGuide,
        hazardSources: {
          [f.suggestionId]: {
            decisionId: f.activeDecisionId,
            source: str(f.context.source) || null,
            knowledgeVersion: str(f.context.knowledgeVersion) || sugg?.knowledgeVersion || null,
          },
        },
        controlSources: {},
        appliedSnapshot: {},
        appliedSl: null,
        prevAutoLines: [],
        reviewNotes: [],
      };
      const origin: Record<string, unknown> = {
        conceptKey: candidateKey,
        sources: sugg && sugg.basisTitles.length
          ? sugg.basisTitles.slice(0, 12)
          : [`V3 危害候选建议采纳（来源分类：${str(content.sourceKind) || 'SCREENING'}）`],
        materials: materialIds,
      };
      const createdRow: SimRow = {
        id: `__tmp_${clientKey}`,
        processStepId: targetStepId,
        type,
        description,
        isLikelyToOccur: false,
        severity: 'PENDING',
        likelihood: 'PENDING',
        significance: 'PENDING',
        justification,
        requiresPreventiveControl: false,
        controlMethod: null,
        managementMode: 'AUTO',
        actionCriterion: null,
        otherCriterion: null,
        criticalLimit: null,
        ccpQ1CanBeControlledByPrp: null,
        ccpQ2HasSpecificControlMeasures: null,
        ccpQ3WillLaterStepPreventOrEliminate: null,
        ccpQ4CanStepPreventOrEliminate: null,
        monitoringTasks: null,
        originFacts: origin,
        __isNew: true,
        __dirty: true,
        __clientKey: clientKey,
      };
      v3.appliedSnapshot = snapshotRow(createdRow);
      writeV3(createdRow, v3);
      rows.push(createdRow);
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'HAZARD_CANDIDATE', decisionId: f.activeDecisionId,
        outcome: 'CREATED', clientKey, hazardId: null, targetStepId,
        reason: isGuide ? '已物化为草稿危害行（S/L 保持 PENDING，不代填指南分值）' : '已物化为草稿危害行（S/L 保持 PENDING）',
      });
    } else {
      const originV3 = readV3(target.originFacts);
      const v3: V3Meta = originV3 ?? {
        managedBy: 'V3_MATERIALIZATION',
        materializationKey,
        isNonBindingGuidelineReference: isGuide,
        linkedExisting: true,
        hazardSources: {},
        controlSources: {},
        appliedSnapshot: snapshotRow(target),
        appliedSl: null,
        prevAutoLines: [],
        reviewNotes: [],
      };
      const protectedFields: string[] = [];
      const previousSource = v3.hazardSources[f.suggestionId];
      v3.hazardSources[f.suggestionId] = {
        decisionId: f.activeDecisionId,
        source: str(f.context.source) || null,
        knowledgeVersion: str(f.context.knowledgeVersion) || sugg?.knowledgeVersion || null,
      };

      const before = canonicalJsonString(toUpdateData(target));
      if (!originV3) {
        // Pre-existing manual or legacy hazard: link for traceability, never overwrite fields.
        writeV3(target, v3);
        target.__dirty = true;
        itemReports.push({
          suggestionId: f.suggestionId, suggestionType: 'HAZARD_CANDIDATE', decisionId: f.activeDecisionId,
          outcome: 'LINKED_EXISTING', hazardId: target.__isNew ? null : target.id, clientKey: target.__clientKey,
          targetStepId,
          reason: '该工序已存在同概念危害记录（非本建议物化），已建立来源关联且不覆盖其 S/L、描述或控制字段，不重复建行',
        });
        continue;
      }

      const snap = v3.appliedSnapshot;
      if (!v3.linkedExisting && target.description !== description) {
        if (snap.description === undefined || target.description === snap.description) {
          target.description = description;
          snap.description = description;
          target.__dirty = true;
        } else {
          protectedFields.push('description');
        }
      }
      if (!v3.linkedExisting && target.type !== type) {
        if (snap.type === undefined || target.type === snap.type) {
          target.type = type;
          snap.type = type;
          target.__dirty = true;
        } else {
          protectedFields.push('type');
        }
      }
      v3.appliedSnapshot = snap;
      writeV3(target, v3);
      const changed = canonicalJsonString(toUpdateData(target)) !== before || !previousSource || previousSource.decisionId !== f.activeDecisionId;
      if (changed) target.__dirty = true;
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'HAZARD_CANDIDATE', decisionId: f.activeDecisionId,
        outcome: changed ? 'UPDATED' : 'UNCHANGED',
        hazardId: target.__isNew ? null : target.id, clientKey: target.__clientKey,
        targetStepId,
        ...(protectedFields.length
          ? { protectedFields, reason: `部分字段已被人工修改，已保留人工值：${protectedFields.join('、')}` }
          : {}),
      });
    }
  }

  // 3. Active SIGNIFICANCE_ASSESSMENT facts (older first, newest suggestion last).
  const sigFacts = [...activeFacts.values()]
    .filter((f) => factTypeOf(f) === 'SIGNIFICANCE_ASSESSMENT')
    .sort((a, b) => {
      const ga = suggById.get(a.suggestionId)?.generatedAt ?? '';
      const gb = suggById.get(b.suggestionId)?.generatedAt ?? '';
      if (ga !== gb) return ga.localeCompare(gb);
      return a.suggestionId.localeCompare(b.suggestionId);
    });

  const adoptedSigByCandidate = new Map<string, string[]>();
  for (const f of sigFacts) {
    const c = f.value ?? {};
    const ck = str(c.candidateKey) || str(c.candidateKey ?? '');
    const k = `${str(c.targetStepId)}|${ck}`;
    adoptedSigByCandidate.set(k, [...(adoptedSigByCandidate.get(k) ?? []), f.suggestionId]);
  }

  for (const f of sigFacts) {
    const sugg = suggById.get(f.suggestionId) ?? null;
    const content = f.value ?? {};
    const inputFacts = sugg?.inputFacts ?? {};
    const targetStepId = str(content.targetStepId) || str(inputFacts.stepId);
    const candidateKey = str(content.candidateKey) || str(inputFacts.candidateKey);
    const severity = oneOf(content.severity, SEVERITIES);
    const likelihood = oneOf(content.likelihood, LIKELIHOODS);

    if (!stepMap.has(targetStepId)) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'SIGNIFICANCE_ASSESSMENT', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId: targetStepId || null, reason: '目标工序不存在或不属于本计划，未写入显著性',
      });
      continue;
    }
    if (!severity || !likelihood) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'SIGNIFICANCE_ASSESSMENT', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId, reason: '建议内容缺少合法的 severity / likelihood 枚举值，未写入显著性',
      });
      continue;
    }

    const rawSig = oneOf(content.significance, SIGNIFICANCES);
    const significance = rawSig ?? matrixSignificanceOrPending(severity, likelihood);
    const candidates = aliveRows().filter((r) => r.processStepId === targetStepId);
    const desc = str(content.description).trim();
    const target = candidates.find(
      (r) =>
        (!!candidateKey &&
          (rowKeyOf(r) === candidateKey ||
            readV3(r.originFacts)?.materializationKey === makeMaterializationKey(targetStepId, candidateKey))) ||
        (!!desc && r.description === desc),
    );

    if (!target) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'SIGNIFICANCE_ASSESSMENT', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId,
        reason: '对应危害尚未写入草稿（未采纳对应危害候选或工序已不存在）；显著性建议不会单独新建危害行',
      });
      continue;
    }

    const v3Existing = readV3(target.originFacts);
    const slProtected = v3Existing?.appliedSl
      ? target.severity !== v3Existing.appliedSl.severity || target.likelihood !== v3Existing.appliedSl.likelihood
      : target.severity !== 'PENDING' || target.likelihood !== 'PENDING';

    const before = canonicalJsonString(toUpdateData(target));
    const v3: V3Meta = v3Existing ?? {
      managedBy: 'V3_MATERIALIZATION',
      materializationKey: candidateKey ? makeMaterializationKey(targetStepId, candidateKey) : '',
      hazardSources: {},
      controlSources: {},
      appliedSnapshot: {},
      appliedSl: null,
      prevAutoLines: [],
      reviewNotes: [],
    };

    if (slProtected) {
      // Non-destructive record of suggested S/L for UI hint only; never overwrite manual S/L.
      writeV3(target, v3, {
        v3SuggestedSl: { severity, likelihood, significance, suggestionId: f.suggestionId },
      });
      if (canonicalJsonString(toUpdateData(target)) !== before) target.__dirty = true;
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'SIGNIFICANCE_ASSESSMENT', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', hazardId: target.__isNew ? null : target.id, clientKey: target.__clientKey, targetStepId,
        protectedFields: ['severity', 'likelihood'],
        reason: '危害已有非本次物化的 S/L 值（人工填写或已被修改），已保留原 S/L，仅记录建议参考值供核对',
      });
      continue;
    }

    target.severity = severity;
    target.likelihood = likelihood;
    target.significance = significance;
    target.requiresPreventiveControl = significance === 'YES';
    target.isLikelyToOccur = likelihood !== 'RARE';
    const just = str(content.justification).trim();
    if (just) {
      const snapJust = v3.appliedSnapshot.justification;
      if (target.justification == null || target.justification === snapJust || target.justification.startsWith('由企业采纳')) {
        target.justification = just;
        v3.appliedSnapshot.justification = just;
      }
    }
    v3.appliedSl = { severity, likelihood };
    writeV3(target, v3);
    const v3Origin = asObj(target.originFacts);
    if (v3Origin) delete v3Origin.v3SuggestedSl;

    const changed = canonicalJsonString(toUpdateData(target)) !== before;
    if (changed) target.__dirty = true;
    const group = adoptedSigByCandidate.get(`${targetStepId}|${candidateKey}`) ?? [];
    itemReports.push({
      suggestionId: f.suggestionId, suggestionType: 'SIGNIFICANCE_ASSESSMENT', decisionId: f.activeDecisionId,
      outcome: changed ? 'UPDATED' : 'UNCHANGED',
      hazardId: target.__isNew ? null : target.id, clientKey: target.__clientKey, targetStepId,
      reason:
        group.length > 1
          ? `已写入草稿危害显著性（注意：同一步骤该危害共有 ${group.length} 条已采纳显著性建议，按最新生成顺序取最后一条，请核对是否只保留一条采纳）`
          : '已按企业采纳的显著性建议写入草稿危害 S/L 与显著性（未改动 CCP 管理方式与判定树作答）',
    });
  }

  // 4. Withdraw stale controlSources & compose controlMethod lines per hazard.
  for (const row of aliveRows()) {
    const v3 = readV3(row.originFacts);
    if (!v3 || !Object.keys(v3.controlSources).length) continue;
    let touched = false;
    for (const [sid, cs] of Object.entries(v3.controlSources)) {
      const f = factById.get(sid);
      const stillActive =
        !!f && f.status === 'CONFIRMED' && factTypeOf(f) === 'CONTROL_RECOMMENDATION' && cs.decisionId === f.activeDecisionId;
      if (!stillActive) {
        delete v3.controlSources[sid];
        touched = true;
      }
    }
    if (touched) {
      // Recompute controlMethod after removing withdrawn auto lines (keeps manual pieces).
      row.controlMethod = mergeAutoControlLines(row.controlMethod, v3.controlSources, v3);
      row.__dirty = true;
      writeV3(row, v3);
    }
  }

  const ctrlFacts = [...activeFacts.values()]
    .filter((f) => factTypeOf(f) === 'CONTROL_RECOMMENDATION')
    .sort((a, b) => a.suggestionId.localeCompare(b.suggestionId));

  for (const f of ctrlFacts) {
    const sugg = suggById.get(f.suggestionId) ?? null;
    const content = f.value ?? {};
    const inputFacts = sugg?.inputFacts ?? {};
    const targetStepId = str(content.targetStepId) || str(inputFacts.stepId);
    const candidateKey = str(content.candidateKey) || str(inputFacts.candidateKey);
    const controlCode = str(content.controlCode).trim();
    const controlName = str(content.controlName).trim() || controlCode;
    const pathwayId = str(content.pathwayId).trim();

    if (!stepMap.has(targetStepId) || !controlCode) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'CONTROL_RECOMMENDATION', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId: targetStepId || null,
        reason: !stepMap.has(targetStepId) ? '目标工序不存在或不属于本计划，未写入控制措施' : '建议内容缺少 controlCode，未写入控制措施',
      });
      continue;
    }

    const candidates = aliveRows().filter((r) => r.processStepId === targetStepId);
    const targetDesc = str(content.targetHazardDescription).trim();
    const target = candidates.find(
      (r) =>
        (!!candidateKey &&
          (rowKeyOf(r) === candidateKey ||
            readV3(r.originFacts)?.materializationKey === makeMaterializationKey(targetStepId, candidateKey))) ||
        (!!targetDesc && r.description === targetDesc),
    );

    if (!target) {
      itemReports.push({
        suggestionId: f.suggestionId, suggestionType: 'CONTROL_RECOMMENDATION', decisionId: f.activeDecisionId,
        outcome: 'SKIPPED', targetStepId,
        reason: '对应危害尚未写入草稿（请先采纳危害候选或在危害页录入后重试）；控制建议不会单独新建危害行',
      });
      continue;
    }

    const v3 = readV3(target.originFacts) ?? {
      managedBy: 'V3_MATERIALIZATION',
      materializationKey: candidateKey ? makeMaterializationKey(targetStepId, candidateKey) : '',
      hazardSources: {},
      controlSources: {},
      appliedSnapshot: {},
      appliedSl: null,
      prevAutoLines: [],
      reviewNotes: [],
    };
    const before = canonicalJsonString(toUpdateData(target));
    v3.controlSources[f.suggestionId] = {
      decisionId: f.activeDecisionId,
      line: controlName,
      lineKey: `${controlCode}|${pathwayId}`,
    };

    target.controlMethod = mergeAutoControlLines(target.controlMethod, v3.controlSources, v3);
    target.__dirty = true;
    writeV3(target, v3);
    const changed = canonicalJsonString(toUpdateData(target)) !== before;
    if (changed) target.__dirty = true;
    itemReports.push({
      suggestionId: f.suggestionId, suggestionType: 'CONTROL_RECOMMENDATION', decisionId: f.activeDecisionId,
      outcome: changed ? 'UPDATED' : 'UNCHANGED',
      hazardId: target.__isNew ? null : target.id, clientKey: target.__clientKey, targetStepId,
      reason: '控制措施名称已合并到危害 controlMethod（仅名称，可用于现有判定/导出）；管理方式、CCP 分类与关键限值均未代填，分类与验证仍待企业确认',
    });
  }

  // Refresh reviewNotes on V3-managed rows (e.g. withdrawn kept for review).
  for (const row of aliveRows()) {
    const v3 = readV3(row.originFacts);
    if (!v3) continue;
    const notes: string[] = [];
    if (Object.keys(v3.hazardSources).length === 0) {
      notes.push('该危害最初由 V3 建议物化，但其危害候选来源已全部撤回且危害被保留；请人工确认是否继续保留。');
    }
    if (v3.appliedSl && (row.severity !== v3.appliedSl.severity || row.likelihood !== v3.appliedSl.likelihood)) {
      notes.push('S/L 已被人工调整，后续重同步不会覆盖该人工 S/L。');
    }
    v3.reviewNotes = notes;
    const origin = asObj(row.originFacts);
    if (origin && notes.length !== ((asObj(origin.v3)?.reviewNotes as unknown[]) ?? []).length) {
      row.__dirty = true;
    }
    writeV3(row, v3);
  }

  // 5. EVIDENCE_GAP active facts stay tracked as draft facts (not Hazard columns).
  for (const f of [...activeFacts.values()]
    .filter((x) => factTypeOf(x) === 'EVIDENCE_GAP')
    .sort((a, b) => a.suggestionId.localeCompare(b.suggestionId))) {
    itemReports.push({
      suggestionId: f.suggestionId, suggestionType: 'EVIDENCE_GAP', decisionId: f.activeDecisionId,
      outcome: 'TRACKED_AS_FACT',
      targetStepId: str((f.value ?? {}).targetStepId) || str((f.value ?? {}).stepId) || null,
      reason: '证据缺口采纳项保留在当前修订草稿采纳项与草稿闭环面板中跟踪，不写入危害控制字段',
    });
  }

  const survivingNew = rows.filter((r) => r.__isNew);
  const creates = survivingNew.map((r) => ({ clientKey: r.__clientKey ?? '', data: toCreateData(r) }));
  const originalUpdateJson = new Map(
    input.existingHazards.map((h) => [h.id, canonicalJsonString(toUpdateData({ ...h, __isNew: false, __dirty: false, __clientKey: null }))]),
  );
  const updates = rows
    .filter(
      (r) =>
        !r.__isNew &&
        r.__dirty &&
        !deletedIds.has(r.id) &&
        canonicalJsonString(toUpdateData(r)) !== originalUpdateJson.get(r.id),
    )
    .map((r) => ({ hazardId: r.id, data: toUpdateData(r) }));
  const deletes = [...deletedIds].sort();

  // Keep item report outcomes consistent with real net writes (e.g. A->B then B->A in one batch).
  const updatedIds = new Set(updates.map((u) => u.hazardId));
  for (const r of itemReports) {
    if (r.outcome === 'UPDATED' && r.hazardId && !r.clientKey && !updatedIds.has(r.hazardId)) {
      r.outcome = 'UNCHANGED';
    }
  }

  // Compute summary for the given fact set (including unchanged reports).
  const summary = {
    createdCount: itemReports.filter((r) => r.outcome === 'CREATED').length,
    updatedCount: itemReports.filter((r) => r.outcome === 'UPDATED').length,
    deletedCount: deletes.length,
    linkedExistingCount: itemReports.filter((r) => r.outcome === 'LINKED_EXISTING').length,
    unchangedCount: itemReports.filter((r) => r.outcome === 'UNCHANGED' || r.outcome === 'TRACKED_AS_FACT').length,
    skippedCount: itemReports.filter((r) => r.outcome === 'SKIPPED').length,
    withdrawnCount: itemReports.filter((r) => r.outcome === 'WITHDRAWN' || r.outcome === 'WITHDRAWN_KEPT_FOR_REVIEW').length,
    pendingWriteCount: creates.length + updates.length + deletes.length,
  };

  return { creates, updates, deletes, itemReports, summary };
}
