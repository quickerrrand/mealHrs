import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type {
  MealDropCreateInput,
  MealDropPatchInput,
  VendorCatalogResponse,
  VendorDish,
  VendorDishInput,
  VendorDishPatch,
  VendorMealDrop,
  VendorStorefrontPatch,
  VendorStorefrontSettings,
  VendorZone,
  VendorZonesInput,
} from "@mealhrs/contracts";
import {
  coverageHubsTable,
  dishesTable,
  getDb,
  mealDropsTable,
  orderEventsTable,
  ordersTable,
  vendorDeliveryZonesTable,
  vendorsTable,
} from "../db/index";
import { env } from "../env";
import { parseJsonArray } from "../routes/catalog-mappers";
import { ApiFailure, one } from "./errors";
import { getHours } from "./hours";
import type { Tx } from "./payments";
import { parseOptionGroups } from "./pricing";
import { createRefundInTx, processOutbox } from "./refunds";

type DishRow = typeof dishesTable.$inferSelect;
type DropRow = typeof mealDropsTable.$inferSelect;
type VendorRow = typeof vendorsTable.$inferSelect;
type OrderRow = typeof ordersTable.$inferSelect;
type Actor = { id: string; role: string };

// Same pattern as 0010_catalog_kobo.sql: blocked unless FEATURE_RESTRICTED_GOODS.
const RESTRICTED = /(alcohol|wine|beer|spirit|liquor|cocktail|tobacco|cigar|shisha)/i;
const ASSET_PATH = /^\/assets\/[A-Za-z0-9_\-/]+\.(png|jpe?g|webp|avif)$/;

/** https on an IMAGE_HOSTS host, or a bundled /assets/ image. No credentials, ports or other schemes. */
export function isAllowedImageUrl(value: string, hosts: readonly string[] = env.IMAGE_HOSTS): boolean {
  if (ASSET_PATH.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && hosts.includes(url.hostname);
  } catch {
    return false;
  }
}

/** Stable ids from names, so carts keep working when a kitchen edits other parts of a dish. */
const nameId = (name: string) => createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 10);
const slugify = (value: string) =>
  value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";

function storedOptionGroups(groups: VendorDishInput["optionGroups"]) {
  return JSON.stringify(
    groups.map((g) => {
      const id = `g-${nameId(g.name)}`;
      return {
        id,
        name: g.name,
        required: g.required,
        selection: g.maxSelect > 1 ? "multiple" : "single",
        maxSelect: g.maxSelect,
        choices: g.options.map((o) => ({ id: `${id}-${nameId(o.name)}`, name: o.name, priceDeltaKobo: o.priceDeltaKobo, available: true })),
      };
    }),
  );
}

export function toVendorDish(row: DishRow): VendorDish {
  const raw = parseJsonArray<{ maxSelect?: unknown }>(row.optionGroups);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    priceKobo: row.priceKobo,
    imageUrl: row.imageUrl,
    allergens: row.allergens === null ? null : parseJsonArray<string>(row.allergens),
    optionGroups: parseOptionGroups(row.optionGroups).map((g, i) => {
      const max = raw[i]?.maxSelect;
      return {
        id: g.id,
        name: g.name,
        required: g.required,
        maxSelect: typeof max === "number" && max > 0 ? max : g.selection === "multiple" ? Math.max(1, g.choices.length) : 1,
        options: g.choices.map((c) => ({ id: c.id, name: c.name, priceDeltaKobo: c.priceDeltaKobo })),
      };
    }),
    isAvailable: row.isAvailable,
    restricted: row.restricted,
  };
}

const DROP_STATUSES = new Set<VendorMealDrop["status"]>(["scheduled", "open", "locked", "completed", "cancelled"]);
export const toVendorMealDrop = (row: DropRow): VendorMealDrop => ({
  id: row.id,
  dishId: row.dishId,
  title: row.title,
  batchDate: row.batchDate,
  cutoffAt: row.cutoffAt?.toISOString() ?? null,
  portionsMax: row.portionsMax,
  portionsReserved: row.portionsReserved,
  maxPerOrder: row.maxPerOrder,
  status: DROP_STATUSES.has(row.status as VendorMealDrop["status"]) ? (row.status as VendorMealDrop["status"]) : "scheduled",
});

