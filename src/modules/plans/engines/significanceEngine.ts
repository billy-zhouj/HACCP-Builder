// V3.0 Stage 2 shared significance engine adapter.
// Wraps the existing mechanism engine (assessHazardSignificance) without mutating
// screening/significanceEngine.ts or changing its frozen golden outputs, and
// normalizes the output into contract-compliant SIGNIFICANCE_ASSESSMENT drafts
// with explicit limitations and missing-evidence outputs.

import type { Intent } from '@/domain/plan/planIntent';
import { severityLabels, likelihoodLabels } from '@/domain/screening/planAssessment';
import {
  assessHazardSignificance,
  type SuggestedAssessment,
} from '@/modules/screening/significanceEngine';
import { buildStepContexts } from '@/modules/screening/significanceContext';
import type { EngineCandidate, EngineProduct, EngineSuggestionDraft } from './types';
import { extractConceptCode } from './types';

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

function placementText(a: SuggestedAssessment): string {
  if (a.controlLocation === 'REVIEW_REQUIRED') return '控制位置与分类待企业核实，不建议直接设点或降为 PRP';
  if (a.controlLocation === 'THIS_STEP') return `本步建议设 ${a.suggestedControlMode ?? 'OPRP'}（分类仍待企业按判定树确认）`;
  if (a.controlLocation === 'DOWNSTREAM') {
    const names = a.downstreamStepNames.length ? a.downstreamStepNames.join('、') : '下游相关工序';
    return `由下游同支路工序承接：${names}${a.downstreamControlMode ? `（下游参考方式 ${a.downstreamControlMode}）` : ''}`;
  }
  return '基础前提方案（PRP）管理，本步不设 OPRP/CCP';
}

const COMMON_LIMITATIONS = [
  '显著性为本步骤固有严重度×固有发生可能性的初步定性建议，未预扣下游杀菌或拦截效果，不能替代企业正式危害分析结论。',
  '控制位置与控制方式仅为判定树方向性提示；CCP 或 OPRP 分类、关键限值/行动准则须由企业补齐判定事实并经验证确认，不能由本建议直接确定。',
  '下游承接建议以承接工序完成控制分类确认、参数经验证且承接后不再发生交叉再污染为前提。',
  '若实际水分活度、暴露方式、冷链温度、时间或卫生条件与当前填报事实不符，本评估结果失效并需重新分析。',
];

const COMMON_MISSING_FACTS = [
  '企业自身或供应商历史检测/监测数据与实际发生频率记录',
  '目标消费人群（尤其敏感人群）与预期食用方式核实',
  '相关工艺参数（温度、时间、水分活度等）的实测或校准记录',
  '若引用下游承接控制：承接工序的确认报告、监控记录与防再污染证据',
];

