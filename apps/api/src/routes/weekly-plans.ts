import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  weeklyPlanDecisionInputSchema,
  weeklyPlanInputSchema,
  weeklyPlanPatchSchema,
  weeklyPlanRequestInputSchema,
  type WeeklyPlanInput,
} from "@mealhrs/contracts";
import { asAreaId, asDishId, asVendorId, ngn, type WeeklyMealPlan, type WeeklyPlanRequest } from "@mealhrs/domain";
import {
  dishesTable,
  getDb,
  usersTable,
  vendorDeliveryZonesTable,
  vendorsTable,
  weeklyPlanRequestsTable,
  weeklyPlansTable,
} from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { isAllowedImageUrl } from "../services/catalog";
import { ApiFailure, one, sendFailure } from "../services/errors";
import type { Tx } from "../services/payments";
import { publicAuthorName } from "../services/reviews";
import { parseJsonArray } from "./catalog-mappers";

type PlanRow = typeof weeklyPlansTable.$inferSelect;
type RequestRow = typeof weeklyPlanRequestsTable.$inferSelect;

const idParams = z.object({ id: z.string().trim().min(1).max(128) });
const vendorParams = z.object({ vendorId: z.string().trim().min(1).max(128) });
const HOUR_MS = 3_600_000;

/** The signed-in vendor's kitchen, only while it is approved; sends 403 otherwise. Shared with posts. */
export async function approvedVendorId(req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  const vendorId = req.user?.vendorId;
  if (vendorId) {
    const [vendor]: { status: string }[] = await getDb()
      .select({ status: vendorsTable.status })
      .from(vendorsTable)
      .where(eq(vendorsTable.id, vendorId))
      .limit(1);
    if (vendor?.status === "approved") return vendorId;
  }
  sendError(reply, "forbidden", "An approved kitchen is required.");
  return null;
}

// kobo → display naira at the response edge.
export function toPlan(row: PlanRow): WeeklyMealPlan {
  return {
    id: row.id,
    vendorId: asVendorId(row.vendorId),
    name: row.name,
    description: row.description,
    imageUrl: row.imageUrl,
    weeklyPrice: ngn(row.weeklyPriceKobo / 100),
    status: row.status,
    capacity: row.capacity,
    enrollmentCutoffHours: row.enrollmentCutoffHours,
    days: row.days.map((day) => ({ ...day, items: day.items.map((item) => ({ dishId: asDishId(item.dishId), portions: item.portions })) })),
    fulfillmentModes: row.fulfillmentModes,
  };
}

function toRequest(row: RequestRow, view: "customer" | "vendor", customerName?: string): WeeklyPlanRequest {
  return {
    id: row.id,
    planId: row.planId,
    vendorId: asVendorId(row.vendorId),
    customerId: row.customerId,
    ...(view === "vendor" && customerName ? { customerName: publicAuthorName(customerName) } : {}),
    startWeek: row.startWeek,
    status: row.status,
    fulfillmentMode: row.fulfillmentMode,
    ...(row.areaId ? { areaId: asAreaId(row.areaId) } : {}),
    // The street address stays with the customer; no fulfilment exists to share it for.
    ...(view === "customer" && row.deliveryAddress ? { deliveryAddress: row.deliveryAddress } : {}),
    weeklyPrice: ngn(row.weeklyPriceKobo / 100),
    createdAt: row.createdAt.toISOString(),
    ...(row.decidedAt ? { decidedAt: row.decidedAt.toISOString() } : {}),
    planSnapshot: row.planSnapshot,
  };
}

/** Business rules zod cannot check: image host, publishable days, and dishes the kitchen owns. */
async function validatePlan(vendorId: string, input: WeeklyPlanInput): Promise<void> {
  if (!isAllowedImageUrl(input.imageUrl)) throw new ApiFailure("validation_failed", "Use an https image on an allowed host or a MealHrs asset.");
  if (input.status === "published" && input.days.length === 0) throw new ApiFailure("validation_failed", "Add at least one menu day before publishing.");
  const dishIds = [...new Set(input.days.flatMap((day) => day.items.map((item) => item.dishId)))];
  if (!dishIds.length) return;
  const owned: { id: string }[] = await getDb()
    .select({ id: dishesTable.id })
    .from(dishesTable)
    .where(and(eq(dishesTable.vendorId, vendorId), inArray(dishesTable.id, dishIds), isNull(dishesTable.archivedAt)));
  if (owned.length !== dishIds.length) throw new ApiFailure("validation_failed", "Choose active dishes from your own kitchen.");
}

