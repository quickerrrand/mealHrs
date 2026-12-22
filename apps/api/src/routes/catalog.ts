import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, vendorsTable, dishesTable, mealDropsTable } from "../db/index";
import { asVendorId, asDishId, asMealDropId } from "@mealhrs/domain";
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

function toMealDrop(drop: DropRow) {
  return {
    id: asMealDropId(drop.id),
    vendorId: asVendorId(drop.vendorId),
    name: drop.title,
    summary: drop.title,
    scheduledDate: drop.batchDate,
    orderCutoff: drop.cutoffTime,
    fulfillmentWindow: drop.batchDate + ", 1:00–4:00 PM",
    totalPortions: drop.portionsMax,
    reservedPortions: drop.portionsReserved,
    status: drop.status,
    imageUrl: "/assets/hero-jollof.png",
    items: [{ offerId: `offer-${drop.dishId}`, dishId: asDishId(drop.dishId), quantityLimit: 4 }],
  };
}

export async function catalogRoutes(app: FastifyInstance) {
  app.get("/v1/catalog/meals", async () => {
    const db = getDb();
    const vendors: VendorRow[] = await db.select().from(vendorsTable).where(isPublic);
    const byId = new Map(vendors.map((v) => [v.id, v]));
    const dishes: DishRow[] = vendors.length
      ? await db.select().from(dishesTable).where(and(inArray(dishesTable.vendorId, [...byId.keys()]), notArchived))
      : [];

    return dishes.map((dish) => {
      const vendor = byId.get(dish.vendorId);
      return { dish: toPublicDish(dish), offer: toMenuOffer(dish), vendor: vendor ? toPublicVendor(vendor) : null };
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
    const dishes: DishRow[] = await getDb().select().from(dishesTable).where(and(eq(dishesTable.vendorId, params.vendorId), notArchived));
    return dishes.map((d) => ({ dish: toPublicDish(d), offer: toMenuOffer(d) }));
  });

  app.get("/v1/catalog/vendors/:vendorId/meal-drops", async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    const drops: DropRow[] = await getDb().select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, params.vendorId));
    return drops.map(toMealDrop);
  });

  app.get("/v1/catalog/dishes/:dishId", async (req, reply) => {
    const params = parseOrReply(dishParams, req.params, reply);
    if (!params) return reply;
    const db = getDb();
    const dishes: DishRow[] = await db.select().from(dishesTable).where(and(eq(dishesTable.id, params.dishId), notArchived));
    const dish = dishes[0];
    if (!dish) return sendError(reply, "not_found", "Dish not found");

    const vendors: VendorRow[] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, dish.vendorId));
    const vendor = vendors[0];
    return { dish: toPublicDish(dish), offer: toMenuOffer(dish), vendor: vendor ? toPublicVendor(vendor) : null };
  });

  app.get("/v1/catalog/offers/:offerId", async (req, reply) => {
    const params = parseOrReply(offerParams, req.params, reply);
    if (!params) return reply;
    const dishId = params.offerId.startsWith("offer-") ? params.offerId.slice("offer-".length) : params.offerId;
    const dishes: DishRow[] = await getDb().select().from(dishesTable).where(and(eq(dishesTable.id, dishId), notArchived));
    const dish = dishes[0];
    if (!dish) return sendError(reply, "not_found", "Offer not found");
    return { ...toMenuOffer(dish), id: params.offerId };
  });

  app.get("/v1/catalog/meal-drops/:mealDropId", async (req, reply) => {
    const params = parseOrReply(dropParams, req.params, reply);
    if (!params) return reply;
    const db = getDb();
    const drops: DropRow[] = await db.select().from(mealDropsTable).where(eq(mealDropsTable.id, params.mealDropId));
    const drop = drops[0];
    if (!drop) return sendError(reply, "not_found", "Meal Drop not found");

    const vendors: VendorRow[] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, drop.vendorId));
    const vendor = vendors[0];
    const dropDishes: DishRow[] = await db.select().from(dishesTable).where(eq(dishesTable.id, drop.dishId));

    return {
      mealDrop: toMealDrop(drop),
      vendor: vendor ? toPublicVendor(vendor) : null,
      dishes: dropDishes.map(toPublicDish),
    };
  });
}
