import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  getDb,
  ledgerEntriesTable,
  orderEventsTable,
  ordersTable,
  outboxTable,
  refundsTable,
  type RefundStatus,
} from "../db/index";
import { env } from "../env";
import { ApiFailure, one } from "./errors";
import { notifyFromOutbox } from "./notifications";
import { audit, paystackRequest, recordPaymentEvent, type PaystackTransaction, type ProviderEvent, type Tx } from "./payments";

type Refund = typeof refundsTable.$inferSelect;
type Order = typeof ordersTable.$inferSelect;

const OPEN: RefundStatus[] = ["pending", "processing"];

/** Sum of refunds that are not failed (pending, processing or processed). */
async function committedRefundKobo(tx: Tx, orderId: string): Promise<number> {
  const [row]: { total: number | string | null }[] = await tx
    .select({ total: sql<number>`coalesce(sum(${refundsTable.amountKobo}), 0)` })
    .from(refundsTable)
    .where(and(eq(refundsTable.orderId, orderId), inArray(refundsTable.status, ["pending", "processing", "processed"])));
  return Number(row?.total ?? 0);
}

/**
 * Creates a refund inside the caller's transaction: refund row, order → refund_pending, an outbox row that the
 * worker executes against the provider, an order event and an audit row. Idempotent on `idempotencyKey`.
 */
export async function createRefundInTx(
  tx: Tx,
  order: Order,
  args: { amountKobo?: number | undefined; reason: string; idempotencyKey: string; actorId: string; actorRole: string },
): Promise<Refund> {
  const [existing]: Refund[] = await tx.select().from(refundsTable).where(eq(refundsTable.idempotencyKey, args.idempotencyKey)).limit(1);
  if (existing) {
    if (existing.orderId !== order.id) throw new ApiFailure("conflict", "This idempotency key was used for another order.");
    return existing;
  }
  if (order.paymentStatus !== "paid" && order.paymentStatus !== "refund_pending") {
    throw new ApiFailure("conflict", "Only paid orders can be refunded.");
  }
  const remaining = order.totalKobo - (await committedRefundKobo(tx, order.id));
  const amountKobo = args.amountKobo ?? remaining;
  if (amountKobo <= 0 || amountKobo > remaining) {
    throw new ApiFailure("conflict", "The refund amount is more than what is left to refund on this order.");
  }

  const refund: Refund = one(
    await tx
      .insert(refundsTable)
      .values({ orderId: order.id, amountKobo, reason: args.reason, requestedBy: args.actorId, idempotencyKey: args.idempotencyKey })
      .returning(),
  );
  await tx.update(ordersTable).set({ paymentStatus: "refund_pending", updatedAt: new Date() }).where(eq(ordersTable.id, order.id));
  await tx.insert(outboxTable).values({ kind: "refund.execute", dedupeKey: `refund.execute:${refund.id}`, payload: { refundId: refund.id } });
  await tx.insert(orderEventsTable).values({
    orderId: order.id,
    type: "refund_requested",
    detail: `Refund of ₦${(amountKobo / 100).toLocaleString("en-NG")} requested.`,
    actorId: args.actorId,
    actorRole: args.actorRole,
  });
  await audit(tx, `${args.actorRole}:${args.actorId}`, "refund_requested", order.reference);
  return refund;
}

/** Admin refund (POST /v1/admin/orders/:id/refund). */
export async function requestRefund(
  orderId: string,
  args: { amountKobo?: number | undefined; reason: string; idempotencyKey: string; actorId: string },
): Promise<Refund> {
  return getDb().transaction(async (tx: Tx) => {
    const [order]: Order[] = await tx.select().from(ordersTable).where(eq(ordersTable.id, orderId)).for("update").limit(1);
    if (!order) throw new ApiFailure("not_found", "Order not found.");
    return createRefundInTx(tx, order, { ...args, actorRole: "admin" });
  });
}

/**
 * Applies a final refund outcome once (from the provider webhook or the simulator). Processed refunds book
 * balanced ledger entries; the order becomes `refunded` when fully refunded, otherwise back to `paid`.
 */
