import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, notificationsTable, ordersTable, outboxTable, usersTable } from "../db/index";

type OutboxRow = typeof outboxTable.$inferSelect;
type OrderRow = typeof ordersTable.$inferSelect;
type NotificationRow = typeof notificationsTable.$inferSelect;

export type NotificationMessage = Readonly<{
  audience: "vendor" | "customer";
  kind: "order_paid" | "order_update" | "refund_processed";
  title: string;
  body: string;
}>;

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

/** Pure: the in-app message for an outbox event, or null when the event notifies nobody. */
export function messageFor(row: Pick<OutboxRow, "kind" | "payload">, order: OrderRow): NotificationMessage | null {
  const ref = order.reference;
  const pickup = order.fulfillmentMode === "pickup";
  const update = (title: string, body: string): NotificationMessage => ({ audience: "customer", kind: "order_update", title, body });
  switch (row.kind) {
    case "order.paid":
      return {
        audience: "vendor",
        kind: "order_paid",
        title: `New paid order ${ref}`,
        body: `${order.orderingMode === "meal_drop" ? "Meal Drop pre-order" : "Order"} for ${pickup ? "pickup" : "delivery"}. Review and accept it.`,
      };
    case "order.timed_out":
      return update(`Order ${ref} was not accepted`, `${order.vendorName} did not respond in time. A full refund has been started.`);
    case "refund.processed":
      return {
        audience: "customer",
        kind: "refund_processed",
        title: `Refund for ${ref} processed`,
        body: `${naira(Number(row.payload.amountKobo ?? 0))} was sent back to your original payment method.`,
      };
    case "order.transition":
      switch (row.payload.event) {
        case "accept":
          return update(`Order ${ref} accepted`, `${order.vendorName} accepted your order.`);
        case "reject":
          return update(`Order ${ref} declined`, `${order.vendorName} could not take your order. A full refund has been started.`);
        case "start_preparing":
          return update(`Order ${ref} is being prepared`, `${order.vendorName} started preparing your order.`);
        case "mark_ready":
          return update(`Order ${ref} is ready`, pickup ? "Your order is ready for pickup." : "Your order is ready for dispatch.");
        case "dispatch":
          return update(`Order ${ref} is on the way`, "Your order is out for delivery.");
        case "complete":
          return update(`Order ${ref} ${pickup ? "collected" : "delivered"}`, "Enjoy your meal.");
        default:
          return null;
      }
    default:
      return null;
  }
}

/**
 * Creates the in-app notifications for one outbox event. UNIQUE(source_key, user_id) makes outbox retries no-ops,
 * so each event notifies each recipient once. shortcut: in-app only; SMS/WhatsApp need consent (EG-16, later).
 */
export async function notifyFromOutbox(row: OutboxRow): Promise<number> {
  const db = getDb();
  const [order]: OrderRow[] = await db.select().from(ordersTable).where(eq(ordersTable.id, row.payload.orderId ?? "")).limit(1);
  if (!order) return 0;
  const message = messageFor(row, order);
  if (!message) return 0;
  const recipients: { id: string }[] =
    message.audience === "customer"
      ? [{ id: order.customerId }]
      : await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.vendorId, order.vendorId));
  if (recipients.length === 0) return 0;
  const created: { id: string }[] = await db
    .insert(notificationsTable)
    .values(
      recipients.map((r) => ({
        userId: r.id,
        kind: message.kind,
        title: message.title,
        body: message.body,
        orderId: order.id,
        sourceKey: row.dedupeKey,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: notificationsTable.id });
  return created.length;
}

export async function listNotifications(userId: string): Promise<NotificationRow[]> {
  return getDb()
    .select()
    .from(notificationsTable)
    .where(eq(notificationsTable.userId, userId))
    .orderBy(desc(notificationsTable.createdAt))
    .limit(50);
}

/** Marks one of the user's notifications read; false when it is not theirs. Repeat calls keep the first read time. */
export async function markNotificationRead(id: string, userId: string): Promise<boolean> {
  const db = getDb();
  const [row]: NotificationRow[] = await db
    .select()
    .from(notificationsTable)
    .where(and(eq(notificationsTable.id, id), eq(notificationsTable.userId, userId)))
    .limit(1);
  if (!row) return false;
  await db
    .update(notificationsTable)
    .set({ readAt: new Date() })
    .where(and(eq(notificationsTable.id, id), isNull(notificationsTable.readAt)));
  return true;
}
