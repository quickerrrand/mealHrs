import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, dishesTable, ordersTable, vendorDeliveryZonesTable, vendorsTable } from "./db/index";
import { asOrderId, asVendorId, ngn } from "@mealhrs/domain";
import { effectiveRemaining } from "./vendor-catalog";
import { immediateOrdersOpen } from "./vendor-delivery";

type Failure = { status: number; error: { code: string; message: string } };
const fail = (status: number, code: string, message: string): Failure => ({ status, error: { code, message } });
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const nonempty = (value: unknown, max = 500): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function orderResponse(order: typeof ordersTable.$inferSelect, status: 200 | 201) {
  return {
    status,
    success: true as const,
    order: {
      id: asOrderId(order.id), reference: order.reference,
      vendorId: asVendorId(order.vendorId), vendorName: order.vendorName,
      orderingMode: "immediate" as const,
      fulfillmentMode: order.fulfillmentMode as "delivery" | "pickup",
      fulfillmentStatus: "scheduled" as const,
      orderStatus: "pending_vendor" as const,
      paymentStatus: "pending" as const,
      fulfillmentWindow: "Pending payment",
      subtotal: ngn(order.subtotalNgn), deliveryFee: ngn(order.deliveryFeeNgn),
      serviceFee: ngn(order.packagingFeeNgn), total: ngn(order.totalNgn),
      createdAt: order.createdAt.toISOString(), items: JSON.parse(order.items),
      events: [{ label: "Order created", occurredAt: "Just now", detail: "Awaiting payment." }],
    },
  };
}

