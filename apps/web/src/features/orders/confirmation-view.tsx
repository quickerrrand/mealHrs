import type { CustomerOrder } from "@mealhrs/contracts";
import { formatMoney } from "@mealhrs/domain";
import { Check, Clock3 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { orderStatusLabel } from "./order-status";

/** Receipt built only from the server order (H-20): totals, status and pickup PIN come from the API. */
export function ConfirmationView({ order }: Readonly<{ order: CustomerOrder }>) {
  const itemCount = order.items.reduce((count, item) => count + item.quantity, 0);
  const isPickup = order.fulfillmentMode === "pickup";
  const isPaid = order.paymentStatus === "paid";

  return (
    <div className="commerce-result-wrap">
      <section className="commerce-result">
        <div className={`commerce-result-icon ${isPaid ? "" : "pending"}`}>{isPaid ? <Check /> : <Clock3 />}</div>
        <p className="commerce-eyebrow">{orderStatusLabel(order)}</p>
        <h1>{isPaid ? `${order.vendorName} has your order` : `Your ${order.vendorName} order is not paid yet`}</h1>
        <p>
          {isPaid
            ? "Payment is confirmed. The kitchen will accept and prepare your order; you can track each step."
            : "We haven't confirmed payment for this order. Don't pay again — check the order status for updates."}
        </p>
        <span className="commerce-reference">Order reference · {order.reference}</span>
        <div className="commerce-money" style={{ margin: "22px 0", textAlign: "left" }}>
          <div className="commerce-money-row"><span>Fulfillment</span><strong>{isPickup ? "Pickup" : "Vendor delivery"}</strong></div>
          <div className="commerce-money-row"><span>Window</span><strong>{order.fulfillmentWindow}</strong></div>
          <div className="commerce-money-row"><span>Items</span><strong>{itemCount}</strong></div>
          {isPickup && order.pickupCode ? (
            <div className="commerce-money-row"><span>Pickup verification PIN</span><strong style={{ letterSpacing: 2, color: "#185437" }}>{order.pickupCode}</strong></div>
          ) : null}
          <div className="commerce-money-row"><span>Food</span><strong>{formatMoney(order.subtotal)}</strong></div>
          <div className="commerce-money-row"><span>Delivery</span><strong>{formatMoney(order.deliveryFee)}</strong></div>
          <div className="commerce-money-row"><span>Service charge</span><strong>{formatMoney(order.serviceFee)}</strong></div>
          <div className="commerce-money-row commerce-total"><span>{isPaid ? "Total paid" : "Order total"}</span><strong>{formatMoney(order.total)}</strong></div>
        </div>
        <div className="commerce-stack">
          <Button asChild><Link href={`/orders/${order.id}`}>Track order progress</Link></Button>
          <Button asChild variant="secondary"><Link href="/orders">View order history</Link></Button>
          <Button asChild variant="ghost"><Link href="/discover">Keep discovering</Link></Button>
        </div>
      </section>
    </div>
  );
}
