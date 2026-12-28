import { NextResponse } from "next/server";
import { apiHandler } from "@/infra/apiHandler";
import { OrganizationError } from "@/modules/auth/organizations";

export function organizationApiHandler<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<NextResponse | Response>,
) {
  return apiHandler(async (...args: TArgs) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof OrganizationError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status },
        );
      }
      throw error;
    }
  });
}
