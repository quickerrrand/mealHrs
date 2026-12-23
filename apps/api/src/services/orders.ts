import { randomInt, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import { asDishId, asMealDropId, asOfferId, asOrderId, asVendorId, ngn, type Money, type Order } from "@mealhrs/domain";
import type { AuthUser, CheckoutInput } from "@mealhrs/contracts";
import {
  getDb,
  mealDropsTable,
  orderEventsTable,
  orderItemsTable,
  ordersTable,
  outboxTable,
  paymentsTable,
  usersTable,
  vendorsTable,
} from "../db/index";
import { env } from "../env";
import { ApiFailure, one } from "./errors";
import { transition, type VendorOrderEvent } from "./order-state";
import { markPaymentFailed, paystackInitialize, releaseMealDrop, type Tx } from "./payments";
import { priceQuote } from "./pricing";
import { createRefundInTx, processOutbox } from "./refunds";

type OrderRow = typeof ordersTable.$inferSelect;
type ItemRow = typeof orderItemsTable.$inferSelect;
type EventRow = typeof orderEventsTable.$inferSelect;

/** Domain Money is display-only whole naira; convert only at the response edge. */
export const koboToMoney = (kobo: number): Money => ngn(kobo / 100);

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Human order reference: MH- plus 8 random characters (~40 bits); uniqueness is enforced by the DB. */
export const newOrderReference = () =>
  `MH-${Array.from({ length: 8 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join("")}`;
export const newPickupCode = () => String(randomInt(1_000_000)).padStart(6, "0");

/* ------------------------------- Response DTO ------------------------------ */

export type OrderViewer = "owner" | "vendor" | "admin";

const EVENT_LABELS: Record<string, string> = {
  created: "Order placed",
  payment_succeeded: "Payment confirmed",
  payment_failed: "Payment failed",
  refund_requested: "Refund requested",
  refund_processed: "Refund processed",
  refund_failed: "Refund failed",
  accept: "Kitchen accepted",
  reject: "Kitchen declined",
  start_preparing: "Preparing",
  mark_ready: "Ready",
  dispatch: "Out for delivery",
  complete: "Completed",
};

export type OrderDto = Order & {
  tip: Money;
  cutlery: boolean;
  deliveryAddress: string | null;
  deliveryNote: string | null;
  customerName: string;
  mealDropId: string | null;
  /** Owner only. */
  pickupCode?: string;
  /** Owner only, on a paid, kitchen-confirmed pickup order (M-20). */
  pickupAddress?: string | null;
};

export async function toOrderDtos(rows: OrderRow[], viewer: OrderViewer): Promise<OrderDto[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const ids = rows.map((r) => r.id);
  const items: ItemRow[] = await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, ids)).orderBy(asc(orderItemsTable.createdAt));
  const events: EventRow[] = await db.select().from(orderEventsTable).where(inArray(orderEventsTable.orderId, ids)).orderBy(asc(orderEventsTable.createdAt));
  const pickupVendorIds = viewer === "owner" ? rows.filter((r) => r.fulfillmentMode === "pickup").map((r) => r.vendorId) : [];
  const vendors: { id: string; kitchenAddress: string | null }[] = pickupVendorIds.length
    ? await db.select({ id: vendorsTable.id, kitchenAddress: vendorsTable.kitchenAddress }).from(vendorsTable).where(inArray(vendorsTable.id, pickupVendorIds))
    : [];

  return rows.map((o) => {
    const revealPickup =
      viewer === "owner" &&
      o.fulfillmentMode === "pickup" &&
      o.paymentStatus === "paid" &&
      ["confirmed", "preparing", "ready"].includes(o.orderStatus);
    return {
      id: asOrderId(o.id),
      reference: o.reference,
      vendorId: asVendorId(o.vendorId),
      vendorName: o.vendorName,
      orderingMode: o.orderingMode,
      fulfillmentMode: o.fulfillmentMode,
      items: items
        .filter((i) => i.orderId === o.id)
        .map((i) => ({
          id: i.id,
          dishId: asDishId(i.dishId ?? ""),
          offerId: asOfferId(i.offerId ?? ""),
          name: i.name,
          imageUrl: i.imageUrl,
          unitPrice: koboToMoney(i.unitKobo),
          quantity: i.quantity,
          selectedOptions: i.options.map((opt) => ({ name: opt.name, value: opt.value, priceDelta: koboToMoney(opt.priceDeltaKobo) })),
        })),
      paymentStatus: o.paymentStatus,
      orderStatus: o.orderStatus,
      fulfillmentStatus: o.fulfillmentStatus,
      fulfillmentWindow: o.fulfillmentWindow,
      subtotal: koboToMoney(o.subtotalKobo),
      deliveryFee: koboToMoney(o.deliveryFeeKobo),
      serviceFee: koboToMoney(o.serviceFeeKobo),
      tip: koboToMoney(o.tipKobo),
      total: koboToMoney(o.totalKobo),
      cutlery: o.cutlery,
      deliveryAddress: o.deliveryAddress,
      deliveryNote: o.deliveryNote,
      customerName: o.customerName,
      mealDropId: o.mealDropId ? asMealDropId(o.mealDropId) : null,
      createdAt: o.createdAt.toISOString(),
      events: events
        .filter((e) => e.orderId === o.id)
        .map((e) => ({ label: EVENT_LABELS[e.type] ?? e.type, occurredAt: e.createdAt.toISOString(), detail: e.detail })),
      ...(viewer === "owner" && o.pickupCode ? { pickupCode: o.pickupCode } : {}),
      ...(revealPickup ? { pickupAddress: vendors.find((v) => v.id === o.vendorId)?.kitchenAddress ?? null } : {}),
    };
  });
}

