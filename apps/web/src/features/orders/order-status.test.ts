import { describe, expect, it } from "vitest";
import { orderStatusLabel } from "./order-status";

describe("orderStatusLabel", () => {
  it("never shows a fulfilment stage for an unpaid order", () => {
    expect(orderStatusLabel({ paymentStatus: "pending", orderStatus: "pending_vendor", fulfillmentStatus: "scheduled" })).toBe("Awaiting payment");
    expect(orderStatusLabel({ paymentStatus: "failed", orderStatus: "pending_vendor", fulfillmentStatus: "scheduled" })).toBe("Payment failed");
  });
  it("labels paid orders by kitchen and fulfilment state", () => {
    expect(orderStatusLabel({ paymentStatus: "paid", orderStatus: "pending_vendor", fulfillmentStatus: "scheduled" })).toBe("Waiting for kitchen");
    expect(orderStatusLabel({ paymentStatus: "paid", orderStatus: "preparing", fulfillmentStatus: "out_for_delivery" })).toBe("Out for delivery");
  });
});
