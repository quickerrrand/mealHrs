import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import type { WeeklyMealPlan, WeeklyPlanRequest } from "@mealhrs/domain";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { getDb, ordersTable, usersTable, vendorsTable } from "../db/index";
import { authHeaderFor } from "../test-helpers";
import { lagosMondayStart } from "./weekly-plans";

const AMAKA = "vendor-owner-amaka";
const MAMA_K = "vendor-owner-mama-k";
const PENDING = "vendor-owner-bisi";
let app: FastifyInstance;

beforeAll(async () => {
  await seedDatabase();
  await getDb().insert(usersTable).values([
    { id: MAMA_K, name: "Kemi Bello", phone: "+2348000000071", role: "vendor", status: "active", vendorId: "vendor-mama-k" },
    { id: PENDING, name: "Bisi Lawal", phone: "+2348000000072", role: "vendor", status: "active", vendorId: "vendor-bisi-bowls" },
  ]);
  app = buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, user?: string, payload?: object) =>
  app.inject({ method, url, ...(payload === undefined ? {} : { payload }), headers: user ? await authHeaderFor(user) : {} });

/** A Monday at least a week out, so a 24-hour cutoff has not passed. */
function futureMonday(weeksAhead = 1) {
  const today = new Date();
  const daysUntil = (8 - today.getUTCDay()) % 7 || 7;
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + daysUntil + 7 * weeksAhead)).toISOString().slice(0, 10);
}

