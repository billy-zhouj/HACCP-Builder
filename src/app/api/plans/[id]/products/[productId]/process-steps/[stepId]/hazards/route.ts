import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProcessStep } from "@/infra/session";
import { db } from "@/infra/db";
import { apiHandler } from "@/infra/apiHandler";
import { resolveCandidateAccept } from "@/modules/screening/candidateAccept";

export const POST = apiHandler(async (
  req: Request,
  { params }: { params: { id: string; productId: string; stepId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const step = await getOwnedProcessStep(params.id, params.productId, params.stepId, user.id);
  if (!step) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const rawBody = await req.json().catch(() => null);
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 400 });
  }
  const body = rawBody as Record<string, unknown>;
  const MANUAL_TYPES = ["BIOLOGICAL", "CHEMICAL", "PHYSICAL", "RADIOLOGICAL"];
  if (
    body.candidate !== true &&
    (typeof body.type !== "string" || !MANUAL_TYPES.includes(body.type) || typeof body.description !== "string" || !body.description.trim())
  ) {
    return NextResponse.json({ error: "危害类型或描述缺失" }, { status: 400 });
  }
  let originFacts;
  let createType: string = body.type as string;
  let createDescription: string = body.description as string;
  let suggestion: import('@/modules/screening/significanceEngine').SuggestedAssessment | undefined;

  if (body.candidate === true) {
    const product = await db.product.findUniqueOrThrow({
      where: { id: params.productId },
      include: { ingredients: true, processSteps: { orderBy: { order: 'asc' }, include: { hazards: true } } },
    });
    const planRow = await db.plan.findUniqueOrThrow({
      where: { id: params.id },
      select: { facilityProfile: true },
    });
    // Same screening service & context as GET ?include=screening.
    const report = (await (await import('@/modules/screening/screeningService')).screenProductsWithPlanContext(
      [product],
      params.id,
      planRow.facilityProfile,
    ))[0];
    const candidates = report?.steps.find((s) => s.stepId === step.id)?.candidates ?? [];
    const fullHazards = product.processSteps.find((s) => s.id === step.id)?.hazards ?? [];
    const decision = resolveCandidateAccept(candidates, body, fullHazards);

    if (decision.kind === 'not_found') {
      return NextResponse.json({ error: '候选已变化，请刷新' }, { status: 409 });
    }
    // Idempotent: already recorded (or equivalent wording) -> return existing row.
    if (decision.kind === 'existing') {
      return NextResponse.json({ ...decision.hazard, alreadyExists: true }, { status: 200 });
    }

    const engine = await import('@/modules/professional/professionalEngine');
    const match = decision.candidate;
    originFacts = {
      ...engine.identifyCandidate(match.description),
      conceptKey: decision.conceptKey,
      sources: match.basis,
      materials: match.materialIds,
    };
    createType = match.type;
    createDescription = match.description;
    suggestion = match.assessment;
  }

  if (suggestion) {
    originFacts = {
      ...(originFacts ?? {}),
      mechanismSuggestion: {
        engineVersion: suggestion.engineVersion,
        ruleCode: suggestion.ruleCode,
        controlLocation: suggestion.controlLocation,
        ...(suggestion.suggestedControlMode ? { suggestedControlMode: suggestion.suggestedControlMode } : {}),
        ...(suggestion.downstreamControlMode ? { downstreamControlMode: suggestion.downstreamControlMode } : {}),
        ...(suggestion.downstreamStepNames.length ? { downstreamStepNames: suggestion.downstreamStepNames } : {}),
        inherentSignificance: suggestion.inherentSignificance,
        source: 'MECHANISM_RULES_NO_REFERENCE_DOC',
      },
    };
  }

  const hazard = await db.hazard.create({
    data: {
      processStepId: step.id,
      ...(originFacts ? { originFacts } : {}),
      type: createType,
      description: createDescription,
      ...(suggestion
        ? {
            severity: suggestion.severity,
            likelihood: suggestion.likelihood,
            significance: suggestion.significance,
            justification: suggestion.justification,
            isLikelyToOccur: suggestion.likelihood !== 'RARE',
            requiresPreventiveControl: suggestion.significance === 'YES',
          }
        : {}),
    },
  });
  return NextResponse.json(hazard, { status: 201 });
});
