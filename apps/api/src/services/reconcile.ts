import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { getDb, ordersTable, reconciliationRunsTable } from "../db/index";
import { env } from "../env";
import { reportError } from "../observability";
import { paystackRequest, type PaystackTransaction } from "./payments";

export type Mismatch = Readonly<{
  reference: string;
  kind: "missing_locally" | "not_paid_locally" | "missing_at_provider" | "amount_mismatch";
  localKobo: number | null;
  providerKobo: number | null;
}>;

const PAID = new Set<string>(["paid", "refund_pending", "refunded"]);

/**
 * Compares orders paid in [from, to) with successful Paystack transactions and returns every disagreement.
 * Simulator/disabled modes have no provider ledger to compare against and return no mismatches.
 * The worker runs it daily through runDailyReconcile().
 */
export async function reconcile(range: { from: Date; to: Date }): Promise<{ mode: string; mismatches: Mismatch[] }> {
  const mode = env.PAYMENTS_MODE;
  if (mode !== "paystack") return { mode, mismatches: [] };

  const provider = new Map<string, PaystackTransaction>();
  for (let page = 1; page <= 50; page += 1) {
    const params = new URLSearchParams({
      status: "success",
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      perPage: "100",
      page: String(page),
    });
    const batch = await paystackRequest<PaystackTransaction[]>(`/transaction?${params.toString()}`);
    for (const txn of batch) provider.set(txn.reference, txn);
    if (batch.length < 100) break;
  }

  const rows: (typeof ordersTable.$inferSelect)[] = await getDb()
    .select()
    .from(ordersTable)
    .where(
      and(
        gte(ordersTable.createdAt, range.from),
        lt(ordersTable.createdAt, range.to),
        isNotNull(ordersTable.paymentReference),
        inArray(ordersTable.paymentProvider, ["paystack"]),
      ),
    );
  const local = new Map(rows.map((r) => [r.paymentReference ?? "", r]));

  const mismatches: Mismatch[] = [];
  for (const [reference, txn] of provider) {
    const order = local.get(reference);
    const providerKobo = Number(txn.amount);
    if (!order) mismatches.push({ reference, kind: "missing_locally", localKobo: null, providerKobo });
    else if (!PAID.has(order.paymentStatus)) {
      mismatches.push({ reference, kind: "not_paid_locally", localKobo: order.totalKobo, providerKobo });
    } else if (order.totalKobo !== providerKobo || txn.currency !== order.currency) {
      mismatches.push({ reference, kind: "amount_mismatch", localKobo: order.totalKobo, providerKobo });
    }
  }
  for (const order of rows) {
    if (PAID.has(order.paymentStatus) && !provider.has(order.paymentReference ?? "")) {
      mismatches.push({ reference: order.paymentReference ?? order.reference, kind: "missing_at_provider", localKobo: order.totalKobo, providerKobo: null });
    }
  }
  return { mode, mismatches };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * EG-1: reconciles the previous UTC day once and persists the outcome in reconciliation_runs (UNIQUE run_date).
 * Safe from several workers: only the one that claims the day runs it. A failed or abandoned day is retried after an hour.
 * Mismatches are reported via reportError so they alert. shortcut: UTC days; switch to Africa/Lagos if finance asks.
 */
export async function runDailyReconcile(now: Date = new Date()): Promise<typeof reconciliationRunsTable.$inferSelect | null> {
  const to = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
  const from = new Date(to.getTime() - DAY_MS);
  const runDate = from.toISOString().slice(0, 10);
  const db = getDb();
  const [claimed]: { id: string }[] = await db
    .insert(reconciliationRunsTable)
    .values({ runDate, mode: env.PAYMENTS_MODE, status: "running" })
    .onConflictDoUpdate({
      target: reconciliationRunsTable.runDate,
      set: { status: "running", error: null, startedAt: sql`now()`, finishedAt: null },
      setWhere: sql`${reconciliationRunsTable.status} in ('error', 'running') and ${reconciliationRunsTable.startedAt} < now() - interval '1 hour'`,
    })
    .returning({ id: reconciliationRunsTable.id });
  if (!claimed) return null;

  let update: Partial<typeof reconciliationRunsTable.$inferInsert>;
  try {
    const result = await reconcile({ from, to });
    update = {
      mode: result.mode,
      status: result.mismatches.length ? "mismatches" : "ok",
      mismatchCount: result.mismatches.length,
      mismatches: result.mismatches,
    };
    if (result.mismatches.length) {
      reportError(new Error(`Reconciliation found ${result.mismatches.length} mismatches`), { job: "reconcile", runDate });
    }
  } catch (err) {
    update = { status: "error", error: err instanceof Error ? err.message.slice(0, 500) : "unknown error" };
    reportError(err, { job: "reconcile", runDate });
  }
  const [run]: (typeof reconciliationRunsTable.$inferSelect)[] = await db
    .update(reconciliationRunsTable)
    .set({ ...update, finishedAt: new Date() })
    .where(eq(reconciliationRunsTable.id, claimed.id))
    .returning();
  return run ?? null;
}
