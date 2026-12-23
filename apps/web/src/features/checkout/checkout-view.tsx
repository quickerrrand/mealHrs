"use client";

import type { Quote } from "@mealhrs/contracts";
import type { AreaId, CustomerAddress, Vendor } from "@mealhrs/domain";
import { formatMoney } from "@mealhrs/domain";
import { MapPin, ShoppingBag, Store } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { useCartStore } from "@/features/cart/cart-store";
import { checkoutAction, getQuoteAction } from "./actions";
import { buildQuoteInput, checkoutFingerprint, koboToMoney } from "./quote-input";

type AreaOption = Readonly<{ id: AreaId; name: string }>;
type QuoteState = Readonly<{ key: string; result: Readonly<{ ok: true; quote: Quote }> | Readonly<{ ok: false; message: string }> }>;

const TIP_OPTIONS_NAIRA = [0, 200, 500, 1000] as const;

export function CheckoutView({
  activeAreaId,
  addresses,
  areas,
  checkoutPause = null,
  previewMode = false,
  vendors,
}: Readonly<{
  activeAreaId: AreaId;
  addresses: readonly CustomerAddress[];
  areas: readonly AreaOption[];
  checkoutPause?: string | null;
  previewMode?: boolean;
  vendors: readonly Vendor[];
}>) {
  const cart = useCartStore((state) => state.cart);
  const checkoutKeyFor = useCartStore((state) => state.checkoutKeyFor);
  const vendor = cart ? vendors.find((item) => item.id === cart.vendorId) ?? null : null;

  const [areaId, setAreaId] = useState<AreaId>(activeAreaId);
  const [storedFulfillment, setFulfillment] = useState<"delivery" | "pickup">("delivery");
  const [cutlery, setCutlery] = useState(false);
  const [tipNaira, setTipNaira] = useState(0);
  const [deliveryNote, setDeliveryNote] = useState("");
  const [streetAddress, setStreetAddress] = useState(() => addresses.find((item) => item.areaId === activeAreaId)?.line1 ?? "");
  const [quoteState, setQuoteState] = useState<QuoteState | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<Readonly<{ message: string; issues: readonly Quote["issues"][number][] }> | null>(null);

  const fulfillmentModes = vendor?.fulfillmentModes ?? [];
  const fulfillment = fulfillmentModes.includes(storedFulfillment) ? storedFulfillment : fulfillmentModes[0] ?? "delivery";
  const delivery = fulfillment === "delivery";

  const quoteInput = cart && cart.items.length ? buildQuoteInput(cart, { fulfillmentMode: fulfillment, areaId, tipKobo: tipNaira * 100, cutlery }) : null;
  const quoteKey = quoteInput ? JSON.stringify(quoteInput) : "";
  // A result only counts for the exact input (and retry) it was fetched for; anything else is "loading".
  const requestKey = `${refresh}:${quoteKey}`;

  useEffect(() => {
    if (!quoteKey) return;
    let current = true;
    const settle = (result: QuoteState["result"]) => { if (current) setQuoteState({ key: requestKey, result }); };
    getQuoteAction(JSON.parse(quoteKey))
      .then(settle)
      .catch(() => settle({ ok: false, message: "We couldn't price your order right now. Try again in a moment." }));
    return () => { current = false; };
  }, [quoteKey, requestKey]);

  if (!cart || cart.items.length === 0) {
    return <div className="commerce-page commerce-narrow"><header className="commerce-head"><h1>Checkout</h1></header><EmptyState icon={<ShoppingBag />} title="Your order is empty" description="Add a meal before checking out." action={<Button asChild><Link href="/discover">Browse meals</Link></Button>} /></div>;
  }
  if (!vendor) {
    return <div className="commerce-page commerce-narrow"><header className="commerce-head"><h1>Checkout</h1></header><EmptyState title="We couldn't find this kitchen" description="The kitchen in your order is not available right now. Your order is still saved on this device." action={<Button asChild><Link href="/cart">Return to your order</Link></Button>} /></div>;
  }

  const settled = quoteState?.key === requestKey ? quoteState.result : null;
  const quote = settled?.ok ? settled.quote : null;
  const quoteError = settled && !settled.ok ? settled.message : null;
  const deliveryAddress = delivery ? `${streetAddress.trim()}, ${areas.find((item) => item.id === areaId)?.name ?? ""}`.trim() : undefined;
  const addressMissing = delivery && streetAddress.trim().length < 8;
  const frozen = checkoutPause !== null;
  const canSubmit = Boolean(quote) && quote!.issues.length === 0 && !addressMissing && !frozen && !isSubmitting;
  const issueFor = (offerId: string) => quote?.issues.find((issue) => issue.offerId === offerId)?.message;

  const submitOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || !quoteInput) return;
    const note = deliveryNote.trim();
    const extras = { ...(deliveryAddress ? { address: deliveryAddress } : {}), ...(note ? { note } : {}) };
    const idempotencyKey = checkoutKeyFor(checkoutFingerprint(quoteInput, extras));
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      // Success redirects to the payment page; only failures return.
      const result = await checkoutAction({ ...quoteInput, idempotencyKey, ...(deliveryAddress ? { deliveryAddress } : {}), ...(note ? { deliveryNote: note } : {}) });
      if (!result) return; // redirected to payment
      setSubmitError({ message: result.message, issues: result.issues });
      if (result.issues.length) setRefresh((value) => value + 1);
    } catch (error) {
      // Next.js signals a redirect by throwing; let it through.
      if (error && typeof error === "object" && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT")) throw error;
      setSubmitError({ message: "We couldn't reach MealHrs. You have not been charged twice — retrying uses the same order.", issues: [] });
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitLabel = isSubmitting
    ? "Opening secure payment…"
    : frozen ? "Checkout paused"
    : quote && quote.issues.length ? "Review your order"
    : previewMode ? "Continue to simulated payment"
    : quote ? `Pay ${formatMoney(koboToMoney(quote.totalKobo))} with Paystack` : "Continue to payment";

  return (
    <div className="commerce-page">
      <header className="commerce-head">
        <p className="commerce-eyebrow">{vendor.name}</p>
        <h1>Checkout</h1>
        <p>Prices, availability and delivery are confirmed by MealHrs before payment.</p>
      </header>
      <form className="commerce-grid" onSubmit={submitOrder}>
        <div className="commerce-stack-lg">
          {frozen ? <Notice tone="danger">Checkout is paused. {checkoutPause || "New orders are temporarily unavailable."}</Notice> : null}
          {submitError ? <Notice tone="danger">{submitError.message}{submitError.issues.length ? <> {submitError.issues.map((issue) => issue.message).join(" ")}</> : null}</Notice> : null}
          {quote && quote.issues.length ? (
            <Notice tone="warning">{quote.issues.map((issue) => issue.message).join(" ")} <Link href="/cart">Update your order</Link>.</Notice>
          ) : null}

          <section className="commerce-section commerce-stack">
            <h2>Fulfillment</h2>
            {fulfillmentModes.map((mode) => (
              <label className="commerce-choice" key={mode}>
                <input type="radio" name="fulfillment" checked={fulfillment === mode} onChange={() => setFulfillment(mode)} />
                <span>
                  <strong>{mode === "delivery" ? "Vendor delivery" : "Pickup"}</strong>
                  <small>{mode === "delivery" ? "Delivered by the kitchen to your address" : "Collect from the kitchen during the confirmed window"}</small>
                </span>
              </label>
            ))}
          </section>

          {delivery ? (
            <section className="commerce-section commerce-stack">
              <div className="commerce-section-title">
                <h2>Delivery address</h2>
                <Link href="/profile/addresses">Manage</Link>
              </div>
              <label className="commerce-field">
                <span>Delivery area</span>
                <select
                  className="commerce-input"
                  value={areaId}
                  onChange={(event) => {
                    const nextAreaId = event.target.value as AreaId;
                    setAreaId(nextAreaId);
                    const matched = addresses.find((item) => item.areaId === nextAreaId);
                    setStreetAddress(matched?.line1 ?? "");
                  }}
                  aria-describedby="area-status"
                >
                  {areas.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>
              <label className="commerce-field">
                <span>Street address</span>
                <input className="commerce-input" type="text" autoComplete="street-address" placeholder="House number and street" value={streetAddress} onChange={(event) => setStreetAddress(event.target.value)} maxLength={250} required aria-invalid={addressMissing} />
                <small className="commerce-hint">The kitchen uses this address for dispatch. It must be in the delivery area above.</small>
              </label>
              <div id="area-status" aria-live="polite">
                {quote && quote.eligibility.status !== "eligible" ? (
                  <Notice tone="danger"><MapPin size={15} aria-hidden="true" /> {quote.eligibility.reason ?? "Delivery is not available for this area."}</Notice>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="commerce-section commerce-stack">
              <div className="commerce-section-title"><h2>Pickup</h2></div>
              <div className="commerce-choice commerce-address">
                <Store size={17} />
                <span>
                  <strong>{vendor.name} · {vendor.publicArea}</strong>
                  <small className="commerce-hint">The exact collection point and your pickup PIN are shown on your order after payment.</small>
                </span>
              </div>
            </section>
          )}

          <section className="commerce-section commerce-stack">
            <h2>{delivery ? "Delivery" : "Pickup"} instructions</h2>
            <label className="commerce-field">
              <span>Optional note</span>
              <textarea className="commerce-input commerce-textarea" placeholder="Landmark or preferred call instruction" maxLength={300} value={deliveryNote} onChange={(event) => setDeliveryNote(event.target.value)} />
            </label>
          </section>

          <section className="commerce-section commerce-stack">
            <h2>Order extras</h2>
            <label className="commerce-choice">
              <input type="checkbox" checked={cutlery} onChange={(event) => setCutlery(event.target.checked)} />
              <span>
                <strong>Cutlery and napkins</strong>
                <small>Ask the kitchen to include them. Any charge appears in the summary.</small>
              </span>
            </label>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ margin: "4px 0 8px", fontSize: "0.74rem", fontWeight: 600 }}>Tip (optional)</legend>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {TIP_OPTIONS_NAIRA.map((amount) => (
                  <button key={amount} type="button" aria-pressed={tipNaira === amount} className={`button ${tipNaira === amount ? "button--primary" : "button--secondary"} button--sm`} onClick={() => setTipNaira(amount)}>
                    {amount === 0 ? "No tip" : `+₦${amount.toLocaleString()}`}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>
        </div>

        <aside className="commerce-section commerce-summary">
          <h2>Order review</h2>
          {cart.items.map((item, index) => {
            const line = quote?.lines[index]?.offerId === item.offerId ? quote.lines[index] : undefined;
            const issue = issueFor(item.offerId);
            return (
              <article className="commerce-line" key={item.id}>
                <Image src={item.imageUrl || "/assets/hero-jollof.png"} alt={item.name} width={156} height={156} />
                <div>
                  <h3>{item.name}</h3>
                  <p>{item.selectedOptions.map((option) => option.value).join(" · ") || "No options selected"} · Qty {item.quantity}</p>
                  {item.instructions ? <p>Kitchen note: {item.instructions}</p> : null}
                  {issue ? <p className="commerce-hint" role="alert">{issue}</p> : null}
                </div>
                <strong>{line ? formatMoney(koboToMoney(line.lineKobo)) : "—"}</strong>
              </article>
            );
          })}
          {quoteError ? (
            <Notice tone="danger">{quoteError} <Button type="button" variant="ghost" size="sm" onClick={() => setRefresh((value) => value + 1)}>Try again</Button></Notice>
          ) : !quote ? (
            <div role="status" aria-label="Confirming prices"><Skeleton style={{ height: 120 }} /></div>
          ) : (
            <div className="commerce-money">
              <div className="commerce-money-row"><span>Food</span><strong>{formatMoney(koboToMoney(quote.subtotalKobo))}</strong></div>
              <div className="commerce-money-row"><span>Delivery</span><strong>{formatMoney(koboToMoney(quote.deliveryFeeKobo))}</strong></div>
              <div className="commerce-money-row"><span>Service charge</span><strong>{formatMoney(koboToMoney(quote.serviceFeeKobo))}</strong></div>
              {quote.tipKobo > 0 ? <div className="commerce-money-row"><span>Tip</span><strong>{formatMoney(koboToMoney(quote.tipKobo))}</strong></div> : null}
              {cutlery ? <div className="commerce-money-row"><span>Cutlery and napkins</span><strong>Requested</strong></div> : null}
              <div className="commerce-money-row commerce-total"><span>Pay now</span><strong>{formatMoney(koboToMoney(quote.totalKobo))}</strong></div>
            </div>
          )}
          {cart.orderingMode === "meal_drop" ? (
            <Notice tone="warning">Meal Drop pre-orders are prepared in a batch. Cancellation and refund terms for pre-orders are pending legal review and are not final; ordering closes at the cutoff.</Notice>
          ) : null}
          <p className="commerce-hint">
            Before you pay, read the <Link href="/legal/refunds">refund and cancellation summary</Link>, the <Link href="/legal/terms">terms</Link> and the <Link href="/legal/privacy">privacy notice</Link>. Payments are processed by Paystack.
          </p>
          <Button type="submit" block disabled={!canSubmit} aria-describedby={addressMissing ? "address-required" : undefined}>{submitLabel}</Button>
          {addressMissing ? <p id="address-required" className="commerce-hint">Add your street address to continue.</p> : null}
        </aside>
      </form>
    </div>
  );
}
