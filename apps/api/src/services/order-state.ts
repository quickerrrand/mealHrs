import type { FulfillmentStatus, OrderStatus, PaymentStatus } from "@mealhrs/domain";
import type { VendorOrderTransitionInput } from "@mealhrs/contracts";

export type VendorOrderEvent = VendorOrderTransitionInput["event"];

export type OrderState = Readonly<{
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  fulfillmentMode: "delivery" | "pickup";
}>;

type Rule = Readonly<{
  from: Readonly<{ order: OrderStatus; fulfillment: readonly FulfillmentStatus[]; mode?: "delivery" | "pickup" }>;
  to: Readonly<{ order: OrderStatus; fulfillment: FulfillmentStatus }>;
  label: string;
}>;

/**
 * Vendor-driven order transitions (H-14). Only paid orders move: unpaid orders are never shown to vendors,
 * and payment changes go through markPaid / markPaymentFailed. `reject` also triggers a full refund.
 */
const RULES: Readonly<Record<VendorOrderEvent, readonly Rule[]>> = {
  accept: [{ from: { order: "pending_vendor", fulfillment: ["scheduled"] }, to: { order: "confirmed", fulfillment: "scheduled" }, label: "Kitchen accepted the order" }],
  reject: [{ from: { order: "pending_vendor", fulfillment: ["scheduled"] }, to: { order: "cancelled", fulfillment: "scheduled" }, label: "Kitchen declined the order" }],
  start_preparing: [{ from: { order: "confirmed", fulfillment: ["scheduled"] }, to: { order: "preparing", fulfillment: "preparing" }, label: "Kitchen started preparing" }],
  mark_ready: [{ from: { order: "preparing", fulfillment: ["preparing"] }, to: { order: "ready", fulfillment: "ready_for_dispatch" }, label: "Order is ready" }],
  dispatch: [{ from: { order: "ready", fulfillment: ["ready_for_dispatch"], mode: "delivery" }, to: { order: "ready", fulfillment: "out_for_delivery" }, label: "Order is out for delivery" }],
  complete: [
    { from: { order: "ready", fulfillment: ["out_for_delivery"], mode: "delivery" }, to: { order: "ready", fulfillment: "delivered" }, label: "Order delivered" },
    { from: { order: "ready", fulfillment: ["ready_for_dispatch"], mode: "pickup" }, to: { order: "ready", fulfillment: "delivered" }, label: "Order collected" },
  ],
};

export type Transition = Readonly<{ orderStatus: OrderStatus; fulfillmentStatus: FulfillmentStatus; label: string }>;

/** Pure, table-driven: returns the next state, or null when the event is illegal from `state`. */
export function transition(state: OrderState, event: VendorOrderEvent): Transition | null {
  if (state.paymentStatus !== "paid") return null;
  const rule = RULES[event].find(
    (r) =>
      r.from.order === state.orderStatus &&
      r.from.fulfillment.includes(state.fulfillmentStatus) &&
      (r.from.mode === undefined || r.from.mode === state.fulfillmentMode),
  );
  return rule ? { orderStatus: rule.to.order, fulfillmentStatus: rule.to.fulfillment, label: rule.label } : null;
}
