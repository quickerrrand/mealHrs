import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import { weeklyPlanInputSchema, weeklyPlanUpdateSchema, weeklyPlanRequestInputSchema, type WeeklyPlanInput } from "@mealhrs/contracts";
import { asAreaId, asDishId, asVendorId, ngn, type WeeklyMealPlan, type WeeklyPlanRequest } from "@mealhrs/domain";
import { currentUser } from "./auth";
import { getDb, dishesTable, usersTable, vendorsTable, vendorDeliveryZonesTable, weeklyPlansTable, weeklyPlanRequestsTable } from "./db";
import { imageUrlsAllowed } from "./vendor-catalog";
import { savedPickup } from "./vendor-delivery";

type PlanRow = typeof weeklyPlansTable.$inferSelect;
type RequestRow = typeof weeklyPlanRequestsTable.$inferSelect;
const error = (code: string, message: string) => ({ error: { code, message } });
const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);
const invalid = (reply: FastifyReply, message: string) => reply.code(400).send(error("invalid_input", message));

function publicPlan(row: PlanRow): WeeklyMealPlan {
  const days = JSON.parse(row.daysJson) as WeeklyPlanInput["days"];
  return { id: row.id, vendorId: asVendorId(row.vendorId), name: row.name, description: row.description, imageUrl: row.imageUrl,
    weeklyPrice: ngn(row.weeklyPriceNgn), status: row.status as WeeklyMealPlan["status"], capacity: row.capacity,
    enrollmentCutoffHours: row.enrollmentCutoffHours, days: days.map((day) => ({ ...day, items: day.items.map((item) => ({ dishId: asDishId(item.dishId), portions: item.portions })) })),
    fulfillmentModes: JSON.parse(row.fulfillmentModesJson) as WeeklyMealPlan["fulfillmentModes"] };
}
function requestRecord(row: RequestRow, customerName?: string): WeeklyPlanRequest {
  return { id: row.id, planId: row.planId, vendorId: asVendorId(row.vendorId), customerId: row.customerId,
    ...(customerName ? { customerName } : {}), startWeek: row.startWeek, status: row.status as WeeklyPlanRequest["status"],
    fulfillmentMode: row.fulfillmentMode as WeeklyPlanRequest["fulfillmentMode"],
    ...(row.areaId ? { areaId: asAreaId(row.areaId) } : {}), ...(row.deliveryAddress ? { deliveryAddress: row.deliveryAddress } : {}),
    weeklyPrice: ngn(row.weeklyPriceNgn), createdAt: row.createdAt.toISOString(), planSnapshot: JSON.parse(row.planSnapshotJson) as WeeklyMealPlan };
}
async function validatePlan(input: WeeklyPlanInput, vendorId: string): Promise<string | null> {
  if (!imageUrlsAllowed([input.imageUrl])) return "Use an approved image host or MealHrs asset.";
  if (new Set(input.fulfillmentModes).size !== input.fulfillmentModes.length) return "Choose each fulfillment mode once.";
  if (input.status === "published" && !input.days.length) return "Add at least one menu day before publishing.";
  if (new Set(input.days.map((day) => day.dayOfWeek)).size !== input.days.length) return "Choose each weekday once.";
  if (input.days.some((day) => day.fulfillmentStart >= day.fulfillmentEnd || new Set(day.items.map((item) => item.dishId)).size !== day.items.length)) return "Check daily windows and duplicate dishes.";
  const dishIds = new Set(input.days.flatMap((day) => day.items.map((item) => item.dishId)));
  const dishes = await getDb().select().from(dishesTable).where(eq(dishesTable.vendorId, vendorId));
  if ([...dishIds].some((id) => !dishes.some((dish: typeof dishesTable.$inferSelect) => dish.id === id && !dish.archived && dish.isAvailable))) return "Choose active dishes from your kitchen.";
  return null;
}
async function actor(req: FastifyRequest, reply: FastifyReply, role: "vendor" | "customer") {
  const user = await currentUser(req);
  if (!user) { reply.code(401).send(error("unauthorized", "Sign in required.")); return null; }
  if (user.role !== role) { reply.code(403).send(error("forbidden", "Access denied.")); return null; }
  if (role === "vendor") {
    const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, user.id)))[0];
    if (!vendor || vendor.status !== "approved") { reply.code(403).send(error("forbidden", "An approved kitchen is required.")); return null; }
  }
  return user;
}
function weekStart(value: string) {
  const monday = new Date(`${value}T00:00:00+01:00`);
  const noon = new Date(`${value}T12:00:00+01:00`);
  return Number.isFinite(monday.getTime()) && noon.toISOString().slice(0, 10) === value && monday.getUTCDay() === 0 ? monday.getTime() : null;
}

