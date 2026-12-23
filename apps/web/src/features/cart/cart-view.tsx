"use client";

import type { Vendor } from "@mealhrs/domain";
import { formatMoney, ngn } from "@mealhrs/domain";
import { CalendarDays, Minus, Plus, ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useCartStore } from "./cart-store";
import { cartSubtotal } from "./pricing";

/** Device-local basket. Prices are estimates; checkout shows the server quote (C-3, H-21). */
export function CartView({ vendors }: Readonly<{ vendors: readonly Vendor[] }>) {
  const cart = useCartStore((state) => state.cart);
  const removeItem = useCartStore((state) => state.removeItem);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const items = cart?.items ?? [];
  const vendor = vendors.find((candidate) => candidate.id === cart?.vendorId) ?? null;

  if (items.length === 0) return <div className="commerce-page commerce-narrow"><header className="commerce-head"><h1>Your order</h1></header><EmptyState icon={<ShoppingBag />} title="Your order is empty" description="Choose something fresh when you are ready." action={<Button asChild><Link href="/discover">Browse meals</Link></Button>} /></div>;
  if (!cart || !vendor) return <div className="commerce-page commerce-narrow"><header className="commerce-head"><h1>Your order</h1></header><EmptyState title="This kitchen isn't available right now" description="We couldn't match the kitchen in your order. Your selection remains on this device." action={<Button onClick={() => location.reload()}>Try again</Button>} /></div>;

  const subtotal = cartSubtotal(cart);
  return <div className="commerce-page"><Link className="commerce-back" href={`/k/${vendor.slug}`}>← {vendor.name}</Link><header className="commerce-head"><p className="commerce-eyebrow">One vendor · {cart.orderingMode === "immediate" ? "immediate order" : "Pre-order"}</p><h1>Your order</h1><p>Review choices before checkout. Immediate and future meals are checked out separately.</p></header><div className="commerce-grid"><div className="commerce-stack"><section className="commerce-section"><div className="commerce-section-title"><h2>{vendor.name}</h2></div>{items.map((item) => {
    const options = [...item.selectedOptions.map((option) => option.value), ...(item.instructions ? [`Kitchen note: ${item.instructions}`] : [])].join(" · ");
    const unit = item.unitPrice.amount + item.selectedOptions.reduce((sum, option) => sum + option.priceDelta.amount, 0);
    const maxQuantity = item.maxQuantity ?? Number.POSITIVE_INFINITY;
    return <article className="commerce-line" key={item.id}><Image src={item.imageUrl || "/assets/hero-jollof.png"} alt={item.name} width={156} height={156}/><div><h3>{item.name}</h3><p>{options || "No options selected"}</p>{Number.isFinite(maxQuantity) ? <p className="commerce-hint">Limit {maxQuantity} per order</p> : null}<div className="commerce-actions"><div className="commerce-quantity"><button type="button" aria-label={`Decrease ${item.name} quantity`} disabled={item.quantity <= 1} onClick={() => setQuantity(item.id, item.quantity - 1, maxQuantity)}><Minus size={14}/></button><output aria-live="polite">{item.quantity}</output><button type="button" aria-label={`Increase ${item.name} quantity`} disabled={item.quantity >= maxQuantity} onClick={() => setQuantity(item.id, item.quantity + 1, maxQuantity)}><Plus size={14}/></button></div><button className="commerce-remove" type="button" onClick={() => removeItem(item.id)}>Remove</button></div></div><strong className="commerce-price">{formatMoney(ngn(unit * item.quantity))}</strong></article>;
  })}</section><div className="commerce-compat"><CalendarDays size={17}/><div><strong>Future meals need a separate order</strong>A pre-order with a different fulfillment window cannot be combined with today&apos;s order.</div></div><Button asChild variant="secondary"><Link href={`/k/${vendor.slug}`}>Add another meal</Link></Button></div><aside className="commerce-section commerce-summary"><div className="commerce-section-title"><h2>Summary</h2></div><div className="commerce-money"><div className="commerce-money-row commerce-total"><span>Estimated food subtotal</span><strong>{formatMoney(ngn(subtotal))}</strong></div></div><p className="commerce-hint">Delivery, service charge, availability and the final price are confirmed at checkout before you pay.</p><Button asChild block><Link href="/checkout">Continue to checkout</Link></Button></aside></div></div>;
}