export async function applyRefundOutcome(
  match: { refundId: string } | { providerRefundId: string },
  outcome: "processed" | "failed",
  event: ProviderEvent,
): Promise<boolean> {
  return getDb().transaction(async (tx: Tx) => {
    if (!(await recordPaymentEvent(tx, event))) return false;
    const where =
      "refundId" in match ? eq(refundsTable.id, match.refundId) : eq(refundsTable.providerRefundId, match.providerRefundId);
    const [refund]: Refund[] = await tx
      .update(refundsTable)
      .set({ status: outcome, updatedAt: new Date() })
      .where(and(where, inArray(refundsTable.status, OPEN)))
      .returning();
    if (!refund) return false;

    const order: Order = one(await tx.select().from(ordersTable).where(eq(ordersTable.id, refund.orderId)).for("update").limit(1));
    if (outcome === "processed") {
      const transactionId = randomUUID();
      const base = { transactionId, orderId: order.id, vendorId: order.vendorId, refundId: refund.id, amountKobo: refund.amountKobo, currency: refund.currency };
      // shortcut: refund cost is booked to refunds_clearing until the vendor/platform refund split is decided.
      await tx.insert(ledgerEntriesTable).values([
        { ...base, account: "refunds_clearing", direction: "debit", memo: `Refund ${refund.id}` },
        { ...base, account: "provider_clearing", direction: "credit", memo: `Refund ${refund.id}` },
      ]);
      await tx.insert(outboxTable).values({
        kind: "refund.processed",
        dedupeKey: `refund.processed:${refund.id}`,
        payload: { orderId: order.id, refundId: refund.id, amountKobo: String(refund.amountKobo) },
      });
    }
    const { open }: { open: number | string } = one(await tx
      .select({ open: sql<number>`count(*)` })
      .from(refundsTable)
      .where(and(eq(refundsTable.orderId, order.id), inArray(refundsTable.status, OPEN))));
    const { processed }: { processed: number | string | null } = one(await tx
      .select({ processed: sql<number>`coalesce(sum(${refundsTable.amountKobo}), 0)` })
      .from(refundsTable)
      .where(and(eq(refundsTable.orderId, order.id), eq(refundsTable.status, "processed"))));
    const paymentStatus = Number(open) > 0 ? "refund_pending" : Number(processed) >= order.totalKobo ? "refunded" : "paid";
    await tx.update(ordersTable).set({ paymentStatus, updatedAt: new Date() }).where(eq(ordersTable.id, order.id));
    await tx.insert(orderEventsTable).values({
      orderId: order.id,
      type: outcome === "processed" ? "refund_processed" : "refund_failed",
      detail: outcome === "processed" ? "Refund sent to the original payment method." : "Refund could not be completed; support will follow up.",
      actorId: null,
      actorRole: "system",
    });
    await audit(tx, `system:${event.provider}`, `refund_${outcome}`, order.reference);
    return true;
  });
}

/* ---------------------------------- Outbox --------------------------------- */

const MAX_ATTEMPTS = 8;
const STALE_LOCK = sql`now() - interval '5 minutes'`;

type OutboxRow = typeof outboxTable.$inferSelect;

