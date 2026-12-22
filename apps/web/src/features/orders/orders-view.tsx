"use client";

import type { Order } from "@mealhrs/domain";
import { formatMoney } from "@mealhrs/domain";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Status } from "@/components/ui/status";
import { orderStatusLabel } from "./order-status";

const tabs = [
  { id: "active", label: "Active" },
  { id: "history", label: "History" },
] as const;
type Tab = (typeof tabs)[number]["id"];

const isFinished = (order: Order) =>
  order.fulfillmentStatus === "delivered" || order.orderStatus === "cancelled" || order.orderStatus === "timed_out" || order.paymentStatus === "failed" || order.paymentStatus === "refunded";

export function OrdersView({ orders }: { orders: readonly Order[] }) {
  const [tab, setTab] = useState<Tab>("active");
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const visible = orders.filter((order) => (tab === "history") === isFinished(order));

  // Roving focus per the WAI-ARIA tabs pattern.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = tabs.findIndex((item) => item.id === tab);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!.id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return <div className="commerce-page"><header className="commerce-head"><p className="commerce-eyebrow">Your purchases</p><h1>Orders</h1><p>Track current meals and return to the kitchens you enjoy.</p></header>
    <div className="commerce-tabs" role="tablist" aria-label="Order views">{tabs.map((candidate) => <button key={candidate.id} ref={(node) => { tabRefs.current[candidate.id] = node; }} type="button" role="tab" id={`orders-tab-${candidate.id}`} aria-controls={`orders-panel-${candidate.id}`} aria-selected={tab === candidate.id} tabIndex={tab === candidate.id ? 0 : -1} onKeyDown={onKeyDown} onClick={() => setTab(candidate.id)}>{candidate.label}</button>)}</div>
    <section className="commerce-stack" role="tabpanel" id={`orders-panel-${tab}`} aria-labelledby={`orders-tab-${tab}`} tabIndex={0}>
      {visible.length === 0 ? <EmptyState title={tab === "active" ? "No active orders" : "No previous orders yet"} description="When you order from a kitchen, receipts and tracking history will appear here." action={<Button asChild><Link href="/discover">Discover food</Link></Button>}/> : visible.map((order) => <Link className="commerce-order-card" href={`/orders/${order.id}`} key={order.id}><Image src={order.items[0]?.imageUrl || "/assets/hero-jollof.png"} alt={order.items[0]?.name ?? "Meal"} width={144} height={144}/><div><div className="cluster"><Status tone={order.orderStatus === "cancelled" || order.fulfillmentStatus === "delivery_failed" || order.paymentStatus === "failed" ? "danger" : isFinished(order) ? "neutral" : order.paymentStatus === "pending" ? "warning" : "success"}>{orderStatusLabel(order)}</Status></div><h3>{order.vendorName}</h3><p>{order.items[0]?.name} · {order.reference}</p></div><div className="commerce-order-meta"><strong>{formatMoney(order.total)}</strong><span className="commerce-hint">View order ›</span></div></Link>)}
    </section></div>;
}
