import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  vendorsTable,
  dishesTable,
  mealDropsTable,
} from "../db/index";
import {
  asVendorId,
  asDishId,
  asMealDropId,
} from "@mealhrs/domain";
import { toMenuOffer } from "./catalog-mappers";

export async function catalogRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* CATALOG                                                                    */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/catalog/meals", async () => {
    const db = getDb();
    const dishes = await db.select().from(dishesTable);
    const vendors = await db.select().from(vendorsTable);

    return dishes.map((dish: typeof dishesTable.$inferSelect) => {
      const vendor = vendors.find((v: typeof vendorsTable.$inferSelect) => v.id === dish.vendorId);
      return {
        dish: {
          id: asDishId(dish.id),
          vendorId: asVendorId(dish.vendorId),
          name: dish.name,
          slug: dish.slug,
          description: dish.description,
          category: dish.category,
          allergens: JSON.parse(dish.allergens),
          optionGroups: JSON.parse(dish.optionGroups),
        },
        offer: toMenuOffer(dish),
        vendor: vendor
          ? {
              id: asVendorId(vendor.id),
              slug: vendor.slug,
              name: vendor.name,
              handle: vendor.handle,
              description: vendor.description,
              publicArea: vendor.publicArea,
              category: vendor.category,
              verified: vendor.verified,
              rating: Number(vendor.rating),
              reviewCount: vendor.reviewCount,
              avatarUrl: vendor.avatarUrl,
              coverUrl: vendor.coverUrl,
              acceptsOrders: vendor.acceptsOrders,
              fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
            }
          : null,
      };
    });
  });

  app.get("/v1/catalog/vendors/:slug", async (req, reply) => {
    const { slug } = req.params as { slug: string };
    const db = getDb();
    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.slug, slug));
    const vendor = vendors[0];

    if (!vendor) {
      return reply.code(404).send({ error: "Vendor not found" });
    }

    return {
      id: asVendorId(vendor.id),
      slug: vendor.slug,
      name: vendor.name,
      handle: vendor.handle,
      description: vendor.description,
      publicArea: vendor.publicArea,
      category: vendor.category,
      verified: vendor.verified,
      rating: Number(vendor.rating),
      reviewCount: vendor.reviewCount,
      avatarUrl: vendor.avatarUrl,
      coverUrl: vendor.coverUrl,
      acceptsOrders: vendor.acceptsOrders,
      fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
    };
  });

  app.get("/v1/catalog/vendors/:vendorId/menu", async (req) => {
    const { vendorId } = req.params as { vendorId: string };
    const db = getDb();
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.vendorId, vendorId));

    return dishes.map((d: typeof dishesTable.$inferSelect) => ({
      dish: {
        id: asDishId(d.id),
        vendorId: asVendorId(d.vendorId),
        name: d.name,
        slug: d.slug,
        description: d.description,
        category: d.category,
        imageUrl: d.imageUrl,
        allergens: JSON.parse(d.allergens),
        optionGroups: JSON.parse(d.optionGroups),
      },
      offer: toMenuOffer(d),
    }));
  });

  app.get("/v1/catalog/vendors/:vendorId/meal-drops", async (req) => {
    const { vendorId } = req.params as { vendorId: string };
    const db = getDb();
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendorId));

    return drops.map((drop: typeof mealDropsTable.$inferSelect) => ({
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
      items: [
        {
          offerId: `offer-${drop.dishId}`,
          dishId: asDishId(drop.dishId),
          quantityLimit: 4,
        },
      ],
    }));
  });

  app.get("/v1/catalog/dishes/:dishId", async (req, reply) => {
    const { dishId } = req.params as { dishId: string };
    const db = getDb();
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.id, dishId));
    const dish = dishes[0];

    if (!dish) {
      return reply.code(404).send({ error: "Dish not found" });
    }

    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, dish.vendorId));
    const vendor = vendors[0];

    return {
      dish: {
        id: asDishId(dish.id),
        vendorId: asVendorId(dish.vendorId),
        name: dish.name,
        slug: dish.slug,
        description: dish.description,
        category: dish.category,
        allergens: JSON.parse(dish.allergens),
        optionGroups: JSON.parse(dish.optionGroups),
      },
      offer: toMenuOffer(dish),
      vendor: vendor
        ? {
            id: asVendorId(vendor.id),
            slug: vendor.slug,
            name: vendor.name,
            handle: vendor.handle,
            description: vendor.description,
            publicArea: vendor.publicArea,
            category: vendor.category,
            verified: vendor.verified,
            rating: Number(vendor.rating),
            reviewCount: vendor.reviewCount,
            avatarUrl: vendor.avatarUrl,
            coverUrl: vendor.coverUrl,
            acceptsOrders: vendor.acceptsOrders,
            fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
          }
        : null,
    };
  });

  app.get("/v1/catalog/offers/:offerId", async (req, reply) => {
    const { offerId } = req.params as { offerId: string };
    const db = getDb();
    const dishId = offerId.startsWith("offer-") ? offerId.replace("offer-", "") : offerId;
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.id, dishId));
    const dish = dishes[0];

    if (!dish) {
      return reply.code(404).send({ error: "Offer not found" });
    }

    const offer = toMenuOffer(dish);
    return {
      ...offer,
      id: offerId,
    };
  });

  app.get("/v1/catalog/meal-drops/:mealDropId", async (req, reply) => {
    const { mealDropId } = req.params as { mealDropId: string };
    const db = getDb();
    const drops = await db.select().from(mealDropsTable).where(eq(mealDropsTable.id, mealDropId));
    const drop = drops[0];

    if (!drop) {
      return reply.code(404).send({ error: "Meal Drop not found" });
    }

    const vendors = await db.select().from(vendorsTable).where(eq(vendorsTable.id, drop.vendorId));
    const vendor = vendors[0];
    const dropDishes = await db.select().from(dishesTable).where(eq(dishesTable.id, drop.dishId));

    return {
      mealDrop: {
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
        items: [
          {
            offerId: `offer-${drop.dishId}`,
            dishId: asDishId(drop.dishId),
            quantityLimit: 4,
          },
        ],
      },
      vendor: vendor
        ? {
            id: asVendorId(vendor.id),
            slug: vendor.slug,
            name: vendor.name,
            handle: vendor.handle,
            description: vendor.description,
            publicArea: vendor.publicArea,
            category: vendor.category,
            verified: vendor.verified,
            rating: Number(vendor.rating),
            reviewCount: vendor.reviewCount,
            avatarUrl: vendor.avatarUrl,
            coverUrl: vendor.coverUrl,
            acceptsOrders: vendor.acceptsOrders,
            fulfillmentModes: JSON.parse(vendor.fulfillmentModes),
          }
        : null,
      dishes: dropDishes.map((d: typeof dishesTable.$inferSelect) => ({
        id: asDishId(d.id),
        vendorId: asVendorId(d.vendorId),
        name: d.name,
        slug: d.slug,
        description: d.description,
        category: d.category,
        allergens: JSON.parse(d.allergens),
        optionGroups: JSON.parse(d.optionGroups),
      })),
    };
  });
}
