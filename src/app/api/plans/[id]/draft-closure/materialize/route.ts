import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { permissionApiHandler } from "@/modules/organizations/permissionRoute";
import { PermissionError } from "@/modules/organizations/permissions";
import { findForbiddenFieldsDeep } from "@/domain/plan/knowledgeVersion";
import { forbiddenGovernanceFields } from "@/domain/plan/suggestionContracts";
import { materializeDraftSuggestions } from "@/modules/plans/draftClosure.service";

export const POST = permissionApiHandler(
  async (req: Request, { params }: { params: { id: string } }) => {
    const user = await getCurrentUser();
    if (!user) throw new PermissionError(401, "UNAUTHORIZED", "未授权");

    const raw = await req.json().catch(() => ({}));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "请求体须为 JSON 对象");
    }
    const body = raw as Record<string, unknown>;
    const forbidden = findForbiddenFieldsDeep(body, forbiddenGovernanceFields);
    if (forbidden.length > 0) {
      throw new PermissionError(422, "FORBIDDEN_GOVERNANCE_FIELD", "本系统不管理企业内部复核或批准字段，请勿提交治理字段");
    }
    if (body.revisionId !== undefined && body.revisionId !== null && typeof body.revisionId !== "string") {
      throw new PermissionError(400, "INVALID_DECISION_PAYLOAD", "revisionId 须为字符串或 null");
    }

    const result = await materializeDraftSuggestions(db, user, {
      planId: params.id,
      revisionId: typeof body.revisionId === "string" && body.revisionId.trim() ? body.revisionId.trim() : null,
    });
    return NextResponse.json(result, { status: 200 });
  },
);