const toZone = (z: typeof vendorDeliveryZonesTable.$inferSelect): VendorZone => ({
  areaId: z.areaId,
  name: z.name,
  state: z.state,
  enabled: z.enabled,
  deliveryFeeKobo: z.deliveryFeeKobo,
  minimumOrderKobo: z.minimumOrderKobo,
  estimate: z.estimate,
  immediateEnabled: z.immediateEnabled,
  scheduledEnabled: z.scheduledEnabled,
});

const toStorefront = (v: VendorRow): VendorStorefrontSettings => ({
  name: v.name,
  slug: v.slug,
  description: v.description,
  whatsAppPhone: v.whatsappPhone,
  pickupAddress: v.pickupAddress,
  pickupWindowNote: v.pickupWindowNote,
  fulfillmentModes: parseJsonArray<string>(v.fulfillmentModes).filter((m): m is "delivery" | "pickup" => m === "delivery" || m === "pickup"),
  acceptsOrders: v.acceptsOrders,
});

async function loadVendor(vendorId: string): Promise<VendorRow> {
  const [vendor]: VendorRow[] = await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)).limit(1);
  if (!vendor) throw new ApiFailure("not_found", "Kitchen not found.");
  return vendor;
}

export async function getVendorCatalog(vendorId: string): Promise<VendorCatalogResponse> {
  const vendor = await loadVendor(vendorId);
  const db = getDb();
  const [dishes, drops, zones]: [DishRow[], DropRow[], (typeof vendorDeliveryZonesTable.$inferSelect)[]] = await Promise.all([
    db.select().from(dishesTable).where(and(eq(dishesTable.vendorId, vendorId), isNull(dishesTable.archivedAt))).orderBy(dishesTable.name),
    db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendorId)).orderBy(mealDropsTable.batchDate),
    db.select().from(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendorId)).orderBy(vendorDeliveryZonesTable.name),
  ]);
  return {
    dishes: dishes.map(toVendorDish),
    mealDrops: drops.map(toVendorMealDrop),
    zones: zones.map(toZone),
    storefront: toStorefront(vendor),
    hours: await getHours(vendorId),
  };
}

/* ---------------------------------- Dishes --------------------------------- */

function checkDishFields(input: VendorDishPatch) {
  if (input.imageUrl !== undefined && !isAllowedImageUrl(input.imageUrl)) {
    throw new ApiFailure("validation_failed", "imageUrl: use an https image on an approved host.");
  }
  if (input.category !== undefined && RESTRICTED.test(input.category) && !env.FEATURE_RESTRICTED_GOODS) {
    throw new ApiFailure("feature_disabled", "This category cannot be sold on MealHrs.");
  }
}

function dishColumns(input: VendorDishPatch) {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.category !== undefined ? { category: input.category, restricted: RESTRICTED.test(input.category) } : {}),
    ...(input.priceKobo !== undefined ? { priceKobo: input.priceKobo } : {}),
    ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    ...(input.allergens !== undefined ? { allergens: input.allergens === null ? null : JSON.stringify(input.allergens) } : {}),
    ...(input.optionGroups !== undefined ? { optionGroups: storedOptionGroups(input.optionGroups) } : {}),
    ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
  };
}

export async function createDish(vendorId: string, input: VendorDishInput): Promise<VendorDish> {
  checkDishFields(input);
  await loadVendor(vendorId);
  const id = `dish-${randomUUID()}`;
  const row: DishRow = one(
    await getDb()
      .insert(dishesTable)
      .values({
        id,
        vendorId,
        slug: `${slugify(input.name)}-${id.slice(5, 13)}`,
        name: input.name,
        description: input.description,
        category: input.category,
        priceKobo: input.priceKobo,
        imageUrl: input.imageUrl,
        ...dishColumns(input),
        isAvailable: input.isAvailable ?? true,
      })
      .returning(),
  );
  return toVendorDish(row);
}

const ownDish = (vendorId: string, dishId: string) =>
  and(eq(dishesTable.id, dishId), eq(dishesTable.vendorId, vendorId), isNull(dishesTable.archivedAt));