/* --------------------------------- Reading --------------------------------- */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner, vendor of the order, or admin; anyone else gets null (reported as 404 so ids can't be probed). */
export async function findOrderForUser(idOrReference: string, user: AuthUser): Promise<{ row: OrderRow; viewer: OrderViewer } | null> {
  const db = getDb();
  // Ids are not always UUIDs (seeded orders), so match either column; ownership is checked below.
  const match = or(eq(ordersTable.id, idOrReference), eq(ordersTable.reference, idOrReference));
  const [row]: OrderRow[] = await db.select().from(ordersTable).where(match).limit(1);
  if (!row) return null;
  if (row.customerId === user.id) return { row, viewer: "owner" };
  if (user.role === "admin") return { row, viewer: "admin" };
  if (user.role === "vendor" && user.vendorId === row.vendorId) return { row, viewer: "vendor" };
  return null;
}

/* --------------------------------- Checkout -------------------------------- */

export type CheckoutResult = {
  status: 200 | 201;
  order: OrderDto;
  payment: { provider: "paystack" | "simulator"; authorizationUrl: string; reference: string };
};

async function existingCheckout(userId: string, idempotencyKey: string): Promise<CheckoutResult | null> {
  const db = getDb();
  const [row]: OrderRow[] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.customerId, userId), eq(ordersTable.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (!row) return null;
  const [payment]: (typeof paymentsTable.$inferSelect)[] = await db.select().from(paymentsTable).where(eq(paymentsTable.orderId, row.id)).limit(1);
  if (!payment?.authorizationUrl || row.paymentStatus === "failed") {
    throw new ApiFailure("payments_unavailable", "Payment could not be started for this order. Please try again.");
  }
  const order = one(await toOrderDtos([row], "owner"));
  return { status: 200, order, payment: { provider: payment.provider, authorizationUrl: payment.authorizationUrl, reference: payment.reference } };
}

/**
 * Creates a pending order from a server quote, reserves Meal Drop portions in the same transaction, then starts
 * payment. Same user + idempotencyKey returns the same order. Never returns a fabricated payment URL.
 */
export async function checkout(input: CheckoutInput, user: AuthUser): Promise<CheckoutResult> {
  const replay = await existingCheckout(user.id, input.idempotencyKey);
  if (replay) return replay;

  const mode = env.PAYMENTS_MODE;
  if (mode === "disabled") throw new ApiFailure("payments_unavailable", "Payments are not available right now.");

  const priced = await priceQuote(input);
  if (priced.quote.issues.length > 0) {
    // A concurrent request with the same key may have just taken the last portions: replay it instead.
    const raced = await existingCheckout(user.id, input.idempotencyKey);
    if (raced) return raced;
    throw new ApiFailure("checkout_issues", "Some items in your order need attention.", priced.quote.issues);
  }

  const db = getDb();
  const orderId = randomUUID();
  const paymentReference = `mh_${randomUUID().replace(/-/g, "")}`;
  const [customer]: (typeof usersTable.$inferSelect)[] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
  const vendor = priced.eligibility.vendor;
  if (!customer || !vendor) throw new ApiFailure("not_found", "Account or kitchen not found.");

  const portions = input.items.reduce((sum, item) => sum + item.quantity, 0);
  const fulfillmentWindow = priced.mealDrop
    ? priced.mealDrop.batchDate
    : input.fulfillmentMode === "delivery"
      ? (priced.eligibility.estimate ?? "")
      : "Pickup";

  try {
    await db.transaction(async (tx: Tx) => {
      if (priced.mealDrop) {
        const reserved: { id: string }[] = await tx
          .update(mealDropsTable)
          .set({ portionsReserved: sql`${mealDropsTable.portionsReserved} + ${portions}` })
          .where(
            and(
              eq(mealDropsTable.id, priced.mealDrop.id),
              eq(mealDropsTable.status, "open"),
              gt(mealDropsTable.cutoffAt, sql`now()`),
              sql`${mealDropsTable.portionsReserved} + ${portions} <= ${mealDropsTable.portionsMax}`,
            ),
          )
          .returning({ id: mealDropsTable.id });
        if (reserved.length === 0) {
          throw new ApiFailure("checkout_issues", "This Meal Drop just sold out.", [
            { code: "sold_out", message: "Not enough portions are left in this Meal Drop." },
          ]);
        }
      }
      const q = priced.quote;
      await tx.insert(ordersTable).values({
        id: orderId,
        reference: newOrderReference(),
        customerId: user.id,
        vendorId: vendor.id,
        vendorName: vendor.name,
        areaId: input.fulfillmentMode === "delivery" ? (input.areaId ?? null) : null,
        orderingMode: input.orderingMode,
        mealDropId: priced.mealDrop?.id ?? null,
        fulfillmentMode: input.fulfillmentMode,
        subtotalKobo: q.subtotalKobo,
        deliveryFeeKobo: q.deliveryFeeKobo,
        serviceFeeKobo: q.serviceFeeKobo,
        tipKobo: q.tipKobo,
        totalKobo: q.totalKobo,
        cutlery: input.cutlery ?? false,
        deliveryAddress: input.fulfillmentMode === "delivery" ? (input.deliveryAddress ?? null) : null,
        deliveryNote: input.deliveryNote ?? null,
        fulfillmentWindow,
        customerName: customer.name,
        customerPhone: customer.phone,
        paymentProvider: mode,
        paymentReference,
        idempotencyKey: input.idempotencyKey,
        pickupCode: input.fulfillmentMode === "pickup" ? newPickupCode() : null,
      });
      await tx.insert(orderItemsTable).values(
        priced.lines.map((l) => ({
          orderId,
          offerId: l.offerId,
          dishId: l.dishId,
          name: l.name,
          imageUrl: l.imageUrl,
          quantity: l.quantity,
          unitKobo: l.unitKobo,
          lineKobo: l.lineKobo,
          options: l.options,
        })),
      );
      await tx.insert(orderEventsTable).values({ orderId, type: "created", detail: "Waiting for payment.", actorId: user.id, actorRole: user.role });
      await tx.insert(paymentsTable).values({ orderId, provider: mode, reference: paymentReference, amountKobo: q.totalKobo });
    });
  } catch (err) {
    // Lost an idempotency race: return the order the other request created. The loser can fail on the unique key,
    // or earlier on the Meal Drop reservation (the winner took the last portions), so re-check on any failure.
    const raced = await existingCheckout(user.id, input.idempotencyKey);
    if (raced) return raced;
    throw err;
  }

  const callbackUrl = `${env.WEB_ORIGIN.replace(/\/+$/, "")}/checkout/payment-result?reference=${encodeURIComponent(paymentReference)}`;
  let authorizationUrl: string;
  if (mode === "simulator") {
    authorizationUrl = `${callbackUrl}&simulated=1`;
  } else {
    try {
      authorizationUrl = await paystackInitialize({
        // shortcut: phone-only accounts have no email; Paystack requires one, so use a per-user placeholder
        // until checkout collects a receipt email.
        email: customer.email ?? `customer-${customer.id}@mealhrs.com`,
        amountKobo: priced.quote.totalKobo,
        reference: paymentReference,
        callbackUrl,
        orderId,
      });
    } catch {
      await markPaymentFailed(
        paymentReference,
        { provider: "paystack", providerEventId: `init_failed:${paymentReference}`, eventType: "initialize.failed" },
        "Payment could not be started.",
      );
      throw new ApiFailure("payments_unavailable", "Payment could not be started. Please try again.");
    }
  }
  await db
    .update(paymentsTable)
    .set({ status: "pending", authorizationUrl, updatedAt: new Date() })
    .where(eq(paymentsTable.reference, paymentReference));

  const row: OrderRow = one(await db.select().from(ordersTable).where(eq(ordersTable.id, orderId)).limit(1));
  const order = one(await toOrderDtos([row], "owner"));
  return { status: 201, order, payment: { provider: mode, authorizationUrl, reference: paymentReference } };
}

/* ------------------------------ Vendor actions ----------------------------- */

/** Applies a vendor event via the table-driven state machine; reject cancels and refunds in the same transaction. */
export async function applyVendorEvent(orderId: string, event: VendorOrderEvent, user: AuthUser): Promise<OrderDto> {
  const db = getDb();
  await db.transaction(async (tx: Tx) => {
    const [order]: OrderRow[] = await tx.select().from(ordersTable).where(eq(ordersTable.id, orderId)).for("update").limit(1);
    if (!order || (user.role !== "admin" && order.vendorId !== user.vendorId)) throw new ApiFailure("not_found", "Order not found.");
    const next = transition(order, event);
    if (!next) throw new ApiFailure("conflict", `This order cannot be moved with "${event}" right now.`);

    const updated: { id: string }[] = await tx
      .update(ordersTable)
      .set({ orderStatus: next.orderStatus, fulfillmentStatus: next.fulfillmentStatus, updatedAt: new Date() })
      .where(
        and(
          eq(ordersTable.id, order.id),
          eq(ordersTable.orderStatus, order.orderStatus),
          eq(ordersTable.fulfillmentStatus, order.fulfillmentStatus),
        ),
      )
      .returning({ id: ordersTable.id });
    if (updated.length === 0) throw new ApiFailure("conflict", "This order changed; refresh and try again.");

    await tx.insert(orderEventsTable).values({ orderId: order.id, type: event, detail: next.label, actorId: user.id, actorRole: user.role });
    // Each vendor event can happen once per order, so the dedupe key is stable (customer notification, EG-16).
    await tx.insert(outboxTable).values({ kind: "order.transition", dedupeKey: `order.transition:${order.id}:${event}`, payload: { orderId: order.id, event } });
    if (event === "reject") {
      await releaseMealDrop(tx, order);
      await createRefundInTx(tx, order, {
        reason: "Kitchen declined the order",
        // One automatic refund per rejected order (the state machine also allows reject only once).
        idempotencyKey: UUID.test(order.id) ? order.id : randomUUID(),
        actorId: user.id,
        actorRole: user.role,
      });
    }
  });
  // Runs the refund now for a fast answer; the worker retries anything that fails.
  if (event === "reject") await processOutbox().catch(() => undefined);
  const row: OrderRow = one(await db.select().from(ordersTable).where(eq(ordersTable.id, orderId)).limit(1));
  return one(await toOrderDtos([row], user.role === "admin" ? "admin" : "vendor"));
}

/** Orders a vendor may see: never unpaid or failed checkouts. */
export async function listVendorOrders(vendorId: string): Promise<OrderRow[]> {
  return getDb()
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.vendorId, vendorId), inArray(ordersTable.paymentStatus, ["paid", "refund_pending", "refunded"])))
    .orderBy(desc(ordersTable.createdAt));
}
