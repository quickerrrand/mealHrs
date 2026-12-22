import { and, desc, eq, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import type { PayoutBatch, PayoutLine, VendorBalance } from "@mealhrs/contracts";
import { getDb, ledgerEntriesTable, ordersTable, payoutBatchesTable, payoutLinesTable } from "../db/index";
import { one } from "./errors";
import type { Tx } from "./payments";

/* EG-8: payout computation behind FEATURE_PAYOUTS. Draft batches only; nothing here moves money (OD-1). */

type LineRow = typeof payoutLinesTable.$inferSelect;
type BatchRow = typeof payoutBatchesTable.$inferSelect;

/** Ledger accounts owed to a kitchen (markPaid credits them). */
const PAYABLE = ["vendor_payable", "tips_payable"];
// Arbitrary constant: serialises batch creation so two admins cannot batch the same balance twice.
const BATCH_LOCK = 72_610_013;

/**
 * Per-kitchen balances from the append-only ledger. `delivered` is owed on delivered orders, `pending` on paid
 * orders still open. Cancelled, timed-out and (partly) refunded orders are excluded.
 * shortcut: refunds are booked to refunds_clearing, so a partial refund does not reduce the kitchen's share and the
 * order drops out entirely while a refund is pending; revisit when the refund split (OD-1/OD-2) is decided.
 */
async function balances(db: Tx, vendorId?: string): Promise<Map<string, { availableKobo: number; pendingKobo: number }>> {
  const l = ledgerEntriesTable;
  const o = ordersTable;
  const signed = sql`case when ${l.direction} = 'credit' then ${l.amountKobo} else -${l.amountKobo} end`;
  const filters: SQL[] = [inArray(l.account, PAYABLE), eq(o.paymentStatus, "paid"), notInArray(o.orderStatus, ["cancelled", "timed_out"])];
  if (vendorId) filters.push(eq(l.vendorId, vendorId));
  const earned: { vendorId: string | null; delivered: string | number; pending: string | number }[] = await db
    .select({
      vendorId: l.vendorId,
      delivered: sql<string>`coalesce(sum(case when ${o.fulfillmentStatus} = 'delivered' then ${signed} else 0 end), 0)`,
      pending: sql<string>`coalesce(sum(case when ${o.fulfillmentStatus} <> 'delivered' then ${signed} else 0 end), 0)`,
    })
    .from(l)
    .innerJoin(o, eq(o.id, l.orderId))
    .where(and(...filters))
    .groupBy(l.vendorId);
  const batched: { vendorId: string; total: string | number }[] = await db
    .select({ vendorId: payoutLinesTable.vendorId, total: sql<string>`coalesce(sum(${payoutLinesTable.amountKobo}), 0)` })
    .from(payoutLinesTable)
    .where(vendorId ? eq(payoutLinesTable.vendorId, vendorId) : undefined)
    .groupBy(payoutLinesTable.vendorId);
  const already = new Map(batched.map((b) => [b.vendorId, Number(b.total)]));

  const result = new Map<string, { availableKobo: number; pendingKobo: number }>();
  for (const row of earned) {
    if (!row.vendorId) continue;
    result.set(row.vendorId, {
      availableKobo: Math.max(0, Number(row.delivered) - (already.get(row.vendorId) ?? 0)),
      pendingKobo: Math.max(0, Number(row.pending)),
    });
  }
  return result;
}

export async function vendorBalance(vendorId: string): Promise<VendorBalance> {
  const balance = (await balances(getDb(), vendorId)).get(vendorId) ?? { availableKobo: 0, pendingKobo: 0 };
  return { currency: "NGN", ...balance, asOf: new Date().toISOString() };
}

const toLine = (row: LineRow): PayoutLine => ({
  id: row.id,
  batchId: row.batchId,
  vendorId: row.vendorId,
  amountKobo: row.amountKobo,
  currency: "NGN",
  status: "draft",
  createdAt: row.createdAt.toISOString(),
});

export async function vendorPayoutLines(vendorId: string): Promise<PayoutLine[]> {
  const rows: LineRow[] = await getDb()
    .select()
    .from(payoutLinesTable)
    .where(eq(payoutLinesTable.vendorId, vendorId))
    .orderBy(desc(payoutLinesTable.createdAt));
  return rows.map(toLine);
}

async function withLines(db: Tx, batches: BatchRow[]): Promise<PayoutBatch[]> {
  const lines: LineRow[] = batches.length
    ? await db.select().from(payoutLinesTable).where(inArray(payoutLinesTable.batchId, batches.map((b) => b.id)))
    : [];
  return batches.map((b) => ({
    id: b.id,
    status: "draft",
    totalKobo: b.totalKobo,
    currency: "NGN",
    createdAt: b.createdAt.toISOString(),
    lines: lines.filter((l) => l.batchId === b.id).map(toLine),
  }));
}

export async function listPayoutBatches(): Promise<PayoutBatch[]> {
  const db = getDb();
  return withLines(db, await db.select().from(payoutBatchesTable).orderBy(desc(payoutBatchesTable.createdAt)).limit(50));
}

/**
 * Creates a DRAFT batch with one line per kitchen that has an available balance. Idempotent on idempotencyKey;
 * an amount in any earlier batch is never batched again. No transfer is made (execution waits for OD-1).
 */
export async function createDraftBatch(idempotencyKey: string, actorId: string): Promise<{ batch: PayoutBatch; created: boolean }> {
  return getDb().transaction(async (tx: Tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${BATCH_LOCK})`);
    const [existing]: BatchRow[] = await tx.select().from(payoutBatchesTable).where(eq(payoutBatchesTable.idempotencyKey, idempotencyKey)).limit(1);
    if (existing) return { batch: one(await withLines(tx, [existing])), created: false };

    const lines = [...(await balances(tx)).entries()]
      .filter(([, b]) => b.availableKobo > 0)
      .map(([vendorId, b]) => ({ vendorId, amountKobo: b.availableKobo }));
    const batch: BatchRow = one(
      await tx
        .insert(payoutBatchesTable)
        .values({ idempotencyKey, createdBy: actorId, totalKobo: lines.reduce((s, l) => s + l.amountKobo, 0) })
        .returning(),
    );
    if (lines.length) await tx.insert(payoutLinesTable).values(lines.map((l) => ({ ...l, batchId: batch.id })));
    return { batch: one(await withLines(tx, [batch])), created: true };
  });
}
