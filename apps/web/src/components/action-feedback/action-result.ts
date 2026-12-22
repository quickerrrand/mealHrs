import type { ApiErrorCode, RepositoryError, Result } from "@mealhrs/contracts";
import type { z } from "zod";

/** What a server action hands back to the browser: data, or the API's message plus any field issues. */
export type ActionFailure = Readonly<{ ok: false; message: string; issues?: readonly string[]; code?: ApiErrorCode }>;
export type ActionResult<T> = Readonly<{ ok: true; data: T }> | ActionFailure;

export function fromRepositoryError(error: RepositoryError): ActionFailure {
  return {
    ok: false,
    message: error.message,
    ...(error.issues?.length ? { issues: error.issues.map((issue) => issue.message) } : {}),
    ...(error.apiCode ? { code: error.apiCode } : {}),
  };
}

export function fromZodError(error: z.ZodError): ActionFailure {
  return {
    ok: false,
    message: "Some fields need attention.",
    issues: error.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)),
    code: "validation_failed",
  };
}

export const toActionResult = <T>(result: Result<T>): ActionResult<T> =>
  result.ok ? { ok: true, data: result.data } : fromRepositoryError(result.error);
