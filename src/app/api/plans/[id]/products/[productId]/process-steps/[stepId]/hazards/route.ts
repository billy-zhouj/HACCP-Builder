import { NextResponse } from "next/server";
import { getCurrentUser, getOwnedProcessStep } from "@/lib/session";
import { db } from "@/lib/db";
import { apiHandler } from "@/lib/apiHandler";

export const POST = apiHandler(async (
  req: Request,
  { params }: { params: { id: string; productId: string; stepId: string } }
) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "未授权" }, { status: 401 });
  const step = await getOwnedProcessStep(params.id, params.productId, params.stepId, user.id);
  if (!step) return NextResponse.json({ error: "未找到" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  let originFacts;
  if(body.candidate===true){
    const product=await db.product.findUniqueOrThrow({where:{id:params.productId},include:{ingredients:true,processSteps:{orderBy:{order:'asc'},include:{hazards:true}}}});
    const engine=await import('@/lib/professionalEngine');
    const overrides=await (await import('@/lib/stepSemanticResolver')).buildStepOverrides([product]);
    const match=engine.screenProduct(product,undefined,overrides).steps.find(s=>s.stepId===step.id)?.candidates.find(c=>c.description===body.description&&c.type===body.type&&!c.existing);
    if(!match)return NextResponse.json({error:'候选已变化，请刷新'}, {status:409});
    originFacts={...engine.identifyCandidate(match.description),sources:match.basis,materials:match.materialIds};
  }
  const hazard = await db.hazard.create({
    data: {
      processStepId: step.id,
      ...(originFacts?{originFacts}:{}),
      type: body.type || "BIOLOGICAL",
      description: body.description || "新危害",
    },
  });
  return NextResponse.json(hazard, { status: 201 });
});