const planValues = (input: WeeklyPlanInput) => ({
  name: input.name,
  description: input.description,
  imageUrl: input.imageUrl,
  weeklyPriceKobo: input.weeklyPriceKobo,
  capacity: input.capacity,
  enrollmentCutoffHours: input.enrollmentCutoffHours,
  days: input.days,
  fulfillmentModes: input.fulfillmentModes,
  status: input.status,
});

/** Monday 00:00 Africa/Lagos (UTC+1, no DST) as epoch ms, or null when the date is not a real Monday. */
export function lagosMondayStart(value: string): number | null {
  const start = Date.parse(`${value}T00:00:00+01:00`);
  if (!Number.isFinite(start)) return null;
  const noon = new Date(start + 12 * HOUR_MS);
  return noon.toISOString().slice(0, 10) === value && noon.getUTCDay() === 1 ? start : null;
}

async function publicPlan(id: string): Promise<PlanRow | null> {
  const [row]: { plan: PlanRow }[] = await getDb()
    .select({ plan: weeklyPlansTable })
    .from(weeklyPlansTable)
    .innerJoin(vendorsTable, eq(weeklyPlansTable.vendorId, vendorsTable.id))
    .where(and(eq(weeklyPlansTable.id, id), eq(weeklyPlansTable.status, "published"), eq(vendorsTable.status, "approved")))
    .limit(1);
  return row?.plan ?? null;
}

const sameDetails = (row: RequestRow, values: Pick<RequestRow, "fulfillmentMode" | "areaId" | "deliveryAddress">) =>
  row.fulfillmentMode === values.fulfillmentMode && row.areaId === values.areaId && row.deliveryAddress === values.deliveryAddress;

