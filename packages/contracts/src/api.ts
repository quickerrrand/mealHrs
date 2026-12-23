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

/* ========================================================================== */
/* Phase 4 features: vendor catalog, onboarding, reviews, support, social,    */
/* account. Owned by the API features agent; additive only.                   */
/* ========================================================================== */

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const nullableText = (max: number) => z.string().trim().max(max).nullable();
const yyyyMmDd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const hhMm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour).");
const unique = (keys: readonly string[]) => new Set(keys.map((k) => k.toLowerCase())).size === keys.length;

export const fulfillmentModeSchema = z.enum(["delivery", "pickup"]);

/* ------------------------------ Vendor catalog ----------------------------- */

export const dishOptionGroupInputSchema = z
  .object({
    name: text(1, 60),
    required: z.boolean(),
    /** 1 = pick one; >1 = pick up to this many. */
    maxSelect: z.number().int().min(1).max(20),
    options: z
      .array(z.object({ name: text(1, 60), priceDeltaKobo: kobo }))
      .min(1)
      .max(30)
      .refine((items) => unique(items.map((o) => o.name)), "Option names must be unique in a group."),
  })
  .refine((g) => g.maxSelect <= g.options.length, { message: "maxSelect cannot exceed the number of options.", path: ["maxSelect"] });

const dishFields = {
  name: text(2, 120),
  description: text(0, 1000),
  category: text(2, 60),
  priceKobo: z.number().int().positive().max(100_000_000),
  /** https URL on an allowed image host (IMAGE_HOSTS) or a bundled /assets/ path; checked by the API. */
  imageUrl: text(1, 2048),
  /** null = the kitchen has not declared allergens (never shown as "none"). */
  allergens: z.array(text(1, 40)).max(20).nullable(),
  optionGroups: z.array(dishOptionGroupInputSchema).max(10).refine((items) => unique(items.map((g) => g.name)), "Option group names must be unique."),
  isAvailable: z.boolean().optional(),
};
export const vendorDishInputSchema = z.object(dishFields);
export type VendorDishInput = z.infer<typeof vendorDishInputSchema>;
export const vendorDishPatchSchema = z.object(dishFields).partial();
export type VendorDishPatch = z.infer<typeof vendorDishPatchSchema>;

export const vendorDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.string(),
  priceKobo: kobo,
  imageUrl: z.string(),
  allergens: z.array(z.string()).nullable(),
  optionGroups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      required: z.boolean(),
      maxSelect: z.number().int().positive(),
      options: z.array(z.object({ id: z.string(), name: z.string(), priceDeltaKobo: kobo })),
    }),
  ),
  isAvailable: z.boolean(),
  /** Restricted goods cannot be ordered while FEATURE_RESTRICTED_GOODS is off. */
  restricted: z.boolean(),
});
export type VendorDish = z.infer<typeof vendorDishSchema>;

export const mealDropCreateInputSchema = z
  .object({
    dishId: text(1, 128),
    title: text(3, 120),
    batchDate: yyyyMmDd,
    /** Must be in the future (checked by the API). */
    cutoffAt: isoDateTime,
    portionsMax: z.number().int().positive().max(10_000),
    maxPerOrder: z.number().int().positive().max(100),
  })
  .refine((d) => d.maxPerOrder <= d.portionsMax, { message: "maxPerOrder cannot exceed portionsMax.", path: ["maxPerOrder"] });
export type MealDropCreateInput = z.infer<typeof mealDropCreateInputSchema>;

export const mealDropPatchInputSchema = z.object({
  /** Must stay >= portions already reserved. */
  portionsMax: z.number().int().positive().max(10_000).optional(),
  cutoffAt: isoDateTime.optional(),
  /** cancelled is final and refunds every paid order of the drop. */
  status: z.enum(["open", "cancelled"]).optional(),
});
export type MealDropPatchInput = z.infer<typeof mealDropPatchInputSchema>;

export const vendorMealDropSchema = z.object({
  id: z.string(),
  dishId: z.string(),
  title: z.string(),
  batchDate: z.string(),
  cutoffAt: isoDateTime.nullable(),
  portionsMax: z.number().int(),
  portionsReserved: z.number().int(),
  maxPerOrder: z.number().int(),
  status: z.enum(["scheduled", "open", "locked", "completed", "cancelled"]),
});
export type VendorMealDrop = z.infer<typeof vendorMealDropSchema>;

