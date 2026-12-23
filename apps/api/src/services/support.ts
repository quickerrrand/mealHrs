import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { AdminSupportCase, SupportCase, SupportCaseInput, SupportResolveInput } from "@mealhrs/contracts";
import { auditLogsTable, getDb, ordersTable, supportCasesTable, usersTable } from "../db/index";
import { ApiFailure, one } from "./errors";
import type { Tx } from "./payments";
import { createRefundInTx, processOutbox } from "./refunds";

type CaseRow = typeof supportCasesTable.$inferSelect;
type OrderRow = typeof ordersTable.$inferSelect;

/** Append-only audit row for an admin/staff action; the actor comes from the session. */
export async function writeAudit(
  tx: Tx,
  actor: { id: string; name: string },
  action: string,
  target: string,
  category: "vendor" | "dispute" | "order" | "security",
) {
  await tx.insert(auditLogsTable).values({ id: randomUUID(), adminName: actor.name, actorUserId: actor.id, action, target, category });
}

const toCase = (row: CaseRow, orderReference: string | null): SupportCase => ({
  id: row.id,
  orderId: row.orderId,
  orderReference,
  category: row.category,
  message: row.message,
  status: row.status,
  resolution: row.resolution,
  resolutionNote: row.resolutionNote,
  refundId: row.refundId,
  createdAt: row.createdAt.toISOString(),
  resolvedAt: row.resolvedAt?.toISOString() ?? null,
});

type Joined = { c: CaseRow; reference: string | null; customerName: string };

const selectCases = () =>
  getDb()
    .select({ c: supportCasesTable, reference: ordersTable.reference, customerName: usersTable.name })
    .from(supportCasesTable)
    .leftJoin(ordersTable, eq(supportCasesTable.orderId, ordersTable.id))
    .innerJoin(usersTable, eq(supportCasesTable.userId, usersTable.id));

export async function createCase(userId: string, input: SupportCaseInput): Promise<SupportCase> {
  let order: OrderRow | undefined;
  if (input.orderId) {
    [order] = await getDb().select().from(ordersTable).where(eq(ordersTable.id, input.orderId)).limit(1);
    // Someone else's order is indistinguishable from a missing one.
    if (!order || order.customerId !== userId) throw new ApiFailure("not_found", "Order not found.");
  }
  const row: CaseRow = one(
    await getDb()
      .insert(supportCasesTable)
      .values({ id: `case-${randomUUID()}`, userId, orderId: order?.id ?? null, category: input.category, message: input.message })
      .returning(),
  );
  return toCase(row, order?.reference ?? null);
}

export async function listMyCases(userId: string): Promise<SupportCase[]> {
  const rows: Joined[] = await selectCases().where(eq(supportCasesTable.userId, userId)).orderBy(desc(supportCasesTable.createdAt)).limit(100);
  return rows.map((r) => toCase(r.c, r.reference));
}

export async function listAllCases(): Promise<AdminSupportCase[]> {
  // shortcut: newest 200 cases, no paging/filters; add cursor + status filter when the queue grows.
  const rows: Joined[] = await selectCases().orderBy(desc(supportCasesTable.createdAt)).limit(200);
  return rows.map((r) => ({ ...toCase(r.c, r.reference), customerName: r.customerName }));
}

/**
 * Resolves a case once. Refund resolutions go through the money refund service in the same transaction.
 * Replaying the same idempotencyKey returns the resolved case; a different key on a resolved case is a conflict.
 */
export async function resolveCase(caseId: string, input: SupportResolveInput, actor: { id: string; name: string }): Promise<SupportCase> {
  const result = await getDb().transaction(async (tx: Tx) => {
    const [row]: CaseRow[] = await tx.select().from(supportCasesTable).where(eq(supportCasesTable.id, caseId)).for("update").limit(1);
    if (!row) throw new ApiFailure("not_found", "Case not found.");
    if (row.status === "resolved") {
      if (row.idempotencyKey === input.idempotencyKey) return { row, refunded: false };
      throw new ApiFailure("conflict", "This case is already resolved.");
    }
    let refundId: string | null = null;
    if (input.resolution !== "no_refund") {
      if (!row.orderId) throw new ApiFailure("conflict", "Only cases about an order can be refunded.");
      const order: OrderRow = one(await tx.select().from(ordersTable).where(eq(ordersTable.id, row.orderId)).for("update").limit(1));
      refundId = (
        await createRefundInTx(tx, order, {
          amountKobo: input.amountKobo,
          reason: `Support case ${row.id}: ${input.note}`.slice(0, 500),
          idempotencyKey: input.idempotencyKey,
          actorId: actor.id,
          actorRole: "admin",
        })
      ).id;
    }
    const updated: CaseRow = one(
      await tx
        .update(supportCasesTable)
        .set({
          status: "resolved",
          resolution: input.resolution,
          resolutionNote: input.note,
          refundId,
          idempotencyKey: input.idempotencyKey,
          resolvedBy: actor.id,
          resolvedAt: new Date(),
        })
        .where(eq(supportCasesTable.id, row.id))
        .returning(),
    );
    await writeAudit(tx, actor, `support_case_${input.resolution}`, row.id, "dispute");
    return { row: updated, refunded: refundId !== null };
  });
  if (result.refunded) await processOutbox().catch(() => undefined);
  const [joined]: Joined[] = await selectCases().where(eq(supportCasesTable.id, result.row.id)).limit(1);
  return toCase(result.row, joined?.reference ?? null);
}
