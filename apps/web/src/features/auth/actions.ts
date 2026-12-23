"use server";

import { otpVerifyInputSchema, type RepositoryError } from "@mealhrs/contracts";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { repositories } from "@/lib/repositories";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@/lib/session-cookie";
import { normalizeNigerianPhone, safeNextPath } from "./phone";

export type AuthActionResult = Readonly<{ ok: true; phone: string; devCode?: string }> | Readonly<{ ok: false; message: string }>;

const authErrorMessage = (error: RepositoryError) =>
  error.apiCode === "sign_in_unavailable" ? "Sign-in is not available yet."
  : error.apiCode === "rate_limited" ? "Too many attempts. Wait a few minutes and try again."
  : error.apiCode === "validation_failed" || error.apiCode === "unauthenticated" ? "That code is not correct or has expired."
  : "We couldn't reach MealHrs. Check your connection and try again.";

export async function requestOtpAction(rawPhone: string): Promise<AuthActionResult> {
  const phone = normalizeNigerianPhone(rawPhone);
  if (!phone) return { ok: false, message: "Enter a Nigerian mobile number, for example 0803 123 4567." };
  const result = await repositories.auth.requestOtp({ phone });
  if (!result.ok) return { ok: false, message: authErrorMessage(result.error) };
  // devCode is only returned by a non-production API with AUTH_DEV_CODES=1.
  return { ok: true, phone, ...(result.data.devCode ? { devCode: result.data.devCode } : {}) };
}

export async function verifyOtpAction(input: Readonly<{ phone: string; code: string; name?: string; next?: string }>): Promise<AuthActionResult> {
  const parsed = otpVerifyInputSchema.safeParse({ phone: input.phone, code: input.code, ...(input.name?.trim() ? { name: input.name.trim() } : {}) });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the code and try again." };
  const result = await repositories.auth.verifyOtp(parsed.data);
  if (!result.ok) return { ok: false, message: authErrorMessage(result.error) };
  (await cookies()).set(SESSION_COOKIE, result.data.sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  const fallback = result.data.user.role === "vendor" ? "/vendor" : result.data.user.role === "admin" ? "/admin" : "/profile";
  redirect(safeNextPath(input.next, fallback));
}

export async function signOutAction(): Promise<void> {
  // Revoke server-side first; the cookie is cleared even if the API is unreachable.
  await repositories.auth.logout();
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/auth");
}