export async function updateDish(vendorId: string, dishId: string, input: VendorDishPatch): Promise<VendorDish> {
  checkDishFields(input);
  const set = dishColumns(input);
  const db = getDb();
  const rows: DishRow[] =
    Object.keys(set).length > 0
      ? await db.update(dishesTable).set(set).where(ownDish(vendorId, dishId)).returning()
      : await db.select().from(dishesTable).where(ownDish(vendorId, dishId));
  // Another kitchen's dish is indistinguishable from a missing one.
  if (!rows[0]) throw new ApiFailure("not_found", "Dish not found.");
  return toVendorDish(rows[0]);
}

/** Soft archive: hidden everywhere and unorderable (is_available false); past orders keep their snapshot. */
export async function archiveDish(vendorId: string, dishId: string): Promise<void> {
  const rows: unknown[] = await getDb()
    .update(dishesTable)
    .set({ archivedAt: new Date(), isAvailable: false })
    .where(ownDish(vendorId, dishId))
    .returning({ id: dishesTable.id });
  if (rows.length === 0) throw new ApiFailure("not_found", "Dish not found.");
}

/* -------------------------------- Meal Drops ------------------------------- */

const future = (iso: string, now: Date) => {
  const at = new Date(iso);
  if (at.getTime() <= now.getTime()) throw new ApiFailure("validation_failed", "cutoffAt must be in the future.");
  return at;
};

export async function createMealDrop(vendorId: string, input: MealDropCreateInput, now = new Date()): Promise<VendorMealDrop> {
  const cutoffAt = future(input.cutoffAt, now);
  const [dish]: DishRow[] = await getDb().select().from(dishesTable).where(ownDish(vendorId, input.dishId)).limit(1);
  if (!dish) throw new ApiFailure("validation_failed", "dishId: choose one of your own dishes.");
  const row: DropRow = one(
    await getDb()
      .insert(mealDropsTable)
      .values({
        id: `drop-${randomUUID()}`,
        vendorId,
        dishId: dish.id,
        title: input.title,
        batchDate: input.batchDate,
        cutoffTime: cutoffAt.toISOString(),
        cutoffAt,
        portionsMax: input.portionsMax,
        maxPerOrder: input.maxPerOrder,
        status: "open",
      })
      .returning(),
  );
  return toVendorMealDrop(row);
}

