"use server";

import { checkoutInputSchema, quoteInputSchema, type Issue, type PaymentStatusResponse, type Quote, type RepositoryError } from "@mealhrs/contracts";
import { redirect } from "next/navigation";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";
import { paymentRedirectFor, paymentSimulatorEnabled } from "./quote-input";

export type QuoteActionResult = Readonly<{ ok: true; quote: Quote }> | Readonly<{ ok: false; message: string }>;
export type CheckoutActionResult = Readonly<{ ok: false; message: string; issues: readonly Issue[] }>;

const checkoutErrorMessage = (error: RepositoryError) =>
  error.apiCode === "checkout_issues" ? "Some items need attention before you can pay."
  : error.apiCode === "platform_frozen" ? "Checkout is paused right now. Your order was not placed."
  : error.apiCode === "payments_unavailable" ? "Payments are unavailable right now. You have not been charged; please try again later."
  : error.apiCode === "unauthenticated" ? "Your session has ended. Sign in again to continue."
  : "We couldn't start checkout. You have not been charged; please try again.";

/** Server-priced quote for the current cart. The browser never calls the API directly (H-19). */
export async function getQuoteAction(raw: unknown): Promise<QuoteActionResult> {
  const parsed = quoteInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Your order details look incomplete. Return to your order and try again." };
  const result = await repositories.commerce.quote(parsed.data);
  return result.ok ? { ok: true, quote: result.data } : { ok: false, message: "We couldn't price your order right now. Try again in a moment." };
}

/** Places the order with the caller's idempotency key, then redirects only to an allowed payment page. */
export async function checkoutAction(raw: unknown): Promise<CheckoutActionResult> {
  await requireRole("customer", "vendor", "admin");
  const parsed = checkoutInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check your order details.", issues: [] };
  const result = await repositories.commerce.checkout(parsed.data);
  if (!result.ok) return { ok: false, message: checkoutErrorMessage(result.error), issues: result.error.issues ?? [] };
  const target = paymentRedirectFor(result.data.payment);
  if (!target) return { ok: false, message: "We couldn't open a secure payment page. You have not been charged; please try again.", issues: [] };
  redirect(target);
}

export type PaymentStatusActionResult = Readonly<{ ok: true; status: PaymentStatusResponse }> | Readonly<{ ok: false; notFound: boolean }>;

export async function getPaymentStatusAction(reference: string): Promise<PaymentStatusActionResult> {
  await requireRole("customer", "vendor", "admin");
  const result = await repositories.commerce.getPaymentStatus(reference);
  return result.ok ? { ok: true, status: result.data } : { ok: false, notFound: result.error.code === "not_found" };
}

/** Non-production simulator only; the API refuses it in production as well. */
export async function completeSimulatedPaymentAction(reference: string, outcome: "success" | "failed"): Promise<boolean> {
  if (!paymentSimulatorEnabled()) return false;
  await requireRole("customer", "vendor", "admin");
  const result = await repositories.commerce.completeSimulatedPayment(reference, { outcome });
  return result.ok;
}
