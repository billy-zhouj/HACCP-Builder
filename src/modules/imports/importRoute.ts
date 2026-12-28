import { NextResponse } from "next/server";
import { apiHandler } from "@/infra/apiHandler";
import { ImportError } from "@/modules/imports/importPersistence";

/**
 * Wraps import route handlers so domain errors (404 cross-owner objects,
 * 409 duplicate anchor, 422 invalid/isolated input) keep their status and
 * stable code instead of becoming a generic 500.
 */
export function importApiHandler<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<NextResponse | Response>,
) {
  return apiHandler(async (...args: TArgs) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof ImportError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status },
        );
      }
      throw error;
    }
  });
}