export async function createPendingOrder(input: unknown, customer: { id: string; name: string; phone: string | null }) {
  if (!object(input) || !nonempty(input.vendorId, 128) || !["delivery", "pickup"].includes(String(input.fulfillmentMode)) || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 30 || typeof input.clientRequestId !== "string" || !requestIdPattern.test(input.clientRequestId)) {
    return fail(400, "invalid_input", "Provide a vendor, fulfillment mode, and 1 to 30 items.");
  }
  const mode = input.fulfillmentMode as "delivery" | "pickup";
  if (mode === "delivery" && (!nonempty(input.areaId, 128) || !nonempty(input.deliveryAddress, 500))) {
    return fail(400, "invalid_input", "Delivery requires an area and address.");
  }
  const db = getDb();
  const requestHash = crypto.createHash("sha256").update(JSON.stringify({ vendorId: input.vendorId, fulfillmentMode: mode, areaId: input.areaId, deliveryAddress: input.deliveryAddress, items: input.items })).digest("hex");
  const prior = (await db.select().from(ordersTable).where(eq(ordersTable.clientRequestId, input.clientRequestId)))[0] as typeof ordersTable.$inferSelect | undefined;
  if (prior) {
    if (prior.customerId !== customer.id || prior.requestHash !== requestHash) return fail(409, "idempotency_conflict", "This request ID has already been used for a different order.");
    return orderResponse(prior, 200);
  }
  const vendor = (await db.select().from(vendorsTable).where(eq(vendorsTable.id, input.vendorId)))[0];
  if (!vendor || vendor.status !== "approved" || !vendor.acceptsOrders) return fail(409, "vendor_unavailable", "This kitchen is not accepting orders.");
  if (!immediateOrdersOpen(vendor)) return fail(409, "vendor_unavailable", "Immediate ordering is closed for this kitchen.");
  let modes: unknown;
  try { modes = JSON.parse(vendor.fulfillmentModes); } catch { return fail(409, "vendor_unavailable", "This kitchen is not accepting orders."); }
  if (!Array.isArray(modes) || !modes.includes(mode)) return fail(409, "fulfillment_unavailable", "This fulfillment option is unavailable.");

  const items: Array<Record<string, unknown>> = [];
  const requestedByDish = new Map<string, number>();
  let subtotal = 0;
  for (const raw of input.items) {
    if (!object(raw) || !nonempty(raw.dishId, 128) || !Number.isSafeInteger(raw.quantity) || (raw.quantity as number) < 1 || (raw.quantity as number) > 50 || (raw.offerId !== undefined && raw.offerId !== `offer-${raw.dishId}`) || (raw.selectedOptions !== undefined && !Array.isArray(raw.selectedOptions))) {
      return fail(400, "invalid_item", "Each item needs a valid dish, quantity, and options.");
    }
    const dish = (await db.select().from(dishesTable).where(eq(dishesTable.id, raw.dishId)))[0];
    if (!dish || dish.vendorId !== vendor.id || !dish.isAvailable || dish.archived) return fail(409, "item_unavailable", "An item is unavailable from this kitchen.");
    const requested = (requestedByDish.get(dish.id) ?? 0) + (raw.quantity as number);
    if (requested > effectiveRemaining(dish)) return fail(409, "item_unavailable", "Not enough portions are available today.");
    requestedByDish.set(dish.id, requested);
    let groups: unknown;
    try { groups = JSON.parse(dish.optionGroups); } catch { return fail(409, "item_unavailable", "An item is unavailable from this kitchen."); }
    if (!Array.isArray(groups)) return fail(409, "item_unavailable", "An item is unavailable from this kitchen.");
    const chosen = Array.isArray(raw.selectedOptions) ? raw.selectedOptions : [];
    if (chosen.length > 0 && groups.length === 0) return fail(409, "option_unavailable", "This dish has no orderable options. Remove its selected options and review the menu.");
    const selectedOptions: Array<{ name: string; value: string; priceDelta: { amount: number; currency: "NGN" } }> = [];
    let optionsPrice = 0;
    for (const group of groups) {
      if (!object(group) || !Array.isArray(group.choices)) return fail(409, "item_unavailable", "An item is unavailable from this kitchen.");
      const matches = chosen.filter((choice) => object(choice) && choice.name === group.name);
      if ((group.required && matches.length === 0) || (group.selection === "single" && matches.length > 1)) return fail(400, "invalid_option", "Choose valid dish options.");
      for (const selected of matches) {
        if (!object(selected)) return fail(400, "invalid_option", "Choose valid dish options.");
        const choice = group.choices.find((candidate) => object(candidate) && candidate.name === selected.value);
        if (!object(choice) || choice.available !== true || !object(choice.priceDelta) || !Number.isSafeInteger(choice.priceDelta.amount) || (choice.priceDelta.amount as number) < 0 || matches.filter((entry) => object(entry) && entry.value === selected.value).length > 1) return fail(400, "invalid_option", "Choose valid dish options.");
        const delta = choice.priceDelta.amount as number;
        optionsPrice += delta;
        selectedOptions.push({ name: String(group.name), value: String(choice.name), priceDelta: ngn(delta) });
      }
    }
    if (selectedOptions.length !== chosen.length) return fail(409, "option_unavailable", "A selected option is not available for this dish. Review the menu and choose again.");
    const line = (dish.priceNgn + optionsPrice) * (raw.quantity as number);
    if (!Number.isSafeInteger(line)) return fail(400, "invalid_item", "Item total is too large.");
    subtotal += line;
    items.push({ id: crypto.randomUUID(), dishId: dish.id, offerId: `offer-${dish.id}`, name: dish.name, imageUrl: dish.imageUrl, unitPrice: ngn(dish.priceNgn), quantity: raw.quantity, selectedOptions });
  }
  if (!Number.isSafeInteger(subtotal)) return fail(400, "invalid_item", "Order total is too large.");
  let deliveryFee = 0;
  if (mode === "delivery") {
    const zones = await db.select().from(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendor.id));
    const zone = zones.find((entry: typeof vendorDeliveryZonesTable.$inferSelect) => entry.areaId === input.areaId && entry.enabled && entry.immediateEnabled);
    if (!zone) return fail(409, "delivery_unavailable", "This kitchen does not deliver to that area.");
    if (subtotal < zone.minimumOrderNgn) return fail(409, "minimum_order", `Minimum food subtotal is NGN ${zone.minimumOrderNgn}.`);
    deliveryFee = zone.deliveryFeeNgn;
  }
  const serviceFee = 300;
  const total = subtotal + deliveryFee + serviceFee;
  if (!Number.isSafeInteger(total)) return fail(400, "invalid_item", "Order total is too large.");
  const id = `order-${crypto.randomUUID()}`;
  const reference = `MH-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const address = mode === "delivery" ? (input.deliveryAddress as string).trim() : "Pickup";
  const created = await db.insert(ordersTable).values({ id, clientRequestId: input.clientRequestId, requestHash, reference, customerId: customer.id, vendorId: vendor.id, vendorName: vendor.name, totalNgn: total, subtotalNgn: subtotal, deliveryFeeNgn: deliveryFee, packagingFeeNgn: serviceFee, fulfillmentMode: mode, fulfillmentStatus: "scheduled", paymentStatus: "pending", deliveryAddress: address, customerName: customer.name, customerPhone: customer.phone, paystackReference: null, items: JSON.stringify(items) }).onConflictDoNothing({ target: ordersTable.clientRequestId }).returning();
  if (created[0]) return orderResponse(created[0], 201);
  const concurrent = (await db.select().from(ordersTable).where(eq(ordersTable.clientRequestId, input.clientRequestId)))[0] as typeof ordersTable.$inferSelect | undefined;
  if (!concurrent || concurrent.customerId !== customer.id || concurrent.requestHash !== requestHash) return fail(409, "idempotency_conflict", "This request ID has already been used for a different order.");
  return orderResponse(concurrent, 200);
}
