import { and, gte, inArray, isNotNull, lt } from "drizzle-orm";
import { getDb, ordersTable } from "../db/index";
import { env } from "../env";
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
 * shortcut: not scheduled; run daily from a cron/worker and alert on a non-empty result when deploying.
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
