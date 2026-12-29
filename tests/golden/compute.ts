import JSZip from 'jszip';
import { buildHaccpPlanDocx } from '../../src/modules/export/planDocx';
import { buildSupportTemplatesDocx } from '../../src/modules/export/supportDocx';
import { buildPlanDocx } from '../../src/modules/export/legacyDocx';
import { modeFor, criterionFor, controlWarnings, tasksFor, legacyMonitoring, includeControl } from '../../src/domain/screening/planControls';
import { manualSlAssessmentPatch, matrixSignificanceOrPending, assessmentLabel } from '../../src/domain/screening/planAssessment';
import { evaluateDecisionTree, toAnswers } from '../../src/domain/ccp/ccpDecisionTree';
import { assessHazardSignificance } from '../../src/modules/screening/significanceEngine';
import { buildStepContexts, type ProductLike as SigProductLike } from '../../src/modules/screening/significanceContext';
import { screenPlan } from '../../src/modules/professional/professionalEngine';
import { separateInformation } from '../../src/modules/professional/facts/infoIdentity';
import { buildHaccpPlanModel } from '../../src/domain/plan/haccpPlanModel';
import { getGoldenFixture, GOLDEN_CASES, type GoldenCaseId } from './fixtures';

export { GOLDEN_CASES };
export type { GoldenCaseId };

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Ordered body block text snapshot (paragraphs and table cell texts), XML tags stripped. */
export async function docxTextSnapshot(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file('word/document.xml')!.async('string');
  const body = xml.match(/<w:body>([\s\S]*?)<\/w:body>/)?.[1] ?? '';
  const out: Array<{ kind: 'paragraph'; text: string } | { kind: 'table'; rows: string[][] }> = [];
  const re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
  for (const m of body.matchAll(re)) {
    const token = m[0];
    if (token.startsWith('<w:tbl>')) {
      const rows = [...token.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((r) =>
        [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) =>
          decodeXml([...c[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]).join('')),
        ),
      );
      out.push({ kind: 'table', rows });
    } else {
      const text = decodeXml([...token.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]).join(''));
      out.push({ kind: 'paragraph', text });
    }
  }
  return out;
}

type HazardRec = Record<string, any>;

function evaluateHazardBundle(plan: any) {
  const perHazard: unknown[] = [];
  for (const product of plan.products) {
    const ctxs = buildStepContexts(product as SigProductLike);
    for (const step of product.processSteps) {
      const peers = step.hazards.map((h: HazardRec) => h.description as string);
      for (const h of step.hazards as HazardRec[]) {
        perHazard.push({
          hazardId: h.id,
          stepId: step.id,
          mode: modeFor(h as never),
          criterion: criterionFor(h as never),
          include: includeControl(h as never),
          warnings: controlWarnings(h as never),
          tasks: tasksFor(h as never),
          legacyMonitoring: legacyMonitoring(h as never),
          label: assessmentLabel(h as { significance?: string; requiresPreventiveControl: boolean }),
          decisionTree: evaluateDecisionTree(toAnswers(h as never)),
          recalcPatch: manualSlAssessmentPatch(h as { severity: string; likelihood: string; justification?: string | null }, { recalcSignificance: true }),
          matrix: matrixSignificanceOrPending(h.severity, h.likelihood),
          mechanism: assessHazardSignificance({ type: h.type, description: h.description }, ctxs.get(step.id)!, peers),
        });
      }
    }
  }
  return perHazard;
}

function r1ScreeningBundle(plan: any) {
  const products = plan.products.map((p: any) => ({
    ...p,
    qualityContext: p.qualityContext ?? null,
    foodCategory: p.foodCategory ?? null,
    foodSubcategory: p.foodSubcategory ?? null,
  }));
  // Controlled PDF archive presence only changes the archive-integrity label embedded in check text;
  // normalize that label so snapshots are identical on clean clones and controlled hosts.
  const raw = JSON.stringify(screenPlan(products as never, { market: '中国境内', activity: '生产加工', asOf: '2026-06-01' } as never));
  return JSON.parse(raw.replace(/存档摘要一致|原件缺失或摘要不符/g, '存档摘要核验状态'));
}

