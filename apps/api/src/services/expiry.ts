import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb, orderEventsTable, ordersTable, outboxTable } from "../db/index";
import { env } from "../env";
import { reportError } from "../observability";
import { markPaymentFailed, releaseMealDrop, verifyWithPaystack, type Tx } from "./payments";
import { createRefundInTx } from "./refunds";

type OrderRow = typeof ordersTable.$inferSelect;

const BATCH = 50;

/**
 * EG-1: cancels checkouts still unpaid after PENDING_CHECKOUT_TTL_MINUTES and releases their Meal Drop portions
 * (markPaymentFailed is conditional on `pending`, so portions are released once). Paystack orders are verified
 * first: a payment that landed late is adopted via markPaid instead of being expired. If Paystack cannot be
 * reached the order is left alone and retried on the next run.
 */
export async function expirePendingCheckouts(): Promise<{ expired: number; adopted: number; skipped: number }> {
  const rows: OrderRow[] = await getDb()
    .select()
    .from(ordersTable)
    .where(
      and(
        eq(ordersTable.paymentStatus, "pending"),
        isNotNull(ordersTable.paymentReference),
        sql`${ordersTable.createdAt} < now() - make_interval(mins => ${env.PENDING_CHECKOUT_TTL_MINUTES})`,
      ),
    )
    .limit(BATCH);

  const result = { expired: 0, adopted: 0, skipped: 0 };
  for (const order of rows) {
    const reference = order.paymentReference ?? "";
    const provider = order.paymentProvider ?? "simulator";
    if (provider === "paystack") {
      try {
        // Non-null means Paystack has a successful charge: markPaid ran (paid, or recorded a mismatch for reconcile).
        if ((await verifyWithPaystack(reference)) !== null) {
          // shortcut: a captured-but-mismatched charge stays pending and is re-verified each run; it is rare (we set the
          // amount at initialize) and reconcile() reports it. Add a manual-review status if it shows up in practice.
          result.adopted += 1;
          continue;
        }
      } catch (err) {
        reportError(err, { job: "expirePendingCheckouts", orderId: order.id });
        result.skipped += 1;
        continue;
      }
    }
    const expired = await markPaymentFailed(
      reference,
      { provider, providerEventId: `checkout.expired:${reference}`, eventType: "checkout.expired" },
      "Checkout expired before payment.",
    );
    if (expired) result.expired += 1;
  }
  return result;
}

/**
 * OD-7 (off unless ORDER_ACCEPT_TIMEOUT_MINUTES is set): paid orders the kitchen has not accepted within the timeout
 * become `timed_out`, release Meal Drop portions and get a full refund, all in one transaction per order.
 */
export async function timeoutUnacceptedOrders(): Promise<number> {
  const minutes = env.ORDER_ACCEPT_TIMEOUT_MINUTES;
  if (minutes === undefined) return 0;
  const db = getDb();
  // updated_at is set when the order becomes paid and does not move again until the kitchen acts.
  const due: { id: string }[] = await db
    .select({ id: ordersTable.id })
    .from(ordersTable)
    .where(
      and(
        eq(ordersTable.paymentStatus, "paid"),
        eq(ordersTable.orderStatus, "pending_vendor"),
        sql`${ordersTable.updatedAt} < now() - make_interval(mins => ${minutes})`,
      ),
    )
    .limit(BATCH);

  let count = 0;
  for (const { id } of due) {
    const done = await db.transaction(async (tx: Tx) => {
      const [order]: OrderRow[] = await tx
        .update(ordersTable)
        .set({ orderStatus: "timed_out", updatedAt: new Date() })
        .where(and(eq(ordersTable.id, id), eq(ordersTable.paymentStatus, "paid"), eq(ordersTable.orderStatus, "pending_vendor")))
        .returning();
      if (!order) return false; // the kitchen acted first
      await tx.insert(orderEventsTable).values({
        orderId: order.id,
        type: "timed_out",
        detail: "The kitchen did not accept the order in time.",
        actorId: null,
        actorRole: "system",
      });
      await releaseMealDrop(tx, order);
      await createRefundInTx(tx, order, {
        reason: "Kitchen did not accept the order in time",
        idempotencyKey: randomUUID(), // the conditional update above makes this run once per order
        actorId: "system",
        actorRole: "system",
      });
      await tx.insert(outboxTable).values({ kind: "order.timed_out", dedupeKey: `order.timed_out:${order.id}`, payload: { orderId: order.id } });
      return true;
    });
    if (done) count += 1;
  }
  return count;
}
