import { z } from "zod";
import {
  asAreaId,
  asDishId,
  asMealDropId,
  asOfferId,
  asOrderId,
  asVendorId,
  type FulfillmentStatus,
  type Order,
  type OrderStatus,
  type PaymentStatus,
} from "@mealhrs/domain";

/*
 * Wire contract for the MealHrs HTTP API (v1). Money on the wire is integer kobo with an
 * explicit currency; the domain `Money` type stays display-only naira.
 */

const id = <T>(brand: (value: string) => T) => z.string().trim().min(1).max(128).transform(brand);
const kobo = z.number().int().nonnegative();
const isoDateTime = z.iso.datetime({ offset: true });

// Compile-time check that an enum schema matches its domain union exactly.
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const assertExact = <A, B>(check: Exact<A, B>) => check;

export const paymentStatusSchema = z.enum(["pending", "paid", "failed", "refund_pending", "refunded"]);
export const orderStatusSchema = z.enum(["pending_vendor", "confirmed", "preparing", "ready", "cancelled", "timed_out"]);
export const fulfillmentStatusSchema = z.enum([
  "scheduled",
  "preparing",
  "ready_for_dispatch",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
]);
assertExact<z.infer<typeof paymentStatusSchema>, PaymentStatus>(true);
assertExact<z.infer<typeof orderStatusSchema>, OrderStatus>(true);
assertExact<z.infer<typeof fulfillmentStatusSchema>, FulfillmentStatus>(true);

/* ---------------------------------- Errors --------------------------------- */

export const issueCodeSchema = z.enum([
  "unavailable",
  "sold_out",
  "cutoff_passed",
  "quantity_limit",
  "vendor_paused",
  "wrong_vendor",
  "not_eligible",
  "restricted",
]);
export const issueSchema = z.object({
  code: issueCodeSchema,
  offerId: z.string().optional(),
  message: z.string(),
});
export type Issue = z.infer<typeof issueSchema>;

/** Error code → HTTP status. Every API error body is `ApiError`. */
export const apiErrorStatus = {
  unauthenticated: 401,
  forbidden: 403,
  feature_disabled: 403,
  not_found: 404,
  validation_failed: 400,
  checkout_issues: 409,
  conflict: 409,
  rate_limited: 429,
  platform_frozen: 503,
  payments_unavailable: 503,
  sign_in_unavailable: 503,
  internal: 500,
} as const;
export type ApiErrorCode = keyof typeof apiErrorStatus;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(Object.keys(apiErrorStatus) as [ApiErrorCode, ...ApiErrorCode[]]),
    message: z.string(),
    issues: z.array(issueSchema).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/* ----------------------------------- Auth ---------------------------------- */

/** Nigerian mobile number in E.164 form, e.g. +2348031234567. */
export const e164PhoneSchema = z.string().trim().regex(/^\+234\d{10}$/, "Enter your number as +234 followed by 10 digits.");

export const authRoleSchema = z.enum(["customer", "vendor", "admin"]);
export type AuthRole = z.infer<typeof authRoleSchema>;

