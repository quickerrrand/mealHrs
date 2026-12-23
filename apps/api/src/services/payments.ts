import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  getDb,
  auditLogsTable,
  ledgerEntriesTable,
  mealDropsTable,
  orderEventsTable,
  orderItemsTable,
  ordersTable,
  outboxTable,
  paymentEventsTable,
  paymentsTable,
} from "../db/index";
import { env } from "../env";

/** A drizzle db or transaction handle. getDb() is untyped upstream; keep the surface we use explicit. */
// shortcut: db handle is `any` from db/index.ts (platform-owned); type it there when the PGlite/pg union is settled.
export type Tx = ReturnType<typeof getDb>;

const PAYSTACK_API = "https://api.paystack.co";

export type ProviderEvent = Readonly<{
  provider: "paystack" | "simulator";
  providerEventId: string;
  eventType: string;
}>;

/** Records a provider event once. Returns false when this (provider, event id) was already seen. */
export async function recordPaymentEvent(
  tx: Tx,
  event: ProviderEvent & { reference?: string | null; amountKobo?: number | null; currency?: string | null; outcome?: string },
): Promise<boolean> {
  const rows: { id: string }[] = await tx
    .insert(paymentEventsTable)
    .values({
      provider: event.provider,
      providerEventId: event.providerEventId,
      eventType: event.eventType,
      reference: event.reference ?? null,
      amountKobo: event.amountKobo ?? null,
      currency: event.currency ?? null,
      outcome: event.outcome ?? "received",
    })
    .onConflictDoNothing()
    .returning({ id: paymentEventsTable.id });
  return rows.length === 1;
}

export async function audit(tx: Tx, actor: string, action: string, target: string) {
  await tx.insert(auditLogsTable).values({ id: randomUUID(), adminName: actor, action, target, category: "finance" });
}

export type MarkPaidResult = "paid" | "duplicate" | "amount_mismatch" | "not_found" | "not_pending";

/**
 * The only way an order becomes paid (H-3). One transaction: dedupe the provider event, conditionally move
 * payment_status pending → paid (amount and currency must match the stored total), then write the order event,
 * balanced ledger entries, an outbox row and an audit row. Safe to call concurrently and repeatedly.
 */
export async function markPaid(
  reference: string,
  payment: ProviderEvent & { amountKobo: number; currency: string },
): Promise<MarkPaidResult> {
  return getDb().transaction(async (tx: Tx): Promise<MarkPaidResult> => {
    const fresh = await recordPaymentEvent(tx, { ...payment, reference });
    if (!fresh) return "duplicate";

    const [order]: (typeof ordersTable.$inferSelect)[] = await tx
      .update(ordersTable)
      .set({ paymentStatus: "paid", updatedAt: new Date() })
      .where(
        and(
          eq(ordersTable.paymentReference, reference),
          eq(ordersTable.paymentStatus, "pending"),
          eq(ordersTable.totalKobo, payment.amountKobo),
          eq(ordersTable.currency, payment.currency),
        ),
      )
      .returning();

    if (!order) {
      const [existing]: (typeof ordersTable.$inferSelect)[] = await tx
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.paymentReference, reference))
        .limit(1);
      const outcome: MarkPaidResult = !existing
        ? "not_found"
        : existing.paymentStatus !== "pending"
          ? "not_pending"
          : "amount_mismatch";
      await tx
        .update(paymentEventsTable)
        .set({ outcome })
        .where(and(eq(paymentEventsTable.provider, payment.provider), eq(paymentEventsTable.providerEventId, payment.providerEventId)));
      // shortcut: money captured for a non-pending or mismatched order is only recorded here and surfaced by
      // reconcile(); add an automatic refund once the refund policy for these cases is decided.
      if (existing) await audit(tx, `system:${payment.provider}`, `payment_${outcome}`, reference);
      return outcome;
    }

    await tx.update(paymentsTable).set({ status: "succeeded", updatedAt: new Date() }).where(eq(paymentsTable.reference, reference));
    await tx.insert(orderEventsTable).values({
      orderId: order.id,
      type: "payment_succeeded",
      detail: "Payment confirmed.",
      actorId: null,
      actorRole: "system",
    });

    const transactionId = randomUUID();
    const entry = (account: string, direction: "debit" | "credit", amountKobo: number, memo: string) => ({
      transactionId,
      orderId: order.id,
      vendorId: order.vendorId,
      account,
      direction,
      amountKobo,
      currency: order.currency,
      memo,
    });
    // Commission on the food subtotal (COMMISSION_BPS, 0 until owner decision OD-2); the rest is owed to the kitchen.
    const commissionKobo = Math.floor((order.subtotalKobo * env.COMMISSION_BPS) / 10_000);
    const entries = [
      entry("provider_clearing", "debit", order.totalKobo, `Payment ${reference}`),
      entry("vendor_payable", "credit", order.subtotalKobo - commissionKobo, "Food subtotal less commission"),
      entry("platform_commission", "credit", commissionKobo, "Commission"),
      entry("delivery_payable", "credit", order.deliveryFeeKobo, "Delivery fee"),
      entry("platform_revenue", "credit", order.serviceFeeKobo, "Service fee"),
      entry("tips_payable", "credit", order.tipKobo, "Tip for the kitchen"),
    ].filter((e) => e.amountKobo > 0);
    await tx.insert(ledgerEntriesTable).values(entries);

    await tx.insert(outboxTable).values({ kind: "order.paid", dedupeKey: `order.paid:${order.id}`, payload: { orderId: order.id } });
    await audit(tx, `system:${payment.provider}`, "payment_succeeded", reference);
    return "paid";
  });
}