/** Deterministic UUID for "the automatic refund of this order for this reason", so retries never refund twice. */
export function stableUuid(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Edits a drop. status 'cancelled' is final: in one transaction the drop is cancelled, unpaid orders are cancelled,
 * and every paid order is cancelled and fully refunded through the refund service (idempotent per order).
 */
export async function updateMealDrop(
  vendorId: string,
  dropId: string,
  input: MealDropPatchInput,
  actor: Actor,
  now = new Date(),
): Promise<{ mealDrop: VendorMealDrop; refundedOrders: number }> {
  const cutoffAt = input.cutoffAt === undefined ? undefined : future(input.cutoffAt, now);
  const result = await getDb().transaction(async (tx: Tx) => {
    const [drop]: DropRow[] = await tx
      .select()
      .from(mealDropsTable)
      .where(and(eq(mealDropsTable.id, dropId), eq(mealDropsTable.vendorId, vendorId)))
      .for("update")
      .limit(1);
    if (!drop) throw new ApiFailure("not_found", "Meal Drop not found.");
    if (drop.status === "cancelled") {
      if (input.status === "cancelled" && input.portionsMax === undefined && cutoffAt === undefined) return { drop, refundedOrders: 0 };
      throw new ApiFailure("conflict", "This Meal Drop was cancelled and cannot be changed.");
    }
    if (input.portionsMax !== undefined && input.portionsMax < drop.portionsReserved) {
      throw new ApiFailure("conflict", `${drop.portionsReserved} portions are already reserved; portionsMax cannot be lower.`);
    }
    if (input.portionsMax !== undefined && input.portionsMax < drop.maxPerOrder) {
      throw new ApiFailure("validation_failed", "portionsMax cannot be below the per-order limit.");
    }
    const status = input.status ?? (drop.status === "locked" && (input.portionsMax ?? 0) > drop.portionsReserved ? "open" : drop.status);
    const [updated]: DropRow[] = await tx
      .update(mealDropsTable)
      .set({
        status,
        ...(input.portionsMax !== undefined ? { portionsMax: input.portionsMax } : {}),
        ...(cutoffAt ? { cutoffAt, cutoffTime: cutoffAt.toISOString() } : {}),
      })
      .where(eq(mealDropsTable.id, drop.id))
      .returning();
    if (status !== "cancelled") return { drop: updated ?? drop, refundedOrders: 0 };

    const orders: OrderRow[] = await tx
      .select()
      .from(ordersTable)
      .where(and(eq(ordersTable.mealDropId, drop.id), notInArray(ordersTable.orderStatus, ["cancelled", "timed_out"])))
      .for("update");
    let refundedOrders = 0;
    for (const order of orders) {
      await tx.update(ordersTable).set({ orderStatus: "cancelled", updatedAt: new Date() }).where(eq(ordersTable.id, order.id));
      await tx.insert(orderEventsTable).values({
        orderId: order.id,
        type: "meal_drop_cancelled",
        detail: "The kitchen cancelled this Meal Drop.",
        actorId: actor.id,
        actorRole: actor.role,
      });
      if (order.paymentStatus !== "paid") continue; // pending checkouts are cancelled; nothing was charged
      await createRefundInTx(tx, order, {
        reason: "Meal Drop cancelled by the kitchen",
        idempotencyKey: stableUuid(`meal-drop-cancel:${order.id}`),
        actorId: actor.id,
        actorRole: actor.role,
      });
      refundedOrders += 1;
    }
    return { drop: updated ?? drop, refundedOrders };
  });
  // Same as vendor reject: execute refunds now; failures stay queued for the worker.
  if (result.refundedOrders > 0) await processOutbox().catch(() => undefined);
  return { mealDrop: toVendorMealDrop(result.drop), refundedOrders: result.refundedOrders };
}

/* ------------------------------ Zones / storefront ------------------------------ */

/** Replaces the kitchen's delivery zones. Every areaId must be a known coverage hub. */
export async function replaceZones(vendorId: string, input: VendorZonesInput): Promise<VendorZone[]> {
  await loadVendor(vendorId);
  const areaIds = input.zones.map((z) => z.areaId);
  const hubs: (typeof coverageHubsTable.$inferSelect)[] = areaIds.length
    ? await getDb().select().from(coverageHubsTable).where(inArray(coverageHubsTable.areaId, areaIds))
    : [];
  const unknown = areaIds.filter((id) => !hubs.some((h) => h.areaId === id));
  if (unknown.length > 0) throw new ApiFailure("validation_failed", `Unknown area: ${unknown.join(", ")}.`);

  await getDb().transaction(async (tx: Tx) => {
    await tx.delete(vendorDeliveryZonesTable).where(eq(vendorDeliveryZonesTable.vendorId, vendorId));
    if (input.zones.length === 0) return;
    await tx.insert(vendorDeliveryZonesTable).values(
      input.zones.map((z) => {
        const hub = one(hubs.filter((h) => h.areaId === z.areaId));
        return { id: `zone-${randomUUID()}`, vendorId, name: hub.name, state: hub.state, ...z };
      }),
    );
  });
  return (await getVendorCatalog(vendorId)).zones;
}

export async function updateStorefront(vendorId: string, input: VendorStorefrontPatch): Promise<VendorStorefrontSettings> {
  const set = {
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.whatsAppPhone !== undefined ? { whatsappPhone: input.whatsAppPhone } : {}),
    ...(input.pickupAddress !== undefined ? { pickupAddress: input.pickupAddress } : {}),
    ...(input.pickupWindowNote !== undefined ? { pickupWindowNote: input.pickupWindowNote } : {}),
    ...(input.fulfillmentModes !== undefined ? { fulfillmentModes: JSON.stringify(input.fulfillmentModes) } : {}),
    ...(input.acceptsOrders !== undefined ? { acceptsOrders: input.acceptsOrders } : {}),
  };
  const rows: VendorRow[] =
    Object.keys(set).length > 0
      ? await getDb().update(vendorsTable).set(set).where(eq(vendorsTable.id, vendorId)).returning()
      : [await loadVendor(vendorId)];
  if (!rows[0]) throw new ApiFailure("not_found", "Kitchen not found.");
  return toStorefront(rows[0]);
}