export const vendorZoneInputSchema = z.object({
  areaId: text(1, 128),
  enabled: z.boolean(),
  deliveryFeeKobo: kobo.max(10_000_000),
  minimumOrderKobo: kobo.max(100_000_000),
  estimate: text(1, 40),
  immediateEnabled: z.boolean(),
  scheduledEnabled: z.boolean(),
});
export const vendorZonesInputSchema = z.object({
  zones: z.array(vendorZoneInputSchema).max(100).refine((items) => unique(items.map((zone) => zone.areaId)), "Each area can appear once."),
});
export type VendorZonesInput = z.infer<typeof vendorZonesInputSchema>;
export const vendorZoneSchema = vendorZoneInputSchema.extend({ name: z.string(), state: z.string() });
export type VendorZone = z.infer<typeof vendorZoneSchema>;

export const vendorStorefrontPatchSchema = z.object({
  description: text(0, 600).optional(),
  whatsAppPhone: e164PhoneSchema.nullable().optional(),
  pickupAddress: text(5, 200).nullable().optional(),
  pickupWindowNote: nullableText(200).optional(),
  fulfillmentModes: z.array(fulfillmentModeSchema).min(1).max(2).refine((items) => unique(items), "Duplicate mode.").optional(),
  acceptsOrders: z.boolean().optional(),
});
export type VendorStorefrontPatch = z.infer<typeof vendorStorefrontPatchSchema>;

export const vendorStorefrontSettingsSchema = z.object({
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  whatsAppPhone: z.string().nullable(),
  pickupAddress: z.string().nullable(),
  pickupWindowNote: z.string().nullable(),
  fulfillmentModes: z.array(fulfillmentModeSchema),
  acceptsOrders: z.boolean(),
});
export type VendorStorefrontSettings = z.infer<typeof vendorStorefrontSettingsSchema>;

/** Weekly hours in Africa/Lagos time. close <= open means the window runs past midnight. No days = no hours set. */
export const operatingHoursSchema = z.object({
  days: z
    .array(z.object({ day: z.number().int().min(0).max(6), open: hhMm, close: hhMm, closed: z.boolean() }))
    .max(7)
    .refine((items) => unique(items.map((d) => String(d.day))), "Each day can appear once."),
  specialClosureNote: nullableText(300),
});
export type OperatingHours = z.infer<typeof operatingHoursSchema>;

export const vendorCatalogResponseSchema = z.object({
  dishes: z.array(vendorDishSchema),
  mealDrops: z.array(vendorMealDropSchema),
  zones: z.array(vendorZoneSchema),
  storefront: vendorStorefrontSettingsSchema,
  hours: operatingHoursSchema,
});
export type VendorCatalogResponse = z.infer<typeof vendorCatalogResponseSchema>;

/* -------------------------------- Onboarding ------------------------------- */

export const vendorApplicationInputSchema = z.object({
  kitchenName: text(2, 80),
  category: text(2, 60),
  publicArea: text(2, 80),
  state: text(2, 40),
  areaIds: z.array(text(1, 128)).min(1).max(20).refine((items) => unique(items), "Duplicate area."),
  kitchenAddress: text(5, 200),
  cacNumber: nullableText(40).optional(),
  bankName: text(2, 60),
  accountNumber: z.string().regex(/^\d{10}$/, "Enter the 10-digit NUBAN account number."),
  accountName: text(2, 80),
  hygieneCertNumber: nullableText(60).optional(),
});
export type VendorApplicationInput = z.infer<typeof vendorApplicationInputSchema>;

export const vendorApplicationStatusSchema = z.enum(["submitted", "approved", "rejected", "changes_requested"]);

/** Bank details: only the last 4 digits ever leave the API. */
export const vendorApplicationSchema = z.object({
  id: z.string(),
  vendorId: z.string(),
  applicant: z.object({ id: z.string(), name: z.string() }),
  kitchenName: z.string(),
  category: z.string(),
  publicArea: z.string(),
  state: z.string(),
  areaIds: z.array(z.string()),
  status: vendorApplicationStatusSchema,
  reviewNote: z.string().nullable(),
  cacNumber: z.string().nullable(),
  hygieneCertNumber: z.string().nullable(),
  hygieneCertVerified: z.boolean(),
  bankName: z.string().nullable(),
  accountNumberLast4: z.string().nullable(),
  accountName: z.string().nullable(),
  submittedAt: isoDateTime,
  reviewedAt: isoDateTime.nullable(),
});
export type VendorApplication = z.infer<typeof vendorApplicationSchema>;