/** Releases Meal Drop portions held by an order (on payment failure or cancellation). */
export async function releaseMealDrop(tx: Tx, order: typeof ordersTable.$inferSelect) {
  if (!order.mealDropId) return;
  const [row]: { portions: number | string | null }[] = await tx
    .select({ portions: sql<number>`coalesce(sum(${orderItemsTable.quantity}), 0)` })
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, order.id));
  const portions = Number(row?.portions ?? 0);
  if (portions <= 0) return;
  await tx
    .update(mealDropsTable)
    .set({ portionsReserved: sql`${mealDropsTable.portionsReserved} - ${portions}` })
    .where(and(eq(mealDropsTable.id, order.mealDropId), sql`${mealDropsTable.portionsReserved} >= ${portions}`));
}

/** Moves a pending payment to failed, cancels the order and releases any Meal Drop reservation. Idempotent. */
export async function markPaymentFailed(reference: string, event: ProviderEvent, detail: string): Promise<boolean> {
  return getDb().transaction(async (tx: Tx) => {
    if (!(await recordPaymentEvent(tx, { ...event, reference }))) return false;
    const [order]: (typeof ordersTable.$inferSelect)[] = await tx
      .update(ordersTable)
      .set({ paymentStatus: "failed", orderStatus: "cancelled", updatedAt: new Date() })
      .where(and(eq(ordersTable.paymentReference, reference), eq(ordersTable.paymentStatus, "pending")))
      .returning();
    if (!order) return false;
    await releaseMealDrop(tx, order);
    await tx.update(paymentsTable).set({ status: "failed", updatedAt: new Date() }).where(eq(paymentsTable.reference, reference));
    await tx.insert(orderEventsTable).values({ orderId: order.id, type: "payment_failed", detail, actorId: null, actorRole: "system" });
    await audit(tx, `system:${event.provider}`, "payment_failed", reference);
    return true;
  });
}

/* --------------------------------- Paystack -------------------------------- */

type PaystackEnvelope<T> = { status?: boolean; message?: string; data?: T };

export async function paystackRequest<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const secret = env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not set");
  const res = await fetch(`${PAYSTACK_API}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: init.body === undefined ? null : JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as PaystackEnvelope<T>;
  if (!res.ok || json.status !== true || json.data === undefined) {
    throw new Error(`Paystack ${path} failed: HTTP ${res.status}`);
  }
  return json.data;
}

export async function paystackInitialize(args: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  orderId: string;
}): Promise<string> {
  const data = await paystackRequest<{ authorization_url?: unknown }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: args.email,
      amount: args.amountKobo,
      currency: "NGN",
      reference: args.reference,
      callback_url: args.callbackUrl,
      metadata: { orderId: args.orderId },
    },
  });
  const url = typeof data.authorization_url === "string" ? data.authorization_url : "";
  if (!url.startsWith("https://checkout.paystack.com/")) throw new Error("Paystack returned no checkout URL");
  return url;
}

export type PaystackTransaction = { id: number | string; status: string; amount: number; currency: string; reference: string };

/** Server-side verify; applies markPaid with the same event id the webhook uses, so the two dedupe. */
export async function verifyWithPaystack(reference: string): Promise<MarkPaidResult | null> {
  const data = await paystackRequest<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (data.status !== "success") return null;
  return markPaid(reference, {
    provider: "paystack",
    providerEventId: `charge.success:${data.id}`,
    eventType: "charge.success",
    amountKobo: Number(data.amount),
    currency: data.currency,
  });
}