const plan = {
  name: "Weekly Jollof",
  description: "Two fresh lunches",
  imageUrl: "/assets/hero-jollof.png",
  weeklyPriceKobo: 800_000,
  capacity: 1,
  enrollmentCutoffHours: 24,
  days: [{ dayOfWeek: 1, items: [{ dishId: "dish-jollof-chicken", portions: 1 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }],
  fulfillmentModes: ["delivery", "pickup"],
  status: "published",
};
const delivery = { fulfillmentMode: "delivery", areaId: "area-ikotun", deliveryAddress: "12 Community Road, Ikotun, Lagos" };

describe("lagosMondayStart", () => {
  it("accepts only real Mondays", () => {
    expect(lagosMondayStart("2027-01-04")).toBe(Date.parse("2027-01-03T23:00:00Z"));
    expect(lagosMondayStart("2027-01-05")).toBeNull();
    expect(lagosMondayStart("2027-02-30")).toBeNull();
  });
});

describe("weekly meal plans", () => {
  let planId = "";

  it("approved vendors create and edit only their own plans", async () => {
    expect((await call("POST", "/v1/vendor/weekly-plans", undefined, plan)).statusCode).toBe(401);
    expect((await call("POST", "/v1/vendor/weekly-plans", "customer-teni", plan)).statusCode).toBe(403);
    expect((await call("POST", "/v1/vendor/weekly-plans", PENDING, plan)).statusCode).toBe(403); // kitchen not approved

    const created = await call("POST", "/v1/vendor/weekly-plans", AMAKA, plan);
    expect(created.statusCode, created.body).toBe(201);
    const item = created.json<{ item: WeeklyMealPlan }>().item;
    planId = item.id;
    expect(item).toMatchObject({ vendorId: "vendor-amaka", weeklyPrice: { amount: 8000, currency: "NGN" }, status: "published" });

    expect((await call("PATCH", `/v1/vendor/weekly-plans/${planId}`, MAMA_K, { name: "Stolen plan" })).statusCode).toBe(404);
    expect((await call("PATCH", `/v1/vendor/weekly-plans/${planId}`, "customer-teni", { name: "Stolen plan" })).statusCode).toBe(403);
    expect((await call("GET", "/v1/vendor/weekly-plans", MAMA_K)).json<{ items: unknown[] }>().items).toEqual([]);

    const renamed = await call("PATCH", `/v1/vendor/weekly-plans/${planId}`, AMAKA, { name: "Weekly Jollof Lunches" });
    expect(renamed.json<{ item: WeeklyMealPlan }>().item).toMatchObject({ name: "Weekly Jollof Lunches", weeklyPrice: { amount: 8000 } });

    const listed = await call("GET", "/v1/catalog/vendors/vendor-amaka/weekly-plans");
    expect(listed.json<WeeklyMealPlan[]>().map((p) => p.id)).toEqual([planId]);
    expect((await call("GET", `/v1/catalog/weekly-plans/${planId}`)).statusCode).toBe(200);
  });

  it("rejects invalid schedules, foreign dishes and image hosts", async () => {
    const day = plan.days[0]!;
    const bad = [
      { ...plan, days: [{ ...day, dayOfWeek: 8 }] },
      { ...plan, days: [{ ...day, items: [{ dishId: "dish-egusi-pounded-yam", portions: 1 }] }] }, // Mama K's dish
      { ...plan, days: [{ ...day, fulfillmentStart: "14:00", fulfillmentEnd: "12:00" }] },
      { ...plan, days: [day, day] },
      { ...plan, days: [] },
      { ...plan, imageUrl: "https://evil.example.com/x.png" },
      { ...plan, weeklyPriceKobo: 0 },
      { ...plan, weeklyPriceNgn: 8000 },
    ];
    for (const body of bad) expect((await call("POST", "/v1/vendor/weekly-plans", AMAKA, body)).statusCode, JSON.stringify(body)).toBe(400);
  });

  it("customers request a plan without paying or creating an order, idempotently", async () => {
    const ordersBefore = (await getDb().select().from(ordersTable)).length;
    const body = { startWeek: futureMonday(), ...delivery };
    expect((await call("POST", `/v1/weekly-plans/${planId}/requests`, undefined, body)).statusCode).toBe(401);
    expect((await call("POST", `/v1/weekly-plans/${planId}/requests`, AMAKA, body)).statusCode).toBe(403);

    const requested = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-teni", body);
    expect(requested.statusCode, requested.body).toBe(201);
    const request = requested.json<{ item: WeeklyPlanRequest }>().item;
    expect(request).toMatchObject({ status: "requested", weeklyPrice: { amount: 8000 }, deliveryAddress: delivery.deliveryAddress, planSnapshot: { id: planId } });

    const retry = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-teni", body);
    expect(retry.json<{ item: WeeklyPlanRequest }>().item.id).toBe(request.id);
    const changed = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-teni", { ...body, deliveryAddress: "25 Different Street, Ikotun" });
    expect(changed.statusCode).toBe(409);

    expect((await getDb().select().from(ordersTable)).length).toBe(ordersBefore);

    const vendorView = await call("GET", "/v1/vendor/weekly-plan-requests", AMAKA);
    const [seen] = vendorView.json<{ items: WeeklyPlanRequest[] }>().items;
    expect(seen).toMatchObject({ id: request.id, customerName: "Teni A." });
    expect(seen?.deliveryAddress).toBeUndefined();
    expect(vendorView.body).not.toContain("Community Road");
    expect((await call("GET", "/v1/vendor/weekly-plan-requests", MAMA_K)).json<{ items: unknown[] }>().items).toEqual([]);
    expect((await call("GET", "/v1/account/weekly-plan-requests", "customer-chidera")).json<{ items: unknown[] }>().items).toEqual([]);
  });

  it("only the owner cancels; only the plan's kitchen decides; capacity bounds accepts", async () => {
    const startWeek = futureMonday();
    const [mine] = (await call("GET", "/v1/account/weekly-plan-requests", "customer-teni")).json<{ items: WeeklyPlanRequest[] }>().items;
    const teniRequest = mine!.id;

    expect((await call("DELETE", `/v1/account/weekly-plan-requests/${teniRequest}`, "customer-chidera")).statusCode).toBe(404);
    expect((await call("POST", `/v1/vendor/weekly-plan-requests/${teniRequest}/decision`, MAMA_K, { decision: "accept" })).statusCode).toBe(404);
    expect((await call("POST", `/v1/vendor/weekly-plan-requests/${teniRequest}/decision`, "customer-teni", { decision: "accept" })).statusCode).toBe(403);

    const accepted = await call("POST", `/v1/vendor/weekly-plan-requests/${teniRequest}/decision`, AMAKA, { decision: "accept" });
    expect(accepted.json<{ item: WeeklyPlanRequest }>().item).toMatchObject({ status: "accepted", customerName: "Teni A." });

    // capacity 1: a second customer's request for the same week cannot also be accepted.
    const chidera = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek, fulfillmentMode: "pickup" });
    expect(chidera.statusCode, chidera.body).toBe(201);
    const chideraId = chidera.json<{ item: WeeklyPlanRequest }>().item.id;
    const full = await call("POST", `/v1/vendor/weekly-plan-requests/${chideraId}/decision`, AMAKA, { decision: "accept" });
    expect(full.statusCode).toBe(409);
    expect((await call("POST", `/v1/vendor/weekly-plan-requests/${chideraId}/decision`, AMAKA, { decision: "decline" })).statusCode).toBe(200);
    expect((await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek, fulfillmentMode: "pickup" })).statusCode).toBe(409);
    expect((await call("DELETE", `/v1/account/weekly-plan-requests/${chideraId}`, "customer-chidera")).statusCode).toBe(409);

    const cancelled = await call("DELETE", `/v1/account/weekly-plan-requests/${teniRequest}`, "customer-teni");
    expect(cancelled.json<{ item: WeeklyPlanRequest }>().item.status).toBe("cancelled");
    const again = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-teni", { startWeek, ...delivery });
    expect(again.json<{ item: WeeklyPlanRequest }>().item).toMatchObject({ id: teniRequest, status: "requested" });
  });

  it("enforces cutoff, delivery area, pickup and published plans", async () => {
    const past = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: "2020-01-06", fulfillmentMode: "pickup" });
    expect(past.statusCode).toBe(409);
    const notMonday = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: "2030-01-08", fulfillmentMode: "pickup" });
    expect(notMonday.statusCode).toBe(409);
    const outside = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: futureMonday(2), ...delivery, areaId: "area-nowhere" });
    expect(outside.statusCode).toBe(409);
    const pickupWithAddress = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: futureMonday(2), ...delivery, fulfillmentMode: "pickup" });
    expect(pickupWithAddress.statusCode).toBe(400);

    await getDb().update(vendorsTable).set({ fulfillmentModes: '["delivery"]' }).where(eq(vendorsTable.id, "vendor-amaka"));
    try {
      const noPickup = await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: futureMonday(3), fulfillmentMode: "pickup" });
      expect(noPickup.statusCode).toBe(409);
    } finally {
      await getDb().update(vendorsTable).set({ fulfillmentModes: '["delivery", "pickup"]' }).where(eq(vendorsTable.id, "vendor-amaka"));
    }

    await call("PATCH", `/v1/vendor/weekly-plans/${planId}`, AMAKA, { status: "paused" });
    expect((await call("GET", `/v1/catalog/weekly-plans/${planId}`)).statusCode).toBe(404);
    expect((await call("POST", `/v1/weekly-plans/${planId}/requests`, "customer-chidera", { startWeek: futureMonday(2), fulfillmentMode: "pickup" })).statusCode).toBe(404);
    expect((await call("GET", "/v1/catalog/vendors/vendor-amaka/weekly-plans")).json()).toEqual([]);
  });
});