export const vendorApplicationReviewInputSchema = z.object({
  decision: z.enum(["approve", "reject", "request_changes"]),
  note: text(3, 1000),
  hygieneCertVerified: z.boolean().optional(),
});
export type VendorApplicationReviewInput = z.infer<typeof vendorApplicationReviewInputSchema>;

/* --------------------------------- Reviews --------------------------------- */

export const reviewInputSchema = z.object({ rating: z.number().int().min(1).max(5), comment: text(0, 1000) });
export type ReviewInput = z.infer<typeof reviewInputSchema>;

export const publicReviewSchema = z.object({
  id: z.string(),
  /** First name + last initial only. */
  authorName: z.string(),
  rating: z.number().int().min(1).max(5),
  comment: z.string(),
  createdAt: isoDateTime,
});
export type PublicReview = z.infer<typeof publicReviewSchema>;

export const vendorReviewsResponseSchema = z.object({
  items: z.array(publicReviewSchema),
  average: z.number().nullable(),
  count: z.number().int().nonnegative(),
});
export type VendorReviewsResponse = z.infer<typeof vendorReviewsResponseSchema>;

export const moderationReasonInputSchema = z.object({ reason: text(3, 500) });
export type ModerationReasonInput = z.infer<typeof moderationReasonInputSchema>;

/* ------------------------------ Support cases ------------------------------ */

export const supportCategorySchema = z.enum(["payment", "order_issue", "delivery", "account", "other"]);
export const supportCaseInputSchema = z.object({
  orderId: text(1, 128).optional(),
  category: supportCategorySchema,
  message: text(10, 2000),
});
export type SupportCaseInput = z.infer<typeof supportCaseInputSchema>;

export const supportResolutionSchema = z.enum(["refund_full", "refund_partial", "no_refund"]);
export const supportCaseSchema = z.object({
  id: z.string(),
  orderId: z.string().nullable(),
  orderReference: z.string().nullable(),
  category: supportCategorySchema,
  message: z.string(),
  status: z.enum(["open", "resolved"]),
  resolution: supportResolutionSchema.nullable(),
  resolutionNote: z.string().nullable(),
  refundId: z.string().nullable(),
  createdAt: isoDateTime,
  resolvedAt: isoDateTime.nullable(),
});
export type SupportCase = z.infer<typeof supportCaseSchema>;
/** Admin list rows add the customer's display name. */
export const adminSupportCaseSchema = supportCaseSchema.extend({ customerName: z.string() });
export type AdminSupportCase = z.infer<typeof adminSupportCaseSchema>;

export const supportResolveInputSchema = z
  .object({
    resolution: supportResolutionSchema,
    amountKobo: z.number().int().positive().optional(),
    note: text(3, 1000),
    idempotencyKey: z.uuid(),
  })
  .refine((r) => (r.resolution === "refund_partial") === (r.amountKobo !== undefined), {
    message: "amountKobo is required for a partial refund and only allowed then.",
    path: ["amountKobo"],
  });
export type SupportResolveInput = z.infer<typeof supportResolveInputSchema>;

/* ----------------------------- Account / admin ----------------------------- */

export const profilePatchInputSchema = z
  .object({ name: text(2, 80).optional(), email: z.email().max(200).nullable().optional() })
  .refine((p) => p.name !== undefined || p.email !== undefined, "Nothing to update.");
export type ProfilePatchInput = z.infer<typeof profilePatchInputSchema>;

export const addressPatchInputSchema = z.object({ isDefault: z.literal(true) });
export type AddressPatchInput = z.infer<typeof addressPatchInputSchema>;

export const userStatusInputSchema = z.object({ status: z.enum(["active", "restricted"]), reason: text(3, 500) });
export type UserStatusInput = z.infer<typeof userStatusInputSchema>;

/* ===================== Phase 4 money/worker: notifications and payouts ===================== */

export const notificationSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["order_paid", "order_update", "refund_processed"]),
  title: z.string(),
  body: z.string(),
  orderId: z.string().nullable(),
  readAt: isoDateTime.nullable(),
  createdAt: isoDateTime,
});
export type Notification = z.infer<typeof notificationSchema>;

