import { asAreaId, asDishId, asMealDropId, asOfferId, asVendorId, ngn } from "@mealhrs/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredCart } from "@/features/cart/cart-store";
import { buildQuoteInput, checkoutFingerprint, paymentRedirectFor, paymentSimulatorEnabled } from "./quote-input";

const cart: StoredCart = {
  vendorId: asVendorId("vendor-amaka"),
  orderingMode: "meal_drop",
  mealDropId: asMealDropId("drop-1"),
  items: [{ id: "a", dishId: asDishId("dish-1"), offerId: asOfferId("offer-1"), name: "Jollof", imageUrl: "", unitPrice: ngn(1), quantity: 2, selectedOptions: [], optionIds: ["opt-1"] }],
};

describe("buildQuoteInput", () => {
  it("sends ids and quantities only, never client prices", () => {
    const input = buildQuoteInput(cart, { fulfillmentMode: "delivery", areaId: asAreaId("area-ikotun"), tipKobo: 50_000, cutlery: true });
    expect(input).toEqual({
      vendorId: "vendor-amaka",
      orderingMode: "meal_drop",
      mealDropId: "drop-1",
      fulfillmentMode: "delivery",
      areaId: "area-ikotun",
      items: [{ offerId: "offer-1", quantity: 2, optionIds: ["opt-1"] }],
      tipKobo: 50_000,
      cutlery: true,
    });
    expect(JSON.stringify(input)).not.toMatch(/price|total|Ngn/i);
  });

  it("omits the area for pickup and zero tips", () => {
    const input = buildQuoteInput({ ...cart, orderingMode: "immediate" }, { fulfillmentMode: "pickup", areaId: asAreaId("area-ikotun"), tipKobo: 0, cutlery: false });
    expect(input).not.toHaveProperty("areaId");
    expect(input).not.toHaveProperty("tipKobo");
    expect(input).not.toHaveProperty("mealDropId");
  });

  it("fingerprints change when anything that affects the order changes", () => {
    const input = buildQuoteInput(cart, { fulfillmentMode: "pickup", areaId: asAreaId("area-ikotun"), tipKobo: 0, cutlery: false });
    expect(checkoutFingerprint(input, {})).toBe(checkoutFingerprint(input, {}));
    expect(checkoutFingerprint(input, { note: "gate" })).not.toBe(checkoutFingerprint(input, {}));
  });
});

describe("paymentRedirectFor", () => {
  const paystack = (authorizationUrl: string) => ({ provider: "paystack" as const, authorizationUrl, reference: "ref" });
  it("allows only Paystack hosted checkout over https", () => {
    expect(paymentRedirectFor(paystack("https://checkout.paystack.com/abc123"))).toBe("https://checkout.paystack.com/abc123");
    expect(paymentRedirectFor(paystack("http://checkout.paystack.com/abc"))).toBeNull();
    expect(paymentRedirectFor(paystack("https://checkout.paystack.com.evil.example/abc"))).toBeNull();
    expect(paymentRedirectFor(paystack("https://evil.example/?checkout.paystack.com"))).toBeNull();
    expect(paymentRedirectFor(paystack("javascript:alert(1)"))).toBeNull();
  });
  it("sends the simulator to our own result page, never in production", () => {
    const simulator = { provider: "simulator" as const, authorizationUrl: "https://evil.example/x", reference: "MH 1" };
    expect(paymentRedirectFor(simulator, false)).toBe("/checkout/payment-result?reference=MH%201&simulated=1");
    expect(paymentRedirectFor(simulator, true)).toBeNull();
  });
});

describe("paymentSimulatorEnabled", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is off in production unless a staging/e2e server opts in", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_SIMULATOR_UI", "");
    expect(paymentSimulatorEnabled()).toBe(false);
    vi.stubEnv("PAYMENT_SIMULATOR_UI", "1");
    expect(paymentSimulatorEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PAYMENT_SIMULATOR_UI", "");
    expect(paymentSimulatorEnabled()).toBe(true);
  });
});