export async function weeklyPlanRoutes(app: FastifyInstance) {
  const vendorOnly = { preHandler: requireUser("vendor") };
  const customerOnly = { preHandler: requireUser("customer") };

  /* --------------------------------- Public --------------------------------- */

  app.get("/v1/catalog/vendors/:vendorId/weekly-plans", async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    const rows: { plan: PlanRow }[] = await getDb()
      .select({ plan: weeklyPlansTable })
      .from(weeklyPlansTable)
      .innerJoin(vendorsTable, eq(weeklyPlansTable.vendorId, vendorsTable.id))
      .where(and(eq(weeklyPlansTable.vendorId, params.vendorId), eq(weeklyPlansTable.status, "published"), eq(vendorsTable.status, "approved")))
      .orderBy(weeklyPlansTable.createdAt);
    return rows.map((r) => toPlan(r.plan));
  });

  app.get("/v1/catalog/weekly-plans/:id", async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    if (!params) return reply;
    const row = await publicPlan(params.id);
    return row ? toPlan(row) : sendError(reply, "not_found", "Plan not found.");
  });

  /* --------------------------------- Vendor --------------------------------- */

  app.get("/v1/vendor/weekly-plans", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    if (!vendorId) return reply;
    const rows: PlanRow[] = await getDb().select().from(weeklyPlansTable).where(eq(weeklyPlansTable.vendorId, vendorId)).orderBy(weeklyPlansTable.createdAt);
    return { items: rows.map(toPlan) };
  });

  app.post("/v1/vendor/weekly-plans", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const input = vendorId && parseOrReply(weeklyPlanInputSchema, req.body, reply);
    if (!vendorId || !input) return reply;
    try {
      await validatePlan(vendorId, input);
      const row: PlanRow = one(await getDb().insert(weeklyPlansTable).values({ id: `wplan-${randomUUID()}`, vendorId, ...planValues(input) }).returning());
      return reply.code(201).send({ item: toPlan(row) });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.patch("/v1/vendor/weekly-plans/:id", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const params = vendorId && parseOrReply(idParams, req.params, reply);
    const patch = params && parseOrReply(weeklyPlanPatchSchema, req.body, reply);
    if (!vendorId || !params || !patch) return reply;
    const db = getDb();
    const own = and(eq(weeklyPlansTable.id, params.id), eq(weeklyPlansTable.vendorId, vendorId));
    const [row]: PlanRow[] = await db.select().from(weeklyPlansTable).where(own).limit(1);
    // Another kitchen's plan reads as missing.
    if (!row) return sendError(reply, "not_found", "Plan not found.");
    const merged: WeeklyPlanInput = {
      name: patch.name ?? row.name,
      description: patch.description ?? row.description,
      imageUrl: patch.imageUrl ?? row.imageUrl,
      weeklyPriceKobo: patch.weeklyPriceKobo ?? row.weeklyPriceKobo,
      capacity: patch.capacity ?? row.capacity,
      enrollmentCutoffHours: patch.enrollmentCutoffHours ?? row.enrollmentCutoffHours,
      days: patch.days ?? row.days,
      fulfillmentModes: patch.fulfillmentModes ?? row.fulfillmentModes,
      status: patch.status ?? row.status,
    };
    try {
      await validatePlan(vendorId, merged);
      const saved: PlanRow = one(await db.update(weeklyPlansTable).set({ ...planValues(merged), updatedAt: new Date() }).where(own).returning());
      return { item: toPlan(saved) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.get("/v1/vendor/weekly-plan-requests", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    if (!vendorId) return reply;
    const rows: { request: RequestRow; name: string }[] = await getDb()
      .select({ request: weeklyPlanRequestsTable, name: usersTable.name })
      .from(weeklyPlanRequestsTable)
      .innerJoin(usersTable, eq(weeklyPlanRequestsTable.customerId, usersTable.id))
      .where(eq(weeklyPlanRequestsTable.vendorId, vendorId))
      .orderBy(desc(weeklyPlanRequestsTable.createdAt))
      .limit(200); // shortcut: newest 200 only; add a cursor when kitchens get more
    return { items: rows.map((r) => toRequest(r.request, "vendor", r.name)) };
  });

  app.post("/v1/vendor/weekly-plan-requests/:id/decision", vendorOnly, async (req, reply) => {
    const vendorId = await approvedVendorId(req, reply);
    const params = vendorId && parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(weeklyPlanDecisionInputSchema, req.body, reply);
    if (!vendorId || !params || !input) return reply;
    const next = input.decision === "accept" ? "accepted" : "declined";
    try {
      const decided: RequestRow = await getDb().transaction(async (tx: Tx) => {
        const [row]: RequestRow[] = await tx
          .select()
          .from(weeklyPlanRequestsTable)
          .where(and(eq(weeklyPlanRequestsTable.id, params.id), eq(weeklyPlanRequestsTable.vendorId, vendorId)))
          .for("update")
          .limit(1);
        if (!row) throw new ApiFailure("not_found", "Request not found.");
        if (row.status === next) return row;
        if (row.status !== "requested") throw new ApiFailure("conflict", `This request is already ${row.status}.`);
        if (next === "accepted") {
          // Lock the plan so two accepts cannot both take the last place.
          const [plan]: PlanRow[] = await tx.select().from(weeklyPlansTable).where(eq(weeklyPlansTable.id, row.planId)).for("update").limit(1);
          const [accepted]: { count: number }[] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(weeklyPlanRequestsTable)
            .where(and(eq(weeklyPlanRequestsTable.planId, row.planId), eq(weeklyPlanRequestsTable.startWeek, row.startWeek), eq(weeklyPlanRequestsTable.status, "accepted")));
          if (!plan || Number(accepted?.count ?? 0) >= plan.capacity) throw new ApiFailure("conflict", "This plan is full for that week.");
        }
        return one(
          await tx.update(weeklyPlanRequestsTable).set({ status: next, decidedAt: new Date(), updatedAt: new Date() }).where(eq(weeklyPlanRequestsTable.id, row.id)).returning(),
        );
      });
      const [user]: { name: string }[] = await getDb().select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, decided.customerId)).limit(1);
      return { item: toRequest(decided, "vendor", user?.name) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  /* -------------------------------- Customer -------------------------------- */

  app.get("/v1/account/weekly-plan-requests", customerOnly, async (req) => {
    const rows: RequestRow[] = await getDb()
      .select()
      .from(weeklyPlanRequestsTable)
      .where(eq(weeklyPlanRequestsTable.customerId, req.user!.id))
      .orderBy(desc(weeklyPlanRequestsTable.createdAt));
    return { items: rows.map((row) => toRequest(row, "customer")) };
  });

  app.post("/v1/weekly-plans/:id/requests", customerOnly, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(weeklyPlanRequestInputSchema, req.body, reply);
    if (!params || !input) return reply;
    const userId = req.user!.id;
    const db = getDb();
    const details = {
      fulfillmentMode: input.fulfillmentMode,
      areaId: input.fulfillmentMode === "delivery" ? (input.areaId ?? null) : null,
      deliveryAddress: input.fulfillmentMode === "delivery" ? (input.deliveryAddress ?? null) : null,
    };
    const mine = and(eq(weeklyPlanRequestsTable.customerId, userId), eq(weeklyPlanRequestsTable.planId, params.id), eq(weeklyPlanRequestsTable.startWeek, input.startWeek));
    const [existing]: RequestRow[] = await db.select().from(weeklyPlanRequestsTable).where(mine).limit(1);
    // Retries of a live request are idempotent; different details are a conflict, not a silent overwrite.
    if (existing && existing.status !== "cancelled") {
      if (existing.status === "declined") return sendError(reply, "conflict", "The kitchen declined this request for that week.");
      return sameDetails(existing, details)
        ? { item: toRequest(existing, "customer") }
        : sendError(reply, "conflict", "You already requested this week with different fulfilment details.");
    }

    const plan = await publicPlan(params.id);
    if (!plan) return sendError(reply, "not_found", "Plan not found.");
    const monday = lagosMondayStart(input.startWeek);
    if (monday === null || monday - plan.enrollmentCutoffHours * HOUR_MS <= Date.now()) {
      return sendError(reply, "conflict", "Choose a future Monday before this plan's join cutoff.");
    }
    if (!plan.fulfillmentModes.includes(input.fulfillmentMode)) return sendError(reply, "validation_failed", "This plan does not offer that fulfilment mode.");
    if (input.fulfillmentMode === "pickup" && (input.areaId || input.deliveryAddress)) {
      return sendError(reply, "validation_failed", "Pickup requests must not include a delivery area or address.");
    }
    const [vendor]: (typeof vendorsTable.$inferSelect)[] = await db.select().from(vendorsTable).where(eq(vendorsTable.id, plan.vendorId)).limit(1);
    if (input.fulfillmentMode === "delivery") {
      if (!details.areaId || !details.deliveryAddress) return sendError(reply, "validation_failed", "Choose a delivery area and address.");
      const [zone]: (typeof vendorDeliveryZonesTable.$inferSelect)[] = await db
        .select()
        .from(vendorDeliveryZonesTable)
        .where(and(eq(vendorDeliveryZonesTable.vendorId, plan.vendorId), eq(vendorDeliveryZonesTable.areaId, details.areaId)))
        .limit(1);
      if (!zone?.enabled || !zone.scheduledEnabled) return sendError(reply, "conflict", "This kitchen does not deliver weekly plans to that area.");
    } else if (!parseJsonArray<string>(vendor?.fulfillmentModes).includes("pickup")) {
      return sendError(reply, "conflict", "Pickup is not available from this kitchen.");
    }

    // The request keeps a snapshot so later plan edits cannot change what the customer chose.
    const values = {
      ...details,
      status: "requested" as const,
      weeklyPriceKobo: plan.weeklyPriceKobo,
      planSnapshot: toPlan(plan),
      decidedAt: null,
      updatedAt: new Date(),
    };
    if (existing) {
      const restored: RequestRow = one(await db.update(weeklyPlanRequestsTable).set(values).where(eq(weeklyPlanRequestsTable.id, existing.id)).returning());
      return { item: toRequest(restored, "customer") };
    }
    await db
      .insert(weeklyPlanRequestsTable)
      .values({ id: `wreq-${randomUUID()}`, planId: plan.id, vendorId: plan.vendorId, customerId: userId, startWeek: input.startWeek, ...values })
      .onConflictDoNothing();
    const created: RequestRow = one(await db.select().from(weeklyPlanRequestsTable).where(mine).limit(1));
    return reply.code(201).send({ item: toRequest(created, "customer") });
  });

  app.delete("/v1/account/weekly-plan-requests/:id", customerOnly, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    if (!params) return reply;
    const db = getDb();
    const own = and(eq(weeklyPlanRequestsTable.id, params.id), eq(weeklyPlanRequestsTable.customerId, req.user!.id));
    const [row]: RequestRow[] = await db.select().from(weeklyPlanRequestsTable).where(own).limit(1);
    // Another customer's request reads as missing.
    if (!row) return sendError(reply, "not_found", "Request not found.");
    if (row.status === "cancelled") return { item: toRequest(row, "customer") };
    if (row.status === "declined") return sendError(reply, "conflict", "The kitchen already declined this request.");
    const saved: RequestRow = one(await db.update(weeklyPlanRequestsTable).set({ status: "cancelled", updatedAt: new Date() }).where(own).returning());
    return { item: toRequest(saved, "customer") };
  });
}
