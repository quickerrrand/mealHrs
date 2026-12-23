import { describe, expect, it } from "vitest";
import * as api from "./api";
import {
  adminRefundInputSchema,
  apiErrorSchema,
  apiErrorStatus,
  authUserSchema,
  checkoutInputSchema,
  checkoutResponseSchema,
  killswitchInputSchema,
  otpRequestInputSchema,
  otpVerifyInputSchema,
  paymentStatusResponseSchema,
  platformStatusSchema,
  quoteInputSchema,
  quoteSchema,
  simulatorCompleteInputSchema,
  vendorOrderTransitionInputSchema,
} from "./api";

const uuid = "3f1c9a52-7b4e-4c1d-9a6f-2b8e5d7c1a90";
const quoteInput = {
  vendorId: "vendor-amaka",
  orderingMode: "immediate",
  fulfillmentMode: "pickup",
  items: [{ offerId: "offer-dish-1", quantity: 2 }],
};

describe("api error contract", () => {
  it("accepts known codes with issues and rejects unknown codes", () => {
    expect(
      apiErrorSchema.safeParse({
        error: { code: "checkout_issues", message: "Fix your cart", issues: [{ code: "sold_out", offerId: "o1", message: "Sold out" }] },
      }).success,
    ).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { code: "teapot", message: "x" } }).success).toBe(false);
    expect(apiErrorStatus.platform_frozen).toBe(503);
    expect(apiErrorStatus.unauthenticated).toBe(401);
  });
});

describe("auth contract", () => {
  it("requires E.164 Nigerian phones and 6-digit codes", () => {
    expect(otpRequestInputSchema.safeParse({ phone: "+2348031234567" }).success).toBe(true);
    expect(otpRequestInputSchema.safeParse({ phone: "08031234567" }).success).toBe(false);
    expect(otpVerifyInputSchema.safeParse({ phone: "+2348031234567", code: "123456" }).success).toBe(true);
    expect(otpVerifyInputSchema.safeParse({ phone: "+2348031234567", code: "12345" }).success).toBe(false);
  });

  it("parses users with nullable vendor and rejects unknown roles", () => {
    const user = { id: "u1", role: "vendor", vendorId: "vendor-amaka", name: "Amaka", phone: "+2348031234567" };
    expect(authUserSchema.parse(user).vendorId).toBe("vendor-amaka");
    expect(authUserSchema.safeParse({ ...user, vendorId: null }).success).toBe(true);
    expect(authUserSchema.safeParse({ ...user, role: "root" }).success).toBe(false);
  });
});

describe("quote and checkout contract", () => {
  it("accepts a minimal quote and rejects bad quantities or empty carts", () => {
    expect(quoteInputSchema.safeParse(quoteInput).success).toBe(true);
    expect(quoteInputSchema.safeParse({ ...quoteInput, items: [] }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...quoteInput, items: [{ offerId: "o", quantity: 0 }] }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...quoteInput, tipKobo: -1 }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...quoteInput, tipKobo: 10.5 }).success).toBe(false);
  });

  it("requires a mealDropId for Meal Drop orders", () => {
    expect(quoteInputSchema.safeParse({ ...quoteInput, orderingMode: "meal_drop" }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...quoteInput, orderingMode: "meal_drop", mealDropId: "drop-1" }).success).toBe(true);
  });

  it("checkout needs a uuid idempotency key and an address for delivery", () => {
    expect(checkoutInputSchema.safeParse({ ...quoteInput, idempotencyKey: uuid }).success).toBe(true);
    expect(checkoutInputSchema.safeParse({ ...quoteInput, idempotencyKey: "abc" }).success).toBe(false);
    const delivery = { ...quoteInput, fulfillmentMode: "delivery", areaId: "area-yaba", idempotencyKey: uuid };
    expect(checkoutInputSchema.safeParse(delivery).success).toBe(false);
    expect(checkoutInputSchema.safeParse({ ...delivery, deliveryAddress: "12 Herbert Macaulay Way, Yaba" }).success).toBe(true);
  });

  it("does not accept client-supplied prices or identity", () => {
    const parsed = checkoutInputSchema.parse({ ...quoteInput, idempotencyKey: uuid, totalNgn: 1, customerEmail: "x@y.z" });
    expect(parsed).not.toHaveProperty("totalNgn");
    expect(parsed).not.toHaveProperty("customerEmail");
  });

  it("parses quotes in kobo", () => {
    const quote = {
      currency: "NGN",
      lines: [{ offerId: "o1", dishId: "d1", name: "Jollof", quantity: 2, unitKobo: 450000, lineKobo: 900000 }],
      subtotalKobo: 900000,
      deliveryFeeKobo: 0,
      serviceFeeKobo: 30000,
      tipKobo: 0,
      totalKobo: 930000,
      eligibility: { status: "eligible" },
      issues: [],
    };
    expect(quoteSchema.safeParse(quote).success).toBe(true);
    expect(quoteSchema.safeParse({ ...quote, currency: "USD" }).success).toBe(false);
  });

  it("parses checkout responses with a payment handle", () => {
    const res = {
      order: { id: "order-1" },
      payment: { provider: "simulator", authorizationUrl: "http://localhost:3000/checkout/payment-result?reference=MH-1", reference: "MH-1" },
    };
    expect(checkoutResponseSchema.safeParse(res).success).toBe(true);
    expect(checkoutResponseSchema.safeParse({ ...res, payment: { ...res.payment, provider: "cash" } }).success).toBe(false);
  });
});