async function executeRefund(row: OutboxRow) {
  const db = getDb();
  const [refund]: Refund[] = await db.select().from(refundsTable).where(eq(refundsTable.id, row.payload.refundId ?? "")).limit(1);
  if (!refund || refund.status === "processed" || refund.status === "failed") return;
  if (refund.providerRefundId) return; // already submitted; the refund webhook finalises it

  const [order]: Order[] = await db.select().from(ordersTable).where(eq(ordersTable.id, refund.orderId)).limit(1);
  if (!order) throw new Error("refund order missing");

  if (order.paymentProvider === "simulator") {
    // Simulator payments have no provider money to return: complete immediately.
    await applyRefundOutcome({ refundId: refund.id }, "processed", {
      provider: "simulator",
      providerEventId: `refund.processed:${refund.id}`,
      eventType: "refund.processed",
    });
    return;
  }
  // EG-9: Paystack /refund has no idempotency key, so a crash after submitting could refund twice on retry.
  // Adopt a refund that already exists for this transaction (ours by note, or an unclaimed one of the same amount).
  const note = `mealhrs-refund:${refund.id}`;
  const txn = await paystackRequest<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(order.paymentReference ?? "")}`);
  const existing = await paystackRequest<PaystackRefund[]>(`/refund?transaction=${encodeURIComponent(String(txn.id))}`);
  const claimed: { id: string | null }[] = existing.length
    ? await db
        .select({ id: refundsTable.providerRefundId })
        .from(refundsTable)
        .where(inArray(refundsTable.providerRefundId, existing.map((r) => String(r.id))))
    : [];
  const taken = new Set(claimed.map((c) => c.id));
  const adopt = existing.find(
    (r) => r.status !== "failed" && !taken.has(String(r.id)) && (r.merchant_note === note || Number(r.amount) === refund.amountKobo),
  );
  const providerRefund =
    adopt ??
    (await paystackRequest<PaystackRefund>("/refund", {
      method: "POST",
      body: { transaction: order.paymentReference, amount: refund.amountKobo, currency: "NGN", merchant_note: note },
    }));
  await db
    .update(refundsTable)
    .set({ status: "processing", providerRefundId: String(providerRefund.id), updatedAt: new Date() })
    .where(and(eq(refundsTable.id, refund.id), eq(refundsTable.status, "pending")));
  // An adopted refund may already be final, and its webhook may have arrived before we knew its id.
  if (adopt?.status === "processed") {
    await applyRefundOutcome({ refundId: refund.id }, "processed", {
      provider: "paystack",
      providerEventId: `refund.adopted:${adopt.id}`,
      eventType: "refund.processed",
    });
  }
}

type PaystackRefund = { id: number | string; amount?: number; status?: string; merchant_note?: string | null };

async function handle(row: OutboxRow) {
  if (row.kind === "refund.execute") return executeRefund(row);
  await notifyFromOutbox(row);
}

/**
 * Claims due outbox rows (pending, or processing with a stale lock after a crash), runs them, and marks them
 * done; failures are retried with backoff up to MAX_ATTEMPTS. Safe to run from several workers.
 * The worker (src/worker.ts) runs it every WORKER_INTERVAL_MS.
 */
export async function processOutbox(limit = 20): Promise<{ done: number; failed: number }> {
  const db = getDb();
  const claimed: OutboxRow[] = await db
    .update(outboxTable)
    .set({ status: "processing", attempts: sql`${outboxTable.attempts} + 1`, lockedAt: sql`now()` })
    .where(
      inArray(
        outboxTable.id,
        db
          .select({ id: outboxTable.id })
          .from(outboxTable)
          .where(
            sql`(${outboxTable.status} = 'pending' and ${outboxTable.availableAt} <= now())
              or (${outboxTable.status} = 'processing' and ${outboxTable.lockedAt} < ${STALE_LOCK})`,
          )
          .orderBy(outboxTable.createdAt)
          .limit(limit)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();

  let done = 0;
  let failed = 0;
  for (const row of claimed) {
    try {
      await handle(row);
      await db.update(outboxTable).set({ status: "done", lockedAt: null, lastError: null }).where(eq(outboxTable.id, row.id));
      done += 1;
    } catch (err) {
      failed += 1;
      const giveUp = row.attempts >= MAX_ATTEMPTS;
      const message = err instanceof Error ? err.message.slice(0, 500) : "unknown error";
      await db
        .update(outboxTable)
        .set({
          status: giveUp ? "failed" : "pending",
          lockedAt: null,
          lastError: message,
          availableAt: sql`now() + make_interval(secs => ${Math.min(2 ** row.attempts * 30, 3600)})`,
        })
        .where(eq(outboxTable.id, row.id));
      if (giveUp && row.kind === "refund.execute" && row.payload.refundId) {
        await applyRefundOutcome({ refundId: row.payload.refundId }, "failed", {
          provider: env.PAYMENTS_MODE === "paystack" ? "paystack" : "simulator",
          providerEventId: `refund.gave_up:${row.payload.refundId}`,
          eventType: "refund.failed",
        });
      }
    }
  }
  return { done, failed };
}