/** GET /v1/notifications: the signed-in user's newest 50. POST /v1/notifications/:id/read → 204. */
export const notificationsResponseSchema = z.object({ items: z.array(notificationSchema) });
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

/* Payouts are legal-gated (FEATURE_PAYOUTS, OD-1): every endpoint is 403 feature_disabled while off. */

/** GET /v1/vendor/balance. available = owed on delivered orders not yet in a payout batch; pending = open orders. */
export const vendorBalanceSchema = z.object({
  currency: z.literal("NGN"),
  availableKobo: kobo,
  pendingKobo: kobo,
  asOf: isoDateTime,
});
export type VendorBalance = z.infer<typeof vendorBalanceSchema>;

export const payoutLineSchema = z.object({
  id: z.string().min(1),
  batchId: z.string().min(1),
  vendorId: z.string().min(1),
  amountKobo: kobo,
  currency: z.literal("NGN"),
  /** Drafts only until the settlement model is approved: no money moves. */
  status: z.literal("draft"),
  createdAt: isoDateTime,
});
export type PayoutLine = z.infer<typeof payoutLineSchema>;

/** GET /v1/vendor/payouts. */
export const payoutLinesResponseSchema = z.object({ items: z.array(payoutLineSchema) });
export type PayoutLinesResponse = z.infer<typeof payoutLinesResponseSchema>;

export const payoutBatchSchema = z.object({
  id: z.string().min(1),
  status: z.literal("draft"),
  totalKobo: kobo,
  currency: z.literal("NGN"),
  createdAt: isoDateTime,
  lines: z.array(payoutLineSchema),
});
export type PayoutBatch = z.infer<typeof payoutBatchSchema>;

/** POST /v1/admin/payout-batches → 201 (new) or 200 (same idempotencyKey) `{ batch }`. */
export const createPayoutBatchInputSchema = z.object({ idempotencyKey: z.uuid() });
export type CreatePayoutBatchInput = z.infer<typeof createPayoutBatchInputSchema>;
export const payoutBatchResponseSchema = z.object({ batch: payoutBatchSchema });
export type PayoutBatchResponse = z.infer<typeof payoutBatchResponseSchema>;

/** GET /v1/admin/payout-batches (newest first). Execute always returns 403 feature_disabled until OD-1. */
export const payoutBatchesResponseSchema = z.object({ items: z.array(payoutBatchSchema) });
export type PayoutBatchesResponse = z.infer<typeof payoutBatchesResponseSchema>;

export const myVendorApplicationResponseSchema = z.object({ application: vendorApplicationSchema.nullable() });
export type MyVendorApplicationResponse = z.infer<typeof myVendorApplicationResponseSchema>;
export const vendorApplicationListResponseSchema = z.object({ items: z.array(vendorApplicationSchema) });
export type VendorApplicationListResponse = z.infer<typeof vendorApplicationListResponseSchema>;

/* ========================================================================== */
/* Stored vendor posts, post social, and weekly meal plans (0030).            */
/* ========================================================================== */

/* ---------------------------------- Posts ---------------------------------- */

const postImageInputSchema = z.object({
  kind: z.literal("image"),
  /** https URL on an allowed image host (IMAGE_HOSTS) or a bundled /assets/ path; checked by the API. */
  src: text(1, 2048),
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
  alt: text(1, 240),
});
/** Photos and carousels only: there is no video upload pipeline yet. */
export const postMediaInputSchema = z.discriminatedUnion("kind", [
  postImageInputSchema,
  z.object({ kind: z.literal("carousel"), items: z.array(postImageInputSchema).min(2).max(4) }),
]);
export const postStatusSchema = z.enum(["draft", "scheduled", "published", "hidden"]);
export type PostStatus = z.infer<typeof postStatusSchema>;

const postFields = {
  caption: text(1, 2200),
  media: postMediaInputSchema,
  /** One of the kitchen's own offers; null clears the link. */
  linkedOfferId: text(1, 160).nullable().optional(),
  status: postStatusSchema,
  /** Required when status is 'scheduled'; must be in the future. */
  scheduledAt: z.iso.datetime({ offset: true }).nullable().optional(),
};
export const vendorPostInputSchema = z.object(postFields).strict();
export type VendorPostInput = z.infer<typeof vendorPostInputSchema>;
export const vendorPostPatchSchema = z.object(postFields).partial().strict();
export type VendorPostPatch = z.infer<typeof vendorPostPatchSchema>;