describe("payment, vendor and admin contracts", () => {
  it("validates payment status and simulator input", () => {
    expect(
      paymentStatusResponseSchema.safeParse({ reference: "MH-1", orderId: "order-1", paymentStatus: "paid", orderStatus: "pending_vendor" }).success,
    ).toBe(true);
    expect(
      paymentStatusResponseSchema.safeParse({ reference: "MH-1", orderId: "order-1", paymentStatus: "success", orderStatus: "pending_vendor" }).success,
    ).toBe(false);
    expect(simulatorCompleteInputSchema.safeParse({ outcome: "success" }).success).toBe(true);
    expect(simulatorCompleteInputSchema.safeParse({ outcome: "maybe" }).success).toBe(false);
  });

  it("validates vendor transitions, refunds and killswitch", () => {
    expect(vendorOrderTransitionInputSchema.safeParse({ event: "accept" }).success).toBe(true);
    expect(vendorOrderTransitionInputSchema.safeParse({ event: "teleport" }).success).toBe(false);
    expect(adminRefundInputSchema.safeParse({ reason: "Cold food", idempotencyKey: uuid }).success).toBe(true);
    expect(adminRefundInputSchema.safeParse({ amountKobo: 0, reason: "Cold food", idempotencyKey: uuid }).success).toBe(false);
    expect(killswitchInputSchema.safeParse({ enabled: true, reason: "Payment outage" }).success).toBe(true);
    expect(killswitchInputSchema.safeParse({ enabled: true }).success).toBe(false);
    expect(platformStatusSchema.safeParse({ checkoutFrozen: false, reason: null, updatedAt: "2026-12-22T10:00:00.000Z" }).success).toBe(true);
  });
});

describe("phase 4 feature contracts", () => {
  it("dish input: integer kobo, unique options, maxSelect within options, null allergens", () => {
    const dish = {
      name: "Jollof", description: "", category: "Rice", priceKobo: 450_000, imageUrl: "https://cdn.example.com/a.jpg", allergens: null,
      optionGroups: [{ name: "Protein", required: true, maxSelect: 1, options: [{ name: "Beef", priceDeltaKobo: 0 }] }],
    };
    expect(api.vendorDishInputSchema.safeParse(dish).success).toBe(true);
    expect(api.vendorDishInputSchema.safeParse({ ...dish, priceKobo: 1.5 }).success).toBe(false);
    const dup = { name: "P", required: false, maxSelect: 1, options: [{ name: "A", priceDeltaKobo: 0 }, { name: "a", priceDeltaKobo: 0 }] };
    expect(api.vendorDishInputSchema.safeParse({ ...dish, optionGroups: [dup] }).success).toBe(false);
    expect(api.vendorDishPatchSchema.safeParse({}).success).toBe(true);
  });
  it("hours, application, support resolution and profile rules", () => {
    expect(api.operatingHoursSchema.safeParse({ days: [{ day: 1, open: "24:00", close: "10:00", closed: false }], specialClosureNote: null }).success).toBe(false);
    expect(api.vendorApplicationInputSchema.shape.accountNumber.safeParse("012345678").success).toBe(false);
    const resolve = { resolution: "refund_partial", note: "Missing item", idempotencyKey: uuid };
    expect(api.supportResolveInputSchema.safeParse(resolve).success).toBe(false);
    expect(api.supportResolveInputSchema.safeParse({ ...resolve, amountKobo: 100 }).success).toBe(true);
    expect(api.profilePatchInputSchema.safeParse({}).success).toBe(false);
    expect(api.addressPatchInputSchema.safeParse({ isDefault: false }).success).toBe(false);
    // Bank details on the wire: only last4.
    expect(Object.keys(api.vendorApplicationSchema.shape)).not.toContain("accountNumber");
  });
});
