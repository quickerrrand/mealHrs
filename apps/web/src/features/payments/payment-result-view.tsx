"use client";

import type { PaymentStatusResponse } from "@mealhrs/contracts";
import { Check, Clock3, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useCartStore } from "@/features/cart/cart-store";
import { completeSimulatedPaymentAction, getPaymentStatusAction } from "@/features/checkout/actions";

const POLL_INTERVAL_MS = 2_000;
const MAX_POLLS = 15;

type ViewState =
  | Readonly<{ kind: "checking" }>
  | Readonly<{ kind: "status"; status: PaymentStatusResponse }>
  | Readonly<{ kind: "unconfirmed" }>
  | Readonly<{ kind: "unknown" }>;

/**
 * Shows only what the server reports for this reference (C-4, H-1, M-8): pending, paid or failed.
 * Polls GET /v1/payments/:reference/status through a server action; never marks anything paid itself.
 */
export function PaymentResultView({ reference, simulatorControls = false }: Readonly<{ reference?: string | undefined; simulatorControls?: boolean }>) {
  const [state, setState] = useState<ViewState>({ kind: "checking" });
  const [simulating, setSimulating] = useState(false);
  const polls = useRef(0);
  const clearCart = useCartStore((store) => store.clear);

  const check = useCallback(async () => {
    if (!reference) return;
    const result = await getPaymentStatusAction(reference).catch(() => null);
    if (!result) { setState({ kind: "unconfirmed" }); return; }
    if (!result.ok) { setState(result.notFound ? { kind: "unknown" } : { kind: "unconfirmed" }); return; }
    setState({ kind: "status", status: result.status });
  }, [reference]);

  const status = state.kind === "status" ? state.status : null;
  const pending = state.kind === "checking" || status?.paymentStatus === "pending";

  useEffect(() => {
    if (!reference || !pending) return;
    if (polls.current >= MAX_POLLS) { setState({ kind: "unconfirmed" }); return; }
    const timer = window.setTimeout(() => { polls.current += 1; void check(); }, polls.current === 0 ? 0 : POLL_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [check, pending, reference, state]);

  useEffect(() => { if (status?.paymentStatus === "paid") clearCart(); }, [clearCart, status?.paymentStatus]);

  const simulate = async (outcome: "success" | "failed") => {
    if (!reference) return;
    setSimulating(true);
    await completeSimulatedPaymentAction(reference, outcome).catch(() => false);
    setSimulating(false);
    polls.current = 0;
    await check();
  };

  if (!reference || state.kind === "unknown") {
    return <Frame icon={<X />} tone="failed" title="We couldn't find this payment" description="There is no payment with this reference on your account. Check your orders for the latest status." action={<Button asChild><Link href="/orders">View your orders</Link></Button>} />;
  }

  if (status?.paymentStatus === "paid" || status?.paymentStatus === "refund_pending" || status?.paymentStatus === "refunded") {
    return <Frame icon={<Check />} title="Payment confirmed" description="Your payment was verified. The kitchen will accept and prepare your order." reference={status.reference} action={<><Button asChild><Link href={`/orders/confirmation/${status.orderId}`}>View order confirmation</Link></Button><Button asChild variant="secondary"><Link href={`/orders/${status.orderId}`}>Track order</Link></Button></>} />;
  }

  if (status?.paymentStatus === "failed") {
    return <Frame icon={<X />} tone="failed" title="Payment was not completed" description="The payment provider reported that this payment did not go through. If money left your account, it will be reversed by your bank or Paystack." reference={status.reference} action={<><Button asChild><Link href="/checkout">Return to checkout</Link></Button><Button asChild variant="secondary"><Link href={`/orders/${status.orderId}`}>View order</Link></Button></>} />;
  }

  if (state.kind === "unconfirmed") {
    return <Frame icon={<Clock3 />} tone="pending" title="Payment not confirmed yet" description="We couldn't confirm your payment yet. Don't pay again — check your order status." reference={reference} action={<><Button asChild><Link href="/orders">Check your order status</Link></Button><Button type="button" variant="secondary" onClick={() => { polls.current = 0; setState({ kind: "checking" }); }}>Check again</Button></>} />;
  }

  return <Frame icon={<Clock3 />} tone="pending" title="Confirming your payment" description="We're waiting for the payment provider to confirm. This usually takes a few seconds. Don't pay again." reference={reference} action={<>
    <span className="commerce-hint" role="status" aria-live="polite">Checking payment status…</span>
    {simulatorControls && status ? <>
      <Notice tone="warning">Test mode: no real payment provider is connected. These buttons simulate the provider&apos;s response and are never shown in production.</Notice>
      <Button type="button" disabled={simulating} onClick={() => void simulate("success")}>Simulate successful payment</Button>
      <Button type="button" variant="secondary" disabled={simulating} onClick={() => void simulate("failed")}>Simulate failed payment</Button>
    </> : null}
  </>} />;
}

function Frame({ action, description, icon, reference, title, tone = "" }: Readonly<{ action: ReactNode; description: string; icon: ReactNode; reference?: string; title: string; tone?: string }>) {
  return (
    <div className="commerce-result-wrap">
      <section className="commerce-result">
        <div className={`commerce-result-icon ${tone}`}>{icon}</div>
        <p className="commerce-eyebrow">Secure payment</p>
        <h1>{title}</h1>
        <p>{description}</p>
        {reference ? <span className="commerce-reference">Payment reference · {reference}</span> : null}
        <div className="commerce-stack" style={{ marginTop: 22 }}>{action}</div>
      </section>
    </div>
  );
}
