import { NextResponse } from "next/server";
import { apiHandler } from "@/infra/apiHandler";
import { PermissionError } from "@/modules/organizations/permissions";

/** Maps PermissionError (403 SoD/role, 404 hidden resource, 409 conflict) to JSON without leaking internals. */
export function permissionApiHandler<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<NextResponse | Response>,
) {
  return apiHandler(async (...args: TArgs) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof PermissionError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status },
        );
      }
      throw error;
    }
  });
}
