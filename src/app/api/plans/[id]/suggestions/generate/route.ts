import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { PermissionError } from "@/modules/organizations/permissions";
import { forbiddenGovernanceFields } from "@/domain/plan/suggestionContracts";
import { findForbiddenFieldsDeep } from "@/domain/plan/knowledgeVersion";
import { generateRevisionSuggestions } from "@/modules/plans/suggestionGeneration.service";

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) throw new PermissionError(401, "UNAUTHORIZED", "未授权");
    const rawBody = await req.json().catch(() => ({}));
    const body: Record<string, unknown> =
      rawBody === null || rawBody === undefined
        ? {}
        : typeof rawBody === "object" && !Array.isArray(rawBody)
          ? (rawBody as Record<string, unknown>)
          : (() => { throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "请求体必须为 JSON 对象"); })();

    const badGov = findForbiddenFieldsDeep(body, forbiddenGovernanceFields);
    if (badGov.length) {
      throw new PermissionError(422, "FORBIDDEN_GOVERNANCE_FIELD", "本系统不管理企业内部复核或批准字段");
    }
    const productId = body.productId;
    const revisionId = body.revisionId;
    if (productId !== undefined && productId !== null && typeof productId !== "string") {
      throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "productId 必须为字符串");
    }
    if (revisionId !== undefined && revisionId !== null && typeof revisionId !== "string") {
      throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "revisionId 必须为字符串");
    }

    const result = await generateRevisionSuggestions(db, user, {
      planId: params.id,
      productId: (productId as string | undefined) ?? null,
      revisionId: (revisionId as string | undefined) ?? null,
    });
    return NextResponse.json(result, { status: 201 });
  },
);
