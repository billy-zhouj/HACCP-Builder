import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProcessStep } from "@/infra/session";
import { db } from "@/infra/db";
import { evaluateDecisionTree, type DecisionTreeAnswers } from "@/domain/ccp/ccpDecisionTree";
import { apiHandler } from "@/infra/apiHandler";

async function getOwnedHazard(
  planId: string,
  productId: string,
  stepId: string,
  hazardId: string,
  userId: string
) {
  const step = await getOwnedProcessStep(planId, productId, stepId, userId);
  if (!step) return null;
  return db.hazard.findFirst({ where: { id: hazardId, processStepId: step.id } });
}

import { controlSchema } from '@/domain/screening/planControls';
import { assessmentSchema, manualSlAssessmentPatch } from '@/domain/screening/planAssessment';

const STRING_FIELDS = [
  "type",
  "description",
  "severity",
  "likelihood",
  "justification",
  "criticalLimit",
  "monitoringProcedure",
  "monitoringFrequency",
  "correctionAction",
  "verificationProcedure",
  "recordkeepingProcedure",
  "responsibleParty",
] as const;

// Codex 2022 revision (Annex IV, Figure 1) decision-tree answers.
const CCP_ANSWER_FIELDS = [
  "ccpQ1CanBeControlledByPrp",
  "ccpQ2HasSpecificControlMeasures",
  "ccpQ3WillLaterStepPreventOrEliminate",
  "ccpQ4CanStepPreventOrEliminate",
] as const;

export const PATCH = apiHandler(async (
  req: Request,
  { params }: { params: { id: string; productId: string; stepId: string; hazardId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedHazard(params.id, params.productId, params.stepId, params.hazardId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));

  // Mechanism-based suggestion (pure rules + this product's route graph; no reference document).
  if (body && typeof body === 'object' && body.applyMechanismSuggestion === true) {
    const { buildStepContexts } = await import('@/modules/screening/significanceContext');
    const { assessHazardSignificance } = await import('@/modules/screening/significanceEngine');
    const product = await db.product.findUniqueOrThrow({
      where: { id: params.productId },
      include: {
        ingredients: true,
        processSteps: { include: { hazards: { select: { description: true } } } },
      },
    });
    const ctx = buildStepContexts(product).get(owned.processStepId);
    if (!ctx) return NextResponse.json({ error: '工序上下文不存在' }, { status: 400 });
    const stepRow = product.processSteps.find((s) => s.id === owned.processStepId);
    const peers = (stepRow?.hazards ?? []).map((h) => h.description);
    const origin = (owned.originFacts && typeof owned.originFacts === 'object' ? owned.originFacts : {}) as Record<string, unknown>;
    const s = assessHazardSignificance(
      {
        type: owned.type,
        description: owned.description,
        conceptKey: typeof origin.conceptKey === 'string' ? origin.conceptKey : undefined,
      },
      ctx,
      peers,
    );
    const updated = await db.hazard.update({
      where: { id: owned.id },
      data: {
        severity: s.severity,
        likelihood: s.likelihood,
        significance: s.significance,
        justification: s.justification,
        isLikelyToOccur: s.likelihood !== 'RARE',
        requiresPreventiveControl: s.significance === 'YES',
        originFacts: {
          ...origin,
          mechanismSuggestion: {
            engineVersion: s.engineVersion,
            ruleCode: s.ruleCode,
            controlLocation: s.controlLocation,
            ...(s.suggestedControlMode ? { suggestedControlMode: s.suggestedControlMode } : {}),
            ...(s.downstreamControlMode ? { downstreamControlMode: s.downstreamControlMode } : {}),
            ...(s.downstreamStepNames.length ? { downstreamStepNames: s.downstreamStepNames } : {}),
            inherentSignificance: s.inherentSignificance,
            source: 'MECHANISM_RULES_NO_REFERENCE_DOC',
          },
        },
      },
    });
    return NextResponse.json(updated);
  }

  const control = controlSchema.safeParse(body);
  if (!control.success) return NextResponse.json({error:'管理方式或监控字段无效，每项限2000字，最多30组活动。'}, {status:400});
  const data: Record<string, unknown> = {...control.data};

  for (const f of STRING_FIELDS) {
    if (typeof body[f] === "string") data[f] = body[f];
  }
  if (('description' in data && data.description!==owned.description)||('type' in data && data.type!==owned.type)) data.originFacts=(await import('@prisma/client')).Prisma.DbNull;
  if (typeof body.isLikelyToOccur === "boolean") data.isLikelyToOccur = body.isLikelyToOccur;
  const assessment = assessmentSchema.safeParse(body);
  if (!assessment.success || 'requiresPreventiveControl' in body) return NextResponse.json({error:'请使用有效评价状态，旧版页面请刷新。'}, {status:400});
  Object.assign(data, assessment.data);
  const manualSl = manualSlAssessmentPatch(owned, {
    severity: assessment.data.severity,
    likelihood: assessment.data.likelihood,
    recalcSignificance: body?.recalcSignificance === true,
  });
  if (manualSl) {
    data.significance = manualSl.significance;
    data.requiresPreventiveControl = manualSl.requiresPreventiveControl;
    data.justification = manualSl.justification;
    if (typeof body.isLikelyToOccur !== 'boolean' && typeof manualSl.isLikelyToOccur === 'boolean') {
      data.isLikelyToOccur = manualSl.isLikelyToOccur;
    }
  } else if (assessment.data.significance) {
    data.requiresPreventiveControl = assessment.data.significance === 'YES';
  }

  let touchedAnswers = false;
  for (const f of CCP_ANSWER_FIELDS) {
    if (typeof body[f] === "boolean" || body[f] === null) {
      data[f] = body[f];
      touchedAnswers = true;
    }
  }

  // Re-run the CCP decision tree server-side on every answer update, so
  // ccpStatus is never trusted from the client (Principle 2).
  if (touchedAnswers) {
    const merged: DecisionTreeAnswers = {
      q1CanBeControlledByPrp:
        "ccpQ1CanBeControlledByPrp" in data
          ? (data.ccpQ1CanBeControlledByPrp as boolean | null)
          : owned.ccpQ1CanBeControlledByPrp,
      q2HasSpecificControlMeasures:
        "ccpQ2HasSpecificControlMeasures" in data
          ? (data.ccpQ2HasSpecificControlMeasures as boolean | null)
          : owned.ccpQ2HasSpecificControlMeasures,
      q3WillLaterStepPreventOrEliminate:
        "ccpQ3WillLaterStepPreventOrEliminate" in data
          ? (data.ccpQ3WillLaterStepPreventOrEliminate as boolean | null)
          : owned.ccpQ3WillLaterStepPreventOrEliminate,
      q4CanStepPreventOrEliminate:
        "ccpQ4CanStepPreventOrEliminate" in data
          ? (data.ccpQ4CanStepPreventOrEliminate as boolean | null)
          : owned.ccpQ4CanStepPreventOrEliminate,
    };
    const result = evaluateDecisionTree(merged);
    data.ccpStatus = result.status;
  }

  const updated = await db.hazard.update({ where: { id: owned.id }, data });
  return NextResponse.json(updated);
});

export const DELETE = apiHandler(async (
  _req: Request,
  { params }: { params: { id: string; productId: string; stepId: string; hazardId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const owned = await getOwnedHazard(params.id, params.productId, params.stepId, params.hazardId, user.id);
  if (!owned) return NextResponse.json({ error: "未找到" }, { status: 404 });

  await db.hazard.delete({ where: { id: owned.id } });
  return NextResponse.json({ ok: true });
});
