import type { Order } from "@mealhrs/domain";

/** Plain-language status for a customer, derived only from server order fields. */
export function orderStatusLabel(order: Pick<Order, "paymentStatus" | "orderStatus" | "fulfillmentStatus">): string {
  if (order.paymentStatus === "pending") return "Awaiting payment";
  if (order.paymentStatus === "failed") return "Payment failed";
  if (order.paymentStatus === "refund_pending") return "Refund pending";
  if (order.paymentStatus === "refunded") return "Refunded";
  if (order.orderStatus === "cancelled") return "Cancelled";
  if (order.orderStatus === "timed_out") return "Timed out";
  if (order.orderStatus === "pending_vendor") return "Waiting for kitchen";
  if (order.fulfillmentStatus === "delivery_failed") return "Delivery failed";
  return order.fulfillmentStatus.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
}
