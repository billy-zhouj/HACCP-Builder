// V3.0 Stage 2 shared hazard candidate engine adapter.
// Reuses the converged screening report produced by screenProductsWithPlanContext
// (which includes mechanism/packaging/tea passes and non-binding guideline/CFR
// post-passes) without touching frozen screenPlan golden snapshots.

import type { Intent } from '@/domain/plan/planIntent';
import { seafoodGuideSourceMeta } from '@/modules/screening/seafoodGuideHazards';
import type { EngineCandidate, EngineProduct, EngineSuggestionDraft, EngineStepReport } from './types';
import { extractConceptCode } from './types';

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

function classifySource(c: EngineCandidate): {
  sourceKind: 'FDA_SEAFOOD_GUIDE_2022' | 'CFR_KNOWLEDGE' | 'SCREENING_ENGINE';
  isGuide: boolean;
} {
  const isGuide = c.basis.some((b) => b.includes('FDA 水产品指南'));
  const hasCfr = c.basis.some((b) => /21 CFR|9 CFR|Part 123|Part 120|Part 417/.test(b));
  return {
    sourceKind: isGuide ? 'FDA_SEAFOOD_GUIDE_2022' : hasCfr ? 'CFR_KNOWLEDGE' : 'SCREENING_ENGINE',
    isGuide,
  };
}

