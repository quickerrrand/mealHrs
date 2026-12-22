import type { RepositoryError } from "@mealhrs/contracts";

export type CustomerActionResult<T = null> = Readonly<{ ok: true; data: T }> | Readonly<{ ok: false; message: string }>;

/** API messages for user errors are safe to show; outages get a generic retry message. Never a fake success. */
export function customerActionError(error: RepositoryError, fallback: string): Readonly<{ ok: false; message: string }> {
  if (error.apiCode === "unauthenticated") return { ok: false, message: "Your session has ended. Sign in again to continue." };
  if (error.apiCode === "rate_limited") return { ok: false, message: "Too many attempts. Wait a few minutes and try again." };
  // API error envelopes carry user-facing text; a non-retryable "unavailable" is a deliberate refusal (e.g. the mock preview).
  const userFacing = (error.apiCode !== undefined && error.apiCode !== "internal") || (error.code === "unavailable" && !error.retryable);
  return { ok: false, message: userFacing && error.message ? error.message : fallback };
}
