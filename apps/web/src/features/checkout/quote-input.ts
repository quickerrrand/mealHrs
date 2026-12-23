import type { CheckoutResponse, QuoteInput } from "@mealhrs/contracts";
import { ngn, type AreaId, type Money } from "@mealhrs/domain";
import type { StoredCart } from "@/features/cart/cart-store";

export type CheckoutChoices = Readonly<{
  fulfillmentMode: "delivery" | "pickup";
  areaId: AreaId;
  tipKobo: number;
  cutlery: boolean;
}>;

/** The cart as the server needs it: ids and quantities only. Prices are never sent (C-3). */
export function buildQuoteInput(cart: StoredCart, choices: CheckoutChoices): QuoteInput {
  return {
    vendorId: cart.vendorId,
    orderingMode: cart.orderingMode,
    ...(cart.orderingMode === "meal_drop" && cart.mealDropId ? { mealDropId: cart.mealDropId } : {}),
    fulfillmentMode: choices.fulfillmentMode,
    ...(choices.fulfillmentMode === "delivery" ? { areaId: choices.areaId } : {}),
    items: cart.items.map((item) => ({
      offerId: item.offerId,
      quantity: item.quantity,
      ...(item.optionIds?.length ? { optionIds: [...item.optionIds] } : {}),
    })),
    ...(choices.tipKobo > 0 ? { tipKobo: choices.tipKobo } : {}),
    ...(choices.cutlery ? { cutlery: true } : {}),
  };
}

/** Same checkout input ⇒ same idempotency key, so retries and reloads never create a second order (H-22). */
export const checkoutFingerprint = (input: QuoteInput, delivery: Readonly<{ address?: string; note?: string }>) =>
  JSON.stringify([input, delivery.address ?? "", delivery.note ?? ""]);

export const koboToMoney = (kobo: number): Money => ngn(kobo / 100);

/**
 * The payment simulator UI is off in production builds unless a staging/e2e server opts in with
 * PAYMENT_SIMULATOR_UI=1 (server-only, read at runtime). The API refuses simulator payments in production anyway.
 */
export const paymentSimulatorEnabled = (): boolean =>
  process.env.NODE_ENV !== "production" || process.env.PAYMENT_SIMULATOR_UI === "1";

/**
 * Where the browser may be sent after checkout (H-6): Paystack's hosted checkout over https, or our own
 * payment-result page for the non-production simulator. Anything else is refused.
 */
export function paymentRedirectFor(payment: CheckoutResponse["payment"], production = !paymentSimulatorEnabled()): string | null {
  if (payment.provider === "simulator") {
    return production ? null : `/checkout/payment-result?reference=${encodeURIComponent(payment.reference)}&simulated=1`;
  }
  try {
    const url = new URL(payment.authorizationUrl);
    return url.protocol === "https:" && url.hostname === "checkout.paystack.com" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