export const authUserSchema = z.object({
  id: z.string().min(1),
  role: authRoleSchema,
  vendorId: id(asVendorId).nullable(),
  name: z.string(),
  phone: z.string().nullable(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const otpRequestInputSchema = z.object({ phone: e164PhoneSchema });
export type OtpRequestInput = z.infer<typeof otpRequestInputSchema>;

export const otpRequestResponseSchema = z.object({
  sent: z.literal(true),
  /** Only when AUTH_DEV_CODES=1 outside production. */
  devCode: z.string().optional(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponseSchema>;

export const otpVerifyInputSchema = z.object({
  phone: e164PhoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code."),
  name: z.string().trim().min(2).max(80).optional(),
});
export type OtpVerifyInput = z.infer<typeof otpVerifyInputSchema>;

export const otpVerifyResponseSchema = z.object({
  user: authUserSchema,
  sessionToken: z.string().min(1),
  expiresAt: isoDateTime,
});
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponseSchema>;

export const meResponseSchema = z.object({ user: authUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

/* --------------------------------- Account --------------------------------- */

/** POST /v1/account/addresses body (matches the `addresses` table). */
export const addressInputSchema = z.object({
  label: z.string().trim().min(1, "Add a short label.").max(40),
  line1: z.string().trim().min(5, "Enter the full delivery address.").max(200),
  areaId: z.string().trim().min(1, "Select an area.").max(128),
  areaName: z.string().trim().min(1).max(80),
  isDefault: z.boolean().optional(),
});
export type AddressInput = z.infer<typeof addressInputSchema>;

/* --------------------------------- Checkout -------------------------------- */

export const quoteItemInputSchema = z.object({
  offerId: id(asOfferId),
  quantity: z.number().int().min(1).max(50),
  optionIds: z.array(z.string().min(1).max(128)).max(20).optional(),
});

const quoteFields = {
  vendorId: id(asVendorId),
  orderingMode: z.enum(["immediate", "meal_drop"]),
  mealDropId: id(asMealDropId).optional(),
  fulfillmentMode: z.enum(["delivery", "pickup"]),
  areaId: id(asAreaId).optional(),
  items: z.array(quoteItemInputSchema).min(1).max(50),
  tipKobo: kobo.optional(),
  cutlery: z.boolean().optional(),
};

const mealDropNeedsId = (value: { orderingMode: string; mealDropId?: unknown }) =>
  value.orderingMode !== "meal_drop" || value.mealDropId !== undefined;
const mealDropNeedsIdIssue = { message: "Meal Drop orders need a mealDropId.", path: ["mealDropId"] };

export const quoteInputSchema = z.object(quoteFields).refine(mealDropNeedsId, mealDropNeedsIdIssue);
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const eligibilityStatusSchema = z.enum(["eligible", "outside_area", "below_minimum", "mode_unavailable", "closed"]);

export const quoteSchema = z.object({
  currency: z.literal("NGN"),
  lines: z.array(
    z.object({
      offerId: id(asOfferId),
      dishId: id(asDishId),
      name: z.string(),
      quantity: z.number().int().positive(),
      unitKobo: kobo,
      lineKobo: kobo,
    }),
  ),
  subtotalKobo: kobo,
  deliveryFeeKobo: kobo,
  serviceFeeKobo: kobo,
  tipKobo: kobo,
  totalKobo: kobo,
  eligibility: z.object({ status: eligibilityStatusSchema, reason: z.string().optional() }),
  /** Checkout is allowed only when this is empty. */
  issues: z.array(issueSchema),
});
export type Quote = z.infer<typeof quoteSchema>;

export const checkoutInputSchema = z
  .object({
    ...quoteFields,
    idempotencyKey: z.uuid(),
    deliveryAddress: z.string().trim().min(8).max(300).optional(),
    deliveryNote: z.string().trim().max(300).optional(),
  })
  .refine(mealDropNeedsId, mealDropNeedsIdIssue)
  .refine((value) => value.fulfillmentMode !== "delivery" || value.deliveryAddress !== undefined, {
    message: "Delivery orders need a delivery address.",
    path: ["deliveryAddress"],
  });
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;

// shortcut: Order is trusted from our own API rather than re-validated field by field; add a full
// orderSchema if responses ever come from a less trusted source.
const orderSchema = z.custom<Order>((value) => typeof value === "object" && value !== null && "id" in value);

export const paymentProviderSchema = z.enum(["paystack", "simulator"]);

export const checkoutResponseSchema = z.object({
  order: orderSchema,
  payment: z.object({
    provider: paymentProviderSchema,
    authorizationUrl: z.url(),
    reference: z.string().min(1),
  }),
});
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/* --------------------------------- Payments -------------------------------- */

export const paymentStatusResponseSchema = z.object({
  reference: z.string().min(1),
  orderId: id(asOrderId),
  paymentStatus: paymentStatusSchema,
  orderStatus: orderStatusSchema,
});
export type PaymentStatusResponse = z.infer<typeof paymentStatusResponseSchema>;

export const simulatorCompleteInputSchema = z.object({ outcome: z.enum(["success", "failed"]) });
export type SimulatorCompleteInput = z.infer<typeof simulatorCompleteInputSchema>;

/* ------------------------------ Vendor / Admin ----------------------------- */

export const vendorOrderEventSchema = z.enum(["accept", "reject", "start_preparing", "mark_ready", "dispatch", "complete"]);
export const vendorOrderTransitionInputSchema = z.object({ event: vendorOrderEventSchema });
export type VendorOrderTransitionInput = z.infer<typeof vendorOrderTransitionInputSchema>;

export const adminRefundInputSchema = z.object({
  /** Omit for a full refund. */
  amountKobo: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.uuid(),
});
export type AdminRefundInput = z.infer<typeof adminRefundInputSchema>;

export const refundStatusSchema = z.enum(["pending", "processing", "processed", "failed"]);
export const refundResponseSchema = z.object({
  refund: z.object({ id: z.string().min(1), status: refundStatusSchema, amountKobo: kobo }),
});
export type RefundResponse = z.infer<typeof refundResponseSchema>;

export const platformStatusSchema = z.object({
  checkoutFrozen: z.boolean(),
  reason: z.string().nullable(),
  updatedAt: isoDateTime,
});
export type PlatformStatus = z.infer<typeof platformStatusSchema>;

export const killswitchInputSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().min(3).max(500),
});
export type KillswitchInput = z.infer<typeof killswitchInputSchema>;