export function registerWeeklyPlans(app: FastifyInstance) {
  app.get("/v1/vendors/:vendorId/weekly-plans", async (req, reply) => {
    const { vendorId } = req.params as { vendorId: string };
    if (!validId(vendorId)) return invalid(reply, "Invalid kitchen ID.");
    const vendor = (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, vendorId)))[0];
    if (!vendor || vendor.status !== "approved") return reply.code(404).send(error("not_found", "Kitchen not found."));
    const rows = await getDb().select().from(weeklyPlansTable).where(and(eq(weeklyPlansTable.vendorId, vendorId), eq(weeklyPlansTable.status, "published")));
    return rows.map(publicPlan);
  });
  app.get("/v1/weekly-plans/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!validId(id)) return invalid(reply, "Invalid plan ID.");
    const row = (await getDb().select().from(weeklyPlansTable).where(eq(weeklyPlansTable.id, id)))[0];
    const vendor = row ? (await getDb().select().from(vendorsTable).where(eq(vendorsTable.id, row.vendorId)))[0] : null;
    return row?.status === "published" && vendor?.status === "approved" ? publicPlan(row) : reply.code(404).send(error("not_found", "Plan not found."));
  });
  app.get("/v1/vendor/weekly-plans", async (req, reply) => {
    const user = await actor(req, reply, "vendor"); if (!user) return reply;
    return { items: (await getDb().select().from(weeklyPlansTable).where(eq(weeklyPlansTable.vendorId, user.id))).map(publicPlan) };
  });
  app.post("/v1/vendor/weekly-plans", async (req, reply) => {
    const user = await actor(req, reply, "vendor"); if (!user) return reply;
    const parsed = weeklyPlanInputSchema.safeParse(req.body);
    if (!parsed.success) return invalid(reply, "Check weekly plan details.");
    const input = parsed.data;
    const issue = await validatePlan(input, user.id); if (issue) return invalid(reply, issue);
    const [row] = await getDb().insert(weeklyPlansTable).values({ id: `wplan-${crypto.randomUUID()}`, vendorId: user.id, name: input.name, description: input.description,
      imageUrl: input.imageUrl, weeklyPriceNgn: input.weeklyPriceNgn, capacity: input.capacity, enrollmentCutoffHours: input.enrollmentCutoffHours,
      daysJson: JSON.stringify(input.days), fulfillmentModesJson: JSON.stringify(input.fulfillmentModes), status: input.status }).returning();
    return reply.code(201).send({ item: publicPlan(row) });
  });
  app.patch("/v1/vendor/weekly-plans/:id", async (req, reply) => {
    const user = await actor(req, reply, "vendor"); if (!user) return reply;
    const { id } = req.params as { id: string }; if (!validId(id)) return invalid(reply, "Invalid plan ID.");
    const parsed = weeklyPlanUpdateSchema.safeParse(req.body); if (!parsed.success || !Object.keys(parsed.data).length) return invalid(reply, "Check weekly plan details.");
    const db = getDb(); const row = (await db.select().from(weeklyPlansTable).where(and(eq(weeklyPlansTable.id, id), eq(weeklyPlansTable.vendorId, user.id))))[0];
    if (!row) return reply.code(404).send(error("not_found", "Plan not found."));
    const full: WeeklyPlanInput = { name: parsed.data.name ?? row.name, description: parsed.data.description ?? row.description,
      imageUrl: parsed.data.imageUrl ?? row.imageUrl, weeklyPriceNgn: parsed.data.weeklyPriceNgn ?? row.weeklyPriceNgn,
      capacity: parsed.data.capacity ?? row.capacity, enrollmentCutoffHours: parsed.data.enrollmentCutoffHours ?? row.enrollmentCutoffHours,
      days: parsed.data.days ?? JSON.parse(row.daysJson) as WeeklyPlanInput["days"], fulfillmentModes: parsed.data.fulfillmentModes ?? JSON.parse(row.fulfillmentModesJson) as WeeklyPlanInput["fulfillmentModes"],
      status: parsed.data.status ?? row.status as WeeklyPlanInput["status"] };
    const issue = await validatePlan(full, user.id); if (issue) return invalid(reply, issue);
    const [saved] = await db.update(weeklyPlansTable).set({ name: full.name, description: full.description, imageUrl: full.imageUrl, weeklyPriceNgn: full.weeklyPriceNgn,
      capacity: full.capacity, enrollmentCutoffHours: full.enrollmentCutoffHours, daysJson: JSON.stringify(full.days), fulfillmentModesJson: JSON.stringify(full.fulfillmentModes), status: full.status })
      .where(and(eq(weeklyPlansTable.id, id), eq(weeklyPlansTable.vendorId, user.id))).returning();
    return { item: publicPlan(saved) };
  });
  app.get("/v1/vendor/weekly-plan-requests", async (req, reply) => {
    const user = await actor(req, reply, "vendor"); if (!user) return reply;
    const rows = await getDb().select().from(weeklyPlanRequestsTable).where(eq(weeklyPlanRequestsTable.vendorId, user.id));
    const customers = await getDb().select().from(usersTable);
    return { items: rows.map((row: RequestRow) => { const { deliveryAddress: _privateAddress, ...safe } = requestRecord(row, customers.find((customer: typeof usersTable.$inferSelect) => customer.id === row.customerId)?.name); void _privateAddress; return safe; }) };
  });
  app.get("/v1/account/weekly-plan-requests", async (req, reply) => {
    const user = await actor(req, reply, "customer"); if (!user) return reply;
    return { items: (await getDb().select().from(weeklyPlanRequestsTable).where(eq(weeklyPlanRequestsTable.customerId, user.id))).map((row: RequestRow) => requestRecord(row)) };
  });
  app.post("/v1/weekly-plans/:id/requests", async (req, reply) => {
    const user = await actor(req, reply, "customer"); if (!user) return reply;
    const { id } = req.params as { id: string }; if (!validId(id)) return invalid(reply, "Invalid plan ID.");
    const parsed = weeklyPlanRequestInputSchema.safeParse(req.body); if (!parsed.success) return invalid(reply, "Check request details.");
    const input = parsed.data; const monday = weekStart(input.startWeek);
    const db = getDb();
    const existing = (await db.select().from(weeklyPlanRequestsTable).where(and(eq(weeklyPlanRequestsTable.customerId, user.id), eq(weeklyPlanRequestsTable.planId, id), eq(weeklyPlanRequestsTable.startWeek, input.startWeek))))[0];
    if (existing?.status === "pending_payment") {
      const sameDetails = existing.fulfillmentMode === input.fulfillmentMode &&
        (existing.areaId ?? undefined) === (input.areaId ?? undefined) &&
        (existing.deliveryAddress ?? undefined) === (input.deliveryAddress ?? undefined);
      return sameDetails ? { item: requestRecord(existing) } : reply.code(409).send(error("request_conflict", "A request for this week already exists with different fulfillment details."));
    }
    const plan = (await db.select().from(weeklyPlansTable).where(eq(weeklyPlansTable.id, id)))[0];
    const vendor = plan ? (await db.select().from(vendorsTable).where(eq(vendorsTable.id, plan.vendorId)))[0] : null;
    if (!plan || plan.status !== "published" || vendor?.status !== "approved") return reply.code(404).send(error("not_found", "Plan not found."));
    if (monday === null || monday - plan.enrollmentCutoffHours * 3_600_000 <= Date.now()) return reply.code(409).send(error("cutoff_passed", "Choose a future Monday before its enrollment cutoff."));
    const modes = JSON.parse(plan.fulfillmentModesJson) as string[];
    if (!modes.includes(input.fulfillmentMode)) return invalid(reply, "Fulfillment mode is unavailable.");
    if (input.fulfillmentMode === "pickup" && (input.areaId || input.deliveryAddress)) return invalid(reply, "Pickup requests must not include a delivery address or area.");
    if (input.fulfillmentMode === "delivery") {
      if (!input.areaId || !input.deliveryAddress) return invalid(reply, "Choose a delivery area and address.");
      const zone = (await db.select().from(vendorDeliveryZonesTable).where(and(eq(vendorDeliveryZonesTable.vendorId, vendor.id), eq(vendorDeliveryZonesTable.areaId, input.areaId))))[0];
      if (!zone?.enabled || !zone.scheduledEnabled) return reply.code(422).send(error("outside_area", "This kitchen does not deliver weekly plans to that area."));
    } else {
      const pickup = savedPickup(vendor);
      if (pickup.mode !== "pickup" && pickup.mode !== "both") return reply.code(422).send(error("pickup_unavailable", "Pickup is unavailable for this kitchen."));
    }
    const values = { vendorId: vendor.id, customerId: user.id, planId: id, startWeek: input.startWeek, status: "pending_payment", fulfillmentMode: input.fulfillmentMode,
      areaId: input.fulfillmentMode === "delivery" ? input.areaId! : null, deliveryAddress: input.fulfillmentMode === "delivery" ? input.deliveryAddress! : null,
      weeklyPriceNgn: plan.weeklyPriceNgn, planSnapshotJson: JSON.stringify(publicPlan(plan)) };
    if (existing) {
      const [restored] = await db.update(weeklyPlanRequestsTable).set(values).where(eq(weeklyPlanRequestsTable.id, existing.id)).returning();
      return { item: requestRecord(restored) };
    }
    await db.insert(weeklyPlanRequestsTable).values({ id: `wreq-${crypto.randomUUID()}`, ...values }).onConflictDoNothing();
    const created = (await db.select().from(weeklyPlanRequestsTable).where(and(eq(weeklyPlanRequestsTable.customerId, user.id), eq(weeklyPlanRequestsTable.planId, id), eq(weeklyPlanRequestsTable.startWeek, input.startWeek))))[0];
    return reply.code(201).send({ item: requestRecord(created) });
  });
  app.delete("/v1/account/weekly-plan-requests/:id", async (req, reply) => {
    const user = await actor(req, reply, "customer"); if (!user) return reply;
    const { id } = req.params as { id: string }; if (!validId(id)) return invalid(reply, "Invalid request ID.");
    const db = getDb(); const row = (await db.select().from(weeklyPlanRequestsTable).where(and(eq(weeklyPlanRequestsTable.id, id), eq(weeklyPlanRequestsTable.customerId, user.id))))[0];
    if (!row) return reply.code(404).send(error("not_found", "Request not found."));
    if (row.status === "cancelled") return { item: requestRecord(row) };
    const [saved] = await db.update(weeklyPlanRequestsTable).set({ status: "cancelled" }).where(eq(weeklyPlanRequestsTable.id, row.id)).returning();
    return { item: requestRecord(saved) };
  });
}