export const postCommentInputSchema = z.object({ body: text(1, 280) }).strict();
export type PostCommentInput = z.infer<typeof postCommentInputSchema>;
export const commentReactionInputSchema = z.object({ reaction: z.enum(["like", "love"]) }).strict();
export type CommentReactionInput = z.infer<typeof commentReactionInputSchema>;

/** Every post social read and write returns the post's current state for the signed-in viewer. */
export const postSocialSchema = z.object({
  likes: z.number().int().nonnegative(),
  liked: z.boolean(),
  commentsCount: z.number().int().nonnegative(),
  comments: z.array(
    z.object({
      id: z.string().min(1),
      /** First name and initial only. */
      author: z.string(),
      body: z.string(),
      createdAt: isoDateTime,
      likes: z.number().int().nonnegative(),
      loves: z.number().int().nonnegative(),
      viewerReaction: z.enum(["like", "love"]).nullable(),
      /** True when the signed-in viewer wrote it (and may delete it). */
      mine: z.boolean(),
    }),
  ),
});
export type PostSocial = z.infer<typeof postSocialSchema>;

/* ---------------------------- Weekly meal plans ---------------------------- */

export const weeklyPlanStatusSchema = z.enum(["draft", "published", "paused"]);
export const weeklyPlanDaySchema = z
  .object({
    /** 0 = Sunday … 6 = Saturday. */
    dayOfWeek: z.number().int().min(0).max(6),
    items: z.array(z.object({ dishId: text(1, 128), portions: z.number().int().min(1).max(100) }).strict()).min(1).max(20),
    fulfillmentStart: hhMm,
    fulfillmentEnd: hhMm,
  })
  .strict()
  .refine((day) => day.fulfillmentStart < day.fulfillmentEnd, { message: "The window must end after it starts.", path: ["fulfillmentEnd"] })
  .refine((day) => unique(day.items.map((item) => item.dishId)), { message: "Choose each dish once per day.", path: ["items"] });
export type WeeklyPlanDayInput = z.infer<typeof weeklyPlanDaySchema>;

const weeklyPlanFields = {
  name: text(2, 120),
  description: text(1, 2000),
  /** https URL on an allowed image host (IMAGE_HOSTS) or a bundled /assets/ path; checked by the API. */
  imageUrl: text(1, 2048),
  weeklyPriceKobo: z.number().int().positive().max(1_000_000_000),
  capacity: z.number().int().min(1).max(100_000),
  /** Hours before the start Monday 00:00 Africa/Lagos after which requests close. */
  enrollmentCutoffHours: z.number().int().min(1).max(168),
  days: z
    .array(weeklyPlanDaySchema)
    .max(7)
    .refine((days) => new Set(days.map((day) => day.dayOfWeek)).size === days.length, "Choose each weekday once."),
  fulfillmentModes: z
    .array(fulfillmentModeSchema)
    .min(1)
    .max(2)
    .refine((modes) => new Set(modes).size === modes.length, "Choose each fulfilment mode once."),
  status: weeklyPlanStatusSchema,
};
export const weeklyPlanInputSchema = z.object(weeklyPlanFields).strict();
export type WeeklyPlanInput = z.infer<typeof weeklyPlanInputSchema>;
export const weeklyPlanPatchSchema = z.object(weeklyPlanFields).partial().strict();
export type WeeklyPlanPatch = z.infer<typeof weeklyPlanPatchSchema>;

export const weeklyPlanRequestInputSchema = z
  .object({
    /** A future Monday (Africa/Lagos). */
    startWeek: yyyyMmDd,
    fulfillmentMode: fulfillmentModeSchema,
    areaId: text(1, 128).optional(),
    deliveryAddress: text(8, 500).optional(),
  })
  .strict();
export type WeeklyPlanRequestInput = z.infer<typeof weeklyPlanRequestInputSchema>;

/** Accepting is not payment: it reserves nothing and creates no order (payment is "Not available yet"). */
export const weeklyPlanDecisionInputSchema = z.object({ decision: z.enum(["accept", "decline"]) }).strict();
export type WeeklyPlanDecisionInput = z.infer<typeof weeklyPlanDecisionInputSchema>;
