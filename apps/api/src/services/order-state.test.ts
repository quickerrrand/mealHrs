import { describe, expect, it } from "vitest";
import { transition, type OrderState } from "./order-state";

const paid = (over: Partial<OrderState> = {}): OrderState => ({
  orderStatus: "pending_vendor",
  paymentStatus: "paid",
  fulfillmentStatus: "scheduled",
  fulfillmentMode: "delivery",
  ...over,
});

describe("order state machine", () => {
  it("walks a delivery order through the happy path", () => {
    let state = paid();
    for (const [event, order, fulfillment] of [
      ["accept", "confirmed", "scheduled"],
      ["start_preparing", "preparing", "preparing"],
      ["mark_ready", "ready", "ready_for_dispatch"],
      ["dispatch", "ready", "out_for_delivery"],
      ["complete", "ready", "delivered"],
    ] as const) {
      const next = transition(state, event);
      expect(next, event).not.toBeNull();
      expect([next?.orderStatus, next?.fulfillmentStatus]).toEqual([order, fulfillment]);
      state = { ...state, orderStatus: next!.orderStatus, fulfillmentStatus: next!.fulfillmentStatus };
    }
  });

  it("completes pickup orders from ready without dispatch", () => {
    const ready = paid({ orderStatus: "ready", fulfillmentStatus: "ready_for_dispatch", fulfillmentMode: "pickup" });
    expect(transition(ready, "dispatch")).toBeNull();
    expect(transition(ready, "complete")?.fulfillmentStatus).toBe("delivered");
  });

  it("never moves unpaid orders and rejects illegal jumps", () => {
    expect(transition(paid({ paymentStatus: "pending" }), "accept")).toBeNull();
    expect(transition(paid({ paymentStatus: "refund_pending" }), "accept")).toBeNull();
    expect(transition(paid(), "mark_ready")).toBeNull();
    expect(transition(paid({ orderStatus: "confirmed" }), "reject")).toBeNull();
    expect(transition(paid({ orderStatus: "cancelled" }), "accept")).toBeNull();
    expect(transition(paid(), "reject")?.orderStatus).toBe("cancelled");
  });
});
