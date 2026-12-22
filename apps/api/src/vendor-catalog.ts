import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, eq } from "drizzle-orm";
import { vendorImmediateDishInputSchema, vendorImmediateDishUpdateSchema } from "@mealhrs/contracts";
import { asDishId, asVendorId, ngn } from "@mealhrs/domain";
import { currentUser } from "./auth";
import { getDb, dishesTable, vendorsTable } from "./db/index";

type Dish = typeof dishesTable.$inferSelect;
const error = (code: string, message: string) => ({ error: { code, message } });
const today = () => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
export function imageUrlsAllowed(urls: string[], allowedHost = process.env.MEDIA_ALLOWED_HOST) {
  return urls.every((value) => {
    if (value.startsWith("/assets/")) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !!allowedHost && url.hostname.toLowerCase() === allowedHost.toLowerCase();
    } catch { return false; }
  });
}
export const effectiveRemaining = (dish: Dish) => dish.inventoryDate === today() ? dish.remainingToday : dish.dailyLimit;
export const dishImages = (dish: Dish): string[] => JSON.parse(dish.imageUrls) as string[];
export function publicDish(dish: Dish) {
  return {
    id: asDishId(dish.id), vendorId: asVendorId(dish.vendorId), name: dish.name,
    slug: dish.slug, description: dish.description, category: dish.category,
    imageUrl: dish.imageUrl, imageUrls: dishImages(dish),
    allergens: JSON.parse(dish.allergens), optionGroups: JSON.parse(dish.optionGroups),
  };
}
export function immediateOffer(dish: Dish) {
  const available = dish.isAvailable && !dish.archived && effectiveRemaining(dish) > 0;
  return {
    id: `offer-${dish.id}`, dishId: asDishId(dish.id), vendorId: asVendorId(dish.vendorId),
    orderingMode: "immediate" as const, price: ngn(dish.priceNgn), isAvailable: available,
    availability: available
      ? { status: "available_now" as const, preparationEstimate: dish.preparationEstimate }
      : { status: "unavailable" as const, reason: dish.archived ? "Archived" : !dish.isAvailable ? "Currently unavailable" : "Sold out for today" },
    availableFulfillment: ["delivery", "pickup"] as const, type: "immediate" as const,
  };
}
export const vendorDishRecord = (dish: Dish) => ({
  dish: publicDish(dish), offer: immediateOffer(dish), dailyLimit: dish.dailyLimit,
  remainingToday: effectiveRemaining(dish), archived: dish.archived,
});

function invalid(reply: FastifyReply, message = "Check the dish details and try again.") {
  return reply.code(400).send(error("invalid_input", message));
}
async function vendorFor(userId: string, reply: FastifyReply) {
  const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, userId)))[0];
  if (!vendor || vendor.status !== "approved") {
    reply.code(403).send(error("forbidden", "Vendor access requires an approved kitchen."));
    return null;
  }
  return vendor;
}

export function registerVendorCatalog(app: FastifyInstance) {
  app.get("/v1/vendor/dishes", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const dishes = await getDb().select().from(dishesTable).where(eq(dishesTable.vendorId, vendor.id));
    return { items: dishes.map(vendorDishRecord) };
  });

  app.post("/v1/vendor/dishes", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const parsed = vendorImmediateDishInputSchema.safeParse(req.body);
    if (!parsed.success) return invalid(reply);
    const input = parsed.data;
    if (!imageUrlsAllowed(input.imageUrls)) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    const id = `dish-${crypto.randomUUID()}`;
    const slug = `${input.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "dish"}-${id.slice(-8)}`;
    const [dish] = await getDb().insert(dishesTable).values({
      id, vendorId: vendor.id, slug, name: input.name, description: input.description,
      category: input.category, priceNgn: input.priceNgn,
      imageUrl: input.imageUrls[0] ?? "/assets/dish-placeholder.svg",
      imageUrls: JSON.stringify(input.imageUrls), allergens: JSON.stringify(input.allergens),
      optionGroups: JSON.stringify(input.optionGroups), dailyLimit: input.dailyLimit,
      remainingToday: input.dailyLimit, inventoryDate: today(),
      preparationEstimate: input.preparationEstimate, vendorCreated: true,
    }).returning();
    return reply.code(201).send({ item: vendorDishRecord(dish) });
  });

  app.patch("/v1/vendor/dishes/:id", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const { id } = req.params as { id: string };
    if (!id || id.length > 128) return invalid(reply, "Provide a valid dish ID.");
    const parsed = vendorImmediateDishUpdateSchema.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) return invalid(reply);
    const input = parsed.data;
    if (input.imageUrls && !imageUrlsAllowed(input.imageUrls)) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    const db = getDb();
    const existing = (await db.select().from(dishesTable).where(and(eq(dishesTable.id, id), eq(dishesTable.vendorId, vendor.id))))[0];
    if (!existing) return reply.code(404).send(error("not_found", "Dish not found."));
    const dailyLimit = input.dailyLimit ?? existing.dailyLimit;
    const remainingToday = input.remainingToday ?? Math.min(effectiveRemaining(existing), dailyLimit);
    if (remainingToday > dailyLimit) return invalid(reply, "Remaining portions cannot exceed the daily limit.");
    const [dish] = await db.update(dishesTable).set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.priceNgn !== undefined ? { priceNgn: input.priceNgn } : {}),
      ...(input.imageUrls !== undefined ? { imageUrls: JSON.stringify(input.imageUrls), imageUrl: input.imageUrls[0] ?? "/assets/dish-placeholder.svg" } : {}),
      ...(input.allergens !== undefined ? { allergens: JSON.stringify(input.allergens) } : {}),
      ...(input.optionGroups !== undefined ? { optionGroups: JSON.stringify(input.optionGroups) } : {}),
      ...(input.preparationEstimate !== undefined ? { preparationEstimate: input.preparationEstimate } : {}),
      ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
      dailyLimit, remainingToday, inventoryDate: today(),
    }).where(and(eq(dishesTable.id, id), eq(dishesTable.vendorId, vendor.id))).returning();
    if (!dish) return reply.code(404).send(error("not_found", "Dish not found."));
    return { item: vendorDishRecord(dish) };
  });
}
