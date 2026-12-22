import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, vendorsTable, dishesTable, mealDropsTable } from "../db/index";
import { asVendorId, asDishId, asMealDropId, asOfferId, type MealDrop, type MealDropStatus } from "@mealhrs/domain";
import { toMenuOffer, toPublicDish, toPublicVendor } from "./catalog-mappers";
import { parseOrReply, sendError } from "../plugins/errors";

type VendorRow = typeof vendorsTable.$inferSelect;
type DishRow = typeof dishesTable.$inferSelect;
type DropRow = typeof mealDropsTable.$inferSelect;

const key = z.string().trim().min(1).max(128);
const slugParams = z.object({ slug: key });
const vendorParams = z.object({ vendorId: key });
const dishParams = z.object({ dishId: key });
const offerParams = z.object({ offerId: key });
const dropParams = z.object({ mealDropId: key });

// Only reviewed kitchens are public (C-12); archived dishes never are (EG-4).
const isPublic = eq(vendorsTable.status, "approved");
const notArchived = isNull(dishesTable.archivedAt);

/** DB drop lifecycle (scheduled/open/locked/completed/cancelled) → the public domain status. */
function dropStatus(drop: DropRow, now: Date): MealDropStatus {
  if (drop.status === "cancelled") return "cancelled";
  if (drop.status === "scheduled") return "upcoming";
  if (drop.status === "locked" || drop.portionsReserved >= drop.portionsMax) return "sold_out";
  if (drop.status !== "open" || !drop.cutoffAt || drop.cutoffAt.getTime() <= now.getTime()) return "cutoff_passed";
  return "open";
}

function toMealDrop(drop: DropRow, dish: DishRow | undefined, now = new Date()): MealDrop {
  return {
    id: asMealDropId(drop.id),
    vendorId: asVendorId(drop.vendorId),
    slug: drop.id, // shortcut: drops have no slug column; the id is URL-safe and unique.
    name: drop.title,
    description: drop.title,
    imageUrl: dish?.imageUrl || "/assets/hero-jollof.png",
    timezone: "Africa/Lagos",
    // NULL cutoff means closed (status is cutoff_passed); report the batch day rather than an empty timestamp.
    cutoffAt: drop.cutoffAt?.toISOString() ?? drop.batchDate,
    fulfillmentDate: drop.batchDate,
    fulfillmentWindow: "1:00–4:00 PM", // shortcut: no window column yet; add one when vendors set pickup/delivery windows.
    status: dropStatus(drop, now),
    capacity: drop.portionsMax,
    remainingCapacity: Math.max(0, drop.portionsMax - drop.portionsReserved),
    items: [{ dishId: asDishId(drop.dishId), offerId: asOfferId(`offer-${drop.dishId}`), quantityLimit: Math.max(1, drop.maxPerOrder) }],
  };
}

async function approvedVendor(vendorId: string): Promise<VendorRow | undefined> {
  const rows: VendorRow[] = await getDb().select().from(vendorsTable).where(and(eq(vendorsTable.id, vendorId), isPublic));
  return rows[0];
}

export async function catalogRoutes(app: FastifyInstance) {
  app.get("/v1/catalog/meals", async () => {
    const db = getDb();
    const vendors: VendorRow[] = await db.select().from(vendorsTable).where(isPublic);
    const byId = new Map(vendors.map((v) => [v.id, v]));
    const dishes: DishRow[] = vendors.length
      ? await db.select().from(dishesTable).where(and(inArray(dishesTable.vendorId, [...byId.keys()]), notArchived))
      : [];

    return dishes.flatMap((dish) => {
      const vendor = byId.get(dish.vendorId);
      return vendor ? [{ dish: toPublicDish(dish), offer: toMenuOffer(dish), vendor: toPublicVendor(vendor) }] : [];
    });
  });

  app.get("/v1/catalog/vendors/:slug", async (req, reply) => {
    const params = parseOrReply(slugParams, req.params, reply);
    if (!params) return reply;
    const vendors: VendorRow[] = await getDb()
      .select()
      .from(vendorsTable)
      .where(and(eq(vendorsTable.slug, params.slug), isPublic));
    const vendor = vendors[0];
    if (!vendor) return sendError(reply, "not_found", "Vendor not found");
    return toPublicVendor(vendor);
  });

  app.get("/v1/catalog/vendors/:vendorId/menu", async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    if (!(await approvedVendor(params.vendorId))) return [];
    const dishes: DishRow[] = await getDb().select().from(dishesTable).where(and(eq(dishesTable.vendorId, params.vendorId), notArchived));
    return dishes.map((d) => ({ dish: toPublicDish(d), offer: toMenuOffer(d) }));
  });

  app.get("/v1/catalog/vendors/:vendorId/meal-drops", async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    if (!(await approvedVendor(params.vendorId))) return [];
    const db = getDb();
    const drops: DropRow[] = await db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, params.vendorId));
    const dishes: DishRow[] = drops.length ? await db.select().from(dishesTable).where(inArray(dishesTable.id, drops.map((d) => d.dishId))) : [];
    return drops.map((drop) => toMealDrop(drop, dishes.find((d) => d.id === drop.dishId)));
  });

  app.get("/v1/catalog/dishes/:dishId", async (req, reply) => {
    const params = parseOrReply(dishParams, req.params, reply);
    if (!params) return reply;
    const db = getDb();
    const dishes: DishRow[] = await db.select().from(dishesTable).where(and(eq(dishesTable.id, params.dishId), notArchived));
    const dish = dishes[0];
    if (!dish) return sendError(reply, "not_found", "Dish not found");

    const vendor = await approvedVendor(dish.vendorId);
    if (!vendor) return sendError(reply, "not_found", "Dish not found");
    return { dish: toPublicDish(dish), offer: toMenuOffer(dish), vendor: toPublicVendor(vendor) };
  });

  app.get("/v1/catalog/offers/:offerId", async (req, reply) => {
    const params = parseOrReply(offerParams, req.params, reply);
    if (!params) return reply;
    const dishId = params.offerId.startsWith("offer-") ? params.offerId.slice("offer-".length) : params.offerId;
    const dishes: DishRow[] = await getDb().select().from(dishesTable).where(and(eq(dishesTable.id, dishId), notArchived));
    const dish = dishes[0];
    if (!dish || !(await approvedVendor(dish.vendorId))) return sendError(reply, "not_found", "Offer not found");
    return { ...toMenuOffer(dish), id: params.offerId };
  });

  app.get("/v1/catalog/meal-drops/:mealDropId", async (req, reply) => {
    const params = parseOrReply(dropParams, req.params, reply);
    if (!params) return reply;
    const db = getDb();
    const drops: DropRow[] = await db.select().from(mealDropsTable).where(eq(mealDropsTable.id, params.mealDropId));
    const drop = drops[0];
    if (!drop) return sendError(reply, "not_found", "Meal Drop not found");

    const vendor = await approvedVendor(drop.vendorId);
    if (!vendor) return sendError(reply, "not_found", "Meal Drop not found");
    const dropDishes: DishRow[] = await db.select().from(dishesTable).where(eq(dishesTable.id, drop.dishId));

    return { mealDrop: toMealDrop(drop, dropDishes[0]), vendor: toPublicVendor(vendor), dishes: dropDishes.map(toPublicDish) };
  });
}