function r3Bundle(mode: string, planEvidenceRows: any[], productIds: string[], scope: { tenant: string; enterprise: string; plan: string }) {
  // Mirrors src/app/api/plans/[id]/assessments/route.ts currentInfo() filtering and exclusion logic.
  const rows = [...planEvidenceRows].sort((a, b) => b.revision - a.revision);
  const seen = new Set<string>();
  const inputs = rows.map((row) => {
    const payload = row.payload as any;
    const { batch } = payload;
    const current = !seen.has(row.series);
    seen.add(row.series);
    const eligible = current && batch.source.tenant === scope.tenant && batch.source.enterprise === scope.enterprise && (!row.productId || productIds.includes(row.productId));
    const excluded = (row.decisions || [])
      .filter((d: any) => d.decision === 'dismiss')
      .map((d: any) => batch.claims[d.position]?.locator)
      .filter((x: unknown): x is string => Boolean(x));
    const excludedSet = new Set(excluded);
    const professional =
      payload.professional &&
      ({
        ...payload.professional,
        items: payload.professional.items.filter((x: any) => ![x.locator, x.basis, ...(x.refs || []).map((r: any) => r.locator)].some((k) => excludedSet.has(k))),
      } as typeof payload.professional);
    const cleanBatch = { ...batch, claims: batch.claims.filter((c: any) => !excludedSet.has(c.locator)) };
    return { id: row.id, planId: row.planId, excluded, series: row.series, revision: row.revision, productId: row.productId, current, eligible, payload: { ...payload, batch: cleanBatch, professional } };
  });
  const info = separateInformation(mode, inputs, scope);
  const savedAssessments = info.assessments.map((a) => ({
    identity: 'SYSTEM_ASSESSMENT',
    engine: a.engine,
    inputDigest: a.inputDigest,
    subject: a.subject,
    conclusion: a.conclusion,
    report: { ...a.report, basedOn: a.basedOn, comparedWith: a.comparedWith, adopted: false },
  }));
  return {
    evidenceSeries: planEvidenceRows.map((r) => ({ series: r.series, revision: r.revision, productId: r.productId, decisionCount: r.decisions.length })),
    excludedLocators: inputs.filter((f) => f.current).flatMap((f) => f.excluded).sort(),
    inputDigest: info.inputDigest,
    facts: info.facts,
    judgments: info.judgments,
    assessments: info.assessments,
    savedAssessments,
  };
}

export async function computeGolden(id: GoldenCaseId) {
  const fixture = getGoldenFixture(id);
  const plan: any = fixture.plan;
  const planDocx = await buildHaccpPlanDocx(plan);
  const goldenExportDate = new Date('2026-12-28T12:00:00.000Z');
  const supportAll = await buildSupportTemplatesDocx({
    companyName: JSON.parse(plan.facilityProfile || '{}').facilityName || plan.name,
    planName: plan.name,
    sops: plan.sops.map((s: any) => ({ id: s.id, templateKey: s.templateKey, title: s.title, content: s.content })),
    exportDate: goldenExportDate,
  });
  const supportSelected = await buildSupportTemplatesDocx({
    companyName: JSON.parse(plan.facilityProfile || '{}').facilityName || plan.name,
    planName: plan.name,
    sops: plan.sops.slice(0, 1).map((s: any) => ({ id: s.id, templateKey: s.templateKey, title: s.title, content: s.content })),
    exportDate: goldenExportDate,
  });
  const legacySource = {
    ...plan,
    recallContacts: plan.recallContacts || [],
    mockRecallRecords: plan.mockRecallRecords || [],
  };

  const out = {
    caseId: id,
    hazardEvaluation: evaluateHazardBundle(plan),
    r1Screening: r1ScreeningBundle(plan),
    haccpPlanSummary: (() => {
      const m = buildHaccpPlanModel(plan as never) as any;
      return { productCount: m.products?.length ?? null, companyName: m.companyName, planName: m.planName };
    })(),
    ...(fixture.planEvidenceRows
      ? { r3Evidence: r3Bundle(fixture.mode!, fixture.planEvidenceRows, plan.products.map((p: any) => p.id), fixture.scope!) }
      : {}),
    docx: {
      plan13: await docxTextSnapshot(planDocx),
      supportAll: await docxTextSnapshot(supportAll),
      supportSelected: await docxTextSnapshot(supportSelected),
      legacy: await docxTextSnapshot(await buildPlanDocx(legacySource as never)),
    },
  };
  // Canonical JSON roundtrip so Date/undefined never diverge from on-disk JSON.
  return JSON.parse(JSON.stringify(out));
}