export function wrapAssessmentAsSuggestion(params: {
  assessment: SuggestedAssessment;
  candidate: Pick<EngineCandidate, 'key' | 'type' | 'description'> | { key: string; type: string; description: string };
  product: EngineProduct;
  stepId: string;
  stepName: string;
  entryMode: Intent;
  knowledgeVersion: string;
  ruleVersion: string;
  sourceMode: 'CANDIDATE_ASSESSMENT' | 'LIVE_ASSESS_HAZARD_SIGNIFICANCE';
}): EngineSuggestionDraft {
  const { assessment: a, candidate: c, product, stepId, stepName, entryMode } = params;
  const conceptKey = extractConceptCode(c.key);
  const sigLabel = a.significance === 'YES' ? '显著' : '非显著';
  const rationale = `${c.description} 在「${stepName}」的固有风险初评：${sigLabel}（严重性 ${severityLabels[a.severity] ?? a.severity} × 发生可能性 ${likelihoodLabels[a.likelihood] ?? a.likelihood}）。${a.justification}`;

  return {
    entryMode,
    scope: { type: 'PROCESS_STEP', id: stepId, label: clip(`${stepName} · ${c.description}`, 200) },
    suggestionType: 'SIGNIFICANCE_ASSESSMENT',
    inputFacts: {
      logicalKey: `SIGNIFICANCE_ASSESSMENT|${stepId}|${c.key}`,
      productId: product.id,
      stepId,
      stepName,
      candidateKey: c.key,
      conceptKey,
      hazardType: c.type,
      description: c.description,
      engineVersion: a.engineVersion,
      ruleCode: a.ruleCode,
      sourceMode: params.sourceMode,
      knowledgeComponentsVersion: params.knowledgeVersion,
    },
    result: {
      kind: 'SIGNIFICANCE_ASSESSMENT',
      candidateKey: c.key,
      conceptKey,
      hazardType: c.type,
      description: c.description,
      targetStepId: stepId,
      targetStepName: stepName,
      severity: a.severity,
      likelihood: a.likelihood,
      significance: a.significance,
      inherentSignificance: a.inherentSignificance,
      engineVersion: a.engineVersion,
      ruleCode: a.ruleCode,
      controlLocation: a.controlLocation,
      ...(a.suggestedControlMode ? { suggestedControlMode: a.suggestedControlMode } : {}),
      ...(a.downstreamControlMode ? { downstreamControlMode: a.downstreamControlMode } : {}),
      downstreamStepIds: a.downstreamStepIds,
      downstreamStepNames: a.downstreamStepNames,
      justification: a.justification,
      placementSummary: placementText(a),
      applicationBoundary: '采纳后仅写入本修订草稿的建议采纳项（含 S/L 参考值与控制位置提示），不自动改写既有危害表行或批准 CCP 分类。',
    },
    rationale: clip(rationale, 4000),
    basis: [
      {
        sourceType: 'KNOWLEDGE_CARD',
        code: clip(a.engineVersion, 120),
        title: '机理显著性与控制位置评估引擎（D2 固有显著性 + 判定树落位）',
        locator: clip(`ruleCode=${a.ruleCode}；引擎版本=${a.engineVersion}`, 500),
      },
      {
        sourceType: 'PLAN_FACT',
        title: clip(`计划填报事实：产品「${product.name ?? product.id}」、工序「${stepName}」、配料 ${product.ingredients.length} 项`, 300),
        locator: clip(`stepId=${stepId}；productId=${product.id}`, 500),
      },
    ],
    assumptions: [
      '当前产品配料、工艺步骤名称、顺序/路线连接及填报条件代表拟建计划的实际工艺。',
      '危害性后果（严重性）与该物种/物料相关健康风险基准一致，暴露频率按本步固有状态初估。',
    ],
    limitations: COMMON_LIMITATIONS,
    missingFacts: COMMON_MISSING_FACTS,
    knowledgeVersion: params.knowledgeVersion,
    ruleVersion: params.ruleVersion,
  };
}

/**
 * Explicit live wrapper around assessHazardSignificance (used when an assessment
 * is requested on demand rather than taken from the screening candidate).
 */
export function assessCandidateSignificanceDraft(params: {
  candidate: { key: string; type: string; description: string };
  product: EngineProduct;
  stepId: string;
  stepName: string;
  entryMode: Intent;
  knowledgeVersion: string;
  ruleVersion: string;
}): EngineSuggestionDraft {
  const { product, stepId } = params;
  const ctx = buildStepContexts(product).get(stepId);
  if (!ctx) throw new Error(`工序 ${stepId} 不存在于产品 ${product.id}，无法评估显著性`);
  const peers = [
    ...(product.processSteps.find((s) => s.id === stepId)?.hazards ?? []).map((h) => h.description),
    params.candidate.description,
  ];
  const assessment = assessHazardSignificance(
    { type: params.candidate.type, description: params.candidate.description, conceptKey: extractConceptCode(params.candidate.key) },
    ctx,
    peers,
  );
  return wrapAssessmentAsSuggestion({
    ...params,
    candidate: params.candidate,
    assessment,
    sourceMode: 'LIVE_ASSESS_HAZARD_SIGNIFICANCE',
  });
}
