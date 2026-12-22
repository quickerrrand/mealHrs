import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, eq } from "drizzle-orm";
import { vendorMealDropInputSchema, vendorMealDropUpdateSchema } from "@mealhrs/contracts";
import { asDishId, asMealDropId, asVendorId } from "@mealhrs/domain";
import { currentUser } from "./auth";
import { getDb, dishesTable, mealDropsTable, vendorsTable } from "./db/index";
import { imageUrlsAllowed } from "./vendor-catalog";

type Drop = typeof mealDropsTable.$inferSelect;
const error = (code: string, message: string) => ({ error: { code, message } });
const invalid = (reply: FastifyReply, message = "Check the Meal Drop details and try again.") => reply.code(400).send(error("invalid_input", message));
type DropItem = { dishId: string; quantityLimit: number };
export function dropItems(drop: Drop): DropItem[] {
  const stored = JSON.parse(drop.itemsJson) as DropItem[];
  return stored.length ? stored : [{ dishId: drop.dishId, quantityLimit: 4 }];
}
export function publicMealDrop(drop: Drop) {
  const remainingCapacity = Math.max(0, drop.portionsMax - drop.portionsReserved);
  const cutoff = Date.parse(drop.cutoffTime);
  const status = drop.status === "cancelled" ? "cancelled" : drop.status === "paused" ? "paused" : remainingCapacity === 0 ? "sold_out" : drop.status === "locked" || drop.status === "completed" || !Number.isFinite(cutoff) || cutoff <= Date.now() ? "cutoff_passed" : drop.status === "scheduled" || drop.status === "upcoming" ? "upcoming" : "open";
  return {
    id: asMealDropId(drop.id), vendorId: asVendorId(drop.vendorId), slug: drop.id,
    name: drop.title, description: drop.description || drop.title, imageUrl: drop.imageUrl,
    timezone: "Africa/Lagos" as const, cutoffAt: drop.cutoffTime,
    fulfillmentDate: drop.batchDate,
    fulfillmentWindow: `${drop.fulfillmentStart}–${drop.fulfillmentEnd}`,
    status, capacity: drop.portionsMax, remainingCapacity,
    items: dropItems(drop).map((item) => ({ dishId: asDishId(item.dishId), offerId: `offer-drop-${drop.id}-${item.dishId}`, quantityLimit: item.quantityLimit })),
  };
}
export async function mealDropDishes(drop: Drop) {
  const ids = new Set(dropItems(drop).map((item) => item.dishId));
  const dishes = await getDb().select().from(dishesTable).where(eq(dishesTable.vendorId, drop.vendorId));
  return dishes.filter((dish: typeof dishesTable.$inferSelect) => ids.has(dish.id));
}
function validSchedule(input: { cutoffAt: string; fulfillmentDate: string; fulfillmentStart: string; fulfillmentEnd: string }) {
  const start = Date.parse(`${input.fulfillmentDate}T${input.fulfillmentStart}:00+01:00`);
  const end = Date.parse(`${input.fulfillmentDate}T${input.fulfillmentEnd}:00+01:00`);
  const cutoff = Date.parse(input.cutoffAt);
  return Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(cutoff) && new Date(start + 60 * 60 * 1000).toISOString().slice(0, 10) === input.fulfillmentDate && cutoff > Date.now() && cutoff < start && start < end;
}
export function registerVendorDrops(app: FastifyInstance) {
  async function vendorFor(userId: string, reply: FastifyReply) {
    const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, userId)))[0];
    if (!vendor || vendor.status !== "approved") { reply.code(403).send(error("forbidden", "Vendor access requires an approved kitchen.")); return null; }
    return vendor;
  }
  app.get("/v1/vendor/meal-drops", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const drops = await getDb().select().from(mealDropsTable).where(eq(mealDropsTable.vendorId, vendor.id));
    return { items: drops.map(publicMealDrop) };
  });
  app.post("/v1/vendor/meal-drops", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const parsed = vendorMealDropInputSchema.safeParse(req.body);
    if (!parsed.success) return invalid(reply);
    const input = parsed.data;
    if (input.status === "cancelled") return invalid(reply, "Create an active Meal Drop before cancelling it.");
    if (!validSchedule(input)) return invalid(reply, "Cutoff must be in the future and before the fulfillment window; the window must end on the fulfillment date.");
    if (!imageUrlsAllowed([input.imageUrl])) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    if (new Set(input.items.map((item: DropItem) => item.dishId)).size !== input.items.length) return invalid(reply, "Each dish may appear once.");
    const dishes = await getDb().select().from(dishesTable).where(eq(dishesTable.vendorId, vendor.id));
    if (input.items.some((item: DropItem) => !dishes.some((dish: typeof dishesTable.$inferSelect) => dish.id === item.dishId && !dish.archived))) return invalid(reply, "Choose active dishes from your kitchen.");
    const [drop] = await getDb().insert(mealDropsTable).values({
      id: `drop-${crypto.randomUUID()}`, vendorId: vendor.id, dishId: input.items[0]!.dishId,
      title: input.name, description: input.description, imageUrl: input.imageUrl,
      batchDate: input.fulfillmentDate, cutoffTime: input.cutoffAt,
      fulfillmentStart: input.fulfillmentStart, fulfillmentEnd: input.fulfillmentEnd,
      portionsMax: input.capacity, itemsJson: JSON.stringify(input.items), status: input.status ?? "open",
    }).returning();
    return reply.code(201).send({ item: publicMealDrop(drop) });
  });
  app.patch("/v1/vendor/meal-drops/:id", async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    const vendor = await vendorFor(user.id, reply);
    if (!vendor) return;
    const { id } = req.params as { id: string };
    if (!id || id.length > 128) return invalid(reply, "Provide a valid Meal Drop ID.");
    const parsed = vendorMealDropUpdateSchema.safeParse(req.body);
    if (!parsed.success || !Object.keys(parsed.data).length) return invalid(reply);
    const db = getDb();
    const existing = (await db.select().from(mealDropsTable).where(and(eq(mealDropsTable.id, id), eq(mealDropsTable.vendorId, vendor.id))))[0];
    if (!existing) return reply.code(404).send(error("not_found", "Meal Drop not found."));
    if (existing.status === "cancelled") return reply.code(409).send(error("invalid_transition", "Cancelled Meal Drops cannot be changed."));
    const input = parsed.data;
    if (existing.portionsReserved > 0 && (input.cutoffAt !== undefined || input.fulfillmentDate !== undefined || input.fulfillmentStart !== undefined || input.fulfillmentEnd !== undefined || input.items !== undefined)) return reply.code(409).send(error("drop_has_reservations", "Schedule and dishes cannot change after portions are reserved."));
    if (input.status === "upcoming" && existing.status === "open") return reply.code(409).send(error("invalid_transition", "Open Meal Drops cannot return to upcoming."));
    const full = { cutoffAt: input.cutoffAt ?? existing.cutoffTime, fulfillmentDate: input.fulfillmentDate ?? existing.batchDate, fulfillmentStart: input.fulfillmentStart ?? existing.fulfillmentStart, fulfillmentEnd: input.fulfillmentEnd ?? existing.fulfillmentEnd };
    if (input.status !== "cancelled" && !validSchedule(full)) return invalid(reply, "Cutoff must be in the future and before the fulfillment window; the window must end on the fulfillment date.");
    if (input.capacity !== undefined && input.capacity < existing.portionsReserved) return invalid(reply, "Capacity cannot be below reserved portions.");
    if (input.imageUrl !== undefined && !imageUrlsAllowed([input.imageUrl])) return invalid(reply, "Use an approved image host or a MealHrs asset.");
    const items = input.items ?? dropItems(existing);
    if (new Set(items.map((item: DropItem) => item.dishId)).size !== items.length) return invalid(reply, "Each dish may appear once.");
    const dishes = await db.select().from(dishesTable).where(eq(dishesTable.vendorId, vendor.id));
    if (items.some((item: DropItem) => !dishes.some((dish: typeof dishesTable.$inferSelect) => dish.id === item.dishId && !dish.archived))) return invalid(reply, "Choose active dishes from your kitchen.");
    const [drop] = await db.update(mealDropsTable).set({
      title: input.name ?? existing.title, description: input.description ?? existing.description,
      imageUrl: input.imageUrl ?? existing.imageUrl, batchDate: full.fulfillmentDate,
      cutoffTime: full.cutoffAt, fulfillmentStart: full.fulfillmentStart, fulfillmentEnd: full.fulfillmentEnd,
      portionsMax: input.capacity ?? existing.portionsMax, itemsJson: JSON.stringify(items),
      dishId: items[0]!.dishId, status: input.status ?? existing.status,
    }).where(and(eq(mealDropsTable.id, id), eq(mealDropsTable.vendorId, vendor.id))).returning();
    if (!drop) return reply.code(404).send(error("not_found", "Meal Drop not found."));
    return { item: publicMealDrop(drop) };
  });
}
