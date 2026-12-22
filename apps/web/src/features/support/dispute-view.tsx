"use client";

import type { SupportCase } from "@mealhrs/contracts";
import type { Order } from "@mealhrs/domain";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { createSupportCaseAction } from "./actions";
import { supportCategoryLabels } from "./support-cases";

const categories = Object.entries(supportCategoryLabels) as [SupportCase["category"], string][];

/** Creates a support case (POST /v1/support/cases), optionally linked to one of the customer's own orders. */
export function DisputeView({ orders, initialOrderId = "", previewMode = false }: Readonly<{ orders: readonly Order[]; initialOrderId?: string; previewMode?: boolean }>) {
  const [orderId, setOrderId] = useState(orders.some((order) => order.id === initialOrderId) ? initialOrderId : "");
  const [category, setCategory] = useState<SupportCase["category"] | "">(initialOrderId ? "order_issue" : "");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<SupportCase | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!category) return setError("Choose what the issue is about.");
    if (message.trim().length < 10) return setError("Describe what happened in at least 10 characters.");
    setPending(true);
    setError("");
    try {
      const result = await createSupportCaseAction({ category, message: message.trim(), ...(orderId ? { orderId } : {}) });
      if (result.ok) setCreated(result.data);
      else setError(result.message);
    } catch {
      setError("We couldn't reach MealHrs. Your case was not sent; try again.");
    } finally {
      setPending(false);
    }
  };

  if (created) {
    return (
      <div className="commerce-page commerce-narrow">
        <Link className="commerce-back" href="/support">← Help and support</Link>
        <Notice tone="success"><strong>Support case submitted.</strong> {created.orderReference ? `It is linked to order ${created.orderReference}. ` : ""}We&apos;ll review it; a case does not approve a refund by itself.</Notice>
        <p className="commerce-hint" style={{ marginTop: 16 }}><Link href="/support">See your support cases</Link></p>
      </div>
    );
  }

  return (
    <div className="commerce-page commerce-narrow">
      <Link className="commerce-back" href="/support">← Help and support</Link>
      <form className="commerce-section commerce-stack-lg" onSubmit={(event) => void submit(event)} noValidate>
        <div><p className="commerce-eyebrow">Support</p><h1>Report an issue</h1><p>Link the order if the issue is about one, so the right payment and fulfillment details are attached.</p></div>
        {previewMode ? <Notice tone="warning"><strong>Frontend preview.</strong> No API is connected, so submitting will not send anything.</Notice> : null}
        <label className="commerce-field">
          <span>Order (optional)</span>
          <select className="commerce-input" value={orderId} onChange={(event) => setOrderId(event.target.value)}>
            <option value="">Not about a specific order</option>
            {orders.map((order) => <option key={order.id} value={order.id}>{order.reference} · {order.vendorName}</option>)}
          </select>
        </label>
        <label className="commerce-field">
          <span>What is it about?</span>
          <select className="commerce-input" value={category} onChange={(event) => setCategory(event.target.value as SupportCase["category"] | "")}>
            <option value="" disabled>Choose a topic</option>
            {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="commerce-field">
          <span>Tell us what happened</span>
          <textarea className="commerce-input commerce-textarea" value={message} maxLength={2000} aria-describedby="case-message-hint" onChange={(event) => setMessage(event.target.value)} />
          <small id="case-message-hint" className="commerce-hint">10 to 2,000 characters. Don&apos;t include card details or passwords.</small>
        </label>
        <Notice>Submitting creates a support case. It does not automatically approve a refund. Don&apos;t pay again for an order — check its status on your orders page.</Notice>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button type="submit" block disabled={pending}>{pending ? "Submitting…" : "Submit support case"}</Button>
      </form>
      <p className="commerce-hint" style={{ marginTop: 16 }}><Link href="/orders">View your orders</Link></p>
    </div>
  );
}