export function buildHazardCandidateDraft(params: {
  candidate: EngineCandidate;
  stepReport: EngineStepReport;
  product: EngineProduct;
  entryMode: Intent;
  knowledgeVersion: string;
  ruleVersion: string;
}): EngineSuggestionDraft {
  const { candidate: c, stepReport, product, entryMode, knowledgeVersion, ruleVersion } = params;
  const stepModel = product.processSteps.find((s) => s.id === stepReport.stepId);
  const stepName = stepModel?.name ?? stepReport.stepId;
  const conceptKey = extractConceptCode(c.key);
  const { sourceKind, isGuide } = classifySource(c);

  const basis: EngineSuggestionDraft['basis'] = isGuide
    ? [
        {
          sourceType: 'GUIDELINE',
          code: 'FDA-SEAFOOD-GUIDE-2022',
          title: clip('FDA Fish and Fishery Products Hazards and Controls Guidance（2022 年 6 月版）', 300),
          locator: clip(c.basis.find((b) => b.includes('表3-') || b.includes('PDF')) ?? seafoodGuideSourceMeta.url, 500),
        },
        {
          sourceType: 'GUIDELINE',
          code: 'FDA-SEAFOOD-GUIDE-2022-NATURE',
          title: clip('参考性质说明：非约束性行业指导文件，不是 21 CFR 123 法规正文', 300),
          locator: clip(seafoodGuideSourceMeta.url, 500),
        },
      ]
    : [];

  for (const line of c.basis.slice(0, isGuide ? 8 : 12)) {
    basis.push({
      sourceType: isGuide ? 'GUIDELINE' : 'KNOWLEDGE_CARD',
      ...(line.match(/^([A-Z]{2,6}-\d+|[A-Z]+-\d+)\b/)?.[1] ? { code: line.match(/^([A-Z]{2,6}-\d+|[A-Z]+-\d+)\b/)![1] } : {}),
      title: clip(line, 300),
      locator: clip(`初筛候选依据原文（步骤：${stepName}）`, 500),
    });
  }
  basis.push({
    sourceType: 'PLAN_FACT',
    title: clip(`计划填报事实：产品「${product.name ?? product.id}」、步骤「${stepName}」、原料 ${product.ingredients.map((m) => m.name).slice(0, 8).join('、') || '未填'}`, 300),
    locator: clip(`stepId=${stepReport.stepId}；productId=${product.id}`, 500),
  });

  const limitations = [
    '危害候选仅代表潜在危害线索：有候选不等于危害已存在或显著，未匹配或候选为空也不代表无危害。',
    '采纳本危害候选只表示同意将其作为候选危害写入本修订草稿的建议采纳项，不表示采纳显著性分级、控制措施或 CCP 分类（后两者如有独立建议需分别决策）。',
    '决策写入位置为修订级 FieldFact（field=v3.suggestion, scope=suggestionId），随修订冻结纳入快照；不会绕过草稿直接改写历史版本。',
  ];
  if (isGuide) {
    limitations.unshift(
      '指南参考性质：本候选源自 FDA 2022 年 6 月版水产品危害与控制指南，属非约束性参考指南，不是 21 CFR 123 法规正文，也不替代法定强制要求。',
      '指南标记仅提示物种/加工相关潜在危害线索；指南不提供本企业特定步骤的 S/L 分值，本危害候选不附带预填 S/L，显著性须由企业评价。',
    );
  } else if (!c.assessment) {
    limitations.push('该候选未附带机理分级建议（assessment），系统不预填严重度与可能性。');
  }
  if (c.existing) {
    limitations.push('当前危害表中已存在同一概念的危害记录；请核对后决定是否仍需在草稿建议项中单独保留或去重。');
  }

  const missingFacts = [
    '危害是否在本步骤实际存在的企业证据（供应商规格书、批次检测报告、现场观察或历史偏差记录）',
  ];
  if (!product.intendedUse?.trim()) missingFacts.push('产品预期用途（生食/熟制后食用等）');
  if (!product.intendedConsumer?.trim()) missingFacts.push('目标消费人群（是否含敏感人群）');
  if (!product.shelfLifeAndStorage?.trim()) missingFacts.push('保质期与储存温度条件');
  if (!product.ingredients.length) missingFacts.push('产品配方原料清单');
  if (isGuide) {
    missingFacts.push('物种准确中文名/拉丁学名、捕捞海域或养殖方式与饵料信息', '是否去内脏、食用前加工方式及包装/低氧包装状态');
  }

  return {
    entryMode,
    scope: { type: 'PROCESS_STEP', id: stepReport.stepId, label: clip(`${stepName} · ${c.description}`, 200) },
    suggestionType: 'HAZARD_CANDIDATE',
    inputFacts: {
      logicalKey: `HAZARD_CANDIDATE|${stepReport.stepId}|${c.key}`,
      productId: product.id,
      stepId: stepReport.stepId,
      stepName,
      candidateKey: c.key,
      conceptKey,
      hazardType: c.type,
      description: c.description,
      materialIds: c.materialIds,
      sourceKind,
      isNonBindingGuidelineReference: isGuide,
      hasMechanismAssessment: Boolean(c.assessment),
      existingInHazardTable: c.existing,
    },
    result: {
      kind: 'HAZARD_CANDIDATE',
      candidateKey: c.key,
      conceptKey,
      hazardType: c.type,
      description: c.description,
      targetStepId: stepReport.stepId,
      targetStepName: stepName,
      materialIds: c.materialIds,
      sourceKind,
      isNonBindingGuidelineReference: isGuide,
      existingInHazardTable: c.existing,
      relatedSignificanceLogicalKey: c.assessment ? `SIGNIFICANCE_ASSESSMENT|${stepReport.stepId}|${c.key}` : null,
      applicationBoundary: '采纳/修改后采纳后写入当前修订草稿的 v3.suggestion FieldFact（含本 result 内容），原始建议行不修改，未采纳前不写入草稿。',
    },
    rationale: isGuide
      ? `依据 FDA 2022 年 6 月版《Fish and Fishery Products Hazards and Controls Guidance》表 3-2/3-3/3-4 的物种或加工标记（非约束性参考、非 21 CFR 123 法规正文），在产品「${product.name ?? ''}」的工序「${stepName}」提示核对危害「${c.description}」。是否列入由企业结合原料品种与工艺事实决定。`
      : `收敛现有危害初筛链路（screeningService，含机理/包材/专项与法规核对上下文）在产品「${product.name ?? ''}」工序「${stepName}」给出候选「${c.description}」：${clip(c.basis[0] ?? '基于工序与原料特征的内部初筛规则', 300)}`,
    basis: basis.slice(0, 30),
    assumptions: isGuide
      ? ['产品物种/原料名称与指南表 3-2/3-3 对应物种组大致匹配（市场名匹配存在别名误差风险，需核对拉丁学名）。']
      : ['当前工序名称、原料配料及填报的工艺/包装条件与本步实际生产情况基本一致。'],
    limitations: limitations.map((s) => clip(s, 500)),
    missingFacts: missingFacts.map((s) => clip(s, 500)),
    knowledgeVersion,
    ruleVersion,
  };
}

export function buildHazardCandidateDrafts(params: {
  report: { steps: EngineStepReport[] };
  product: EngineProduct;
  entryMode: Intent;
  knowledgeVersion: string;
  ruleVersion: string;
}): EngineSuggestionDraft[] {
  const out: EngineSuggestionDraft[] = [];
  for (const step of params.report.steps) {
    for (const candidate of step.candidates) {
      out.push(
        buildHazardCandidateDraft({
          candidate,
          stepReport: step,
          product: params.product,
          entryMode: params.entryMode,
          knowledgeVersion: params.knowledgeVersion,
          ruleVersion: params.ruleVersion,
        }),
      );
    }
  }
  return out;
}
