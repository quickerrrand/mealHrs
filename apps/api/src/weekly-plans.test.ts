import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { getDb, ordersTable, sessionsTable, usersTable, vendorsTable, weeklyPlanRequestsTable } from "./db";

async function cookie(id: string) {
  const token = crypto.randomBytes(32).toString("hex");
  await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId: id, expiresAt: new Date(Date.now() + 60_000) });
  return `mealhrs_session=${token}`;
}
function futureMonday() {
  const today = new Date();
  const day = today.getUTCDay();
  const daysUntil = (8 - day) % 7 || 7;
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + daysUntil + 7)).toISOString().slice(0, 10);
}

describe("weekly meal plans", () => {
  let app: ReturnType<typeof buildServer>;
  let vendor: string; let otherVendor: string; let customer: string; let planId: string;
  beforeAll(async () => {
    await seedDatabase();
    await getDb().insert(usersTable).values({ id: "vendor-amaka", name: "Amaka", email: "weekly-amaka@example.com", role: "vendor", status: "active" });
    await getDb().insert(usersTable).values({ id: "vendor-mama-k", name: "Mama K", email: "weekly-mama@example.com", role: "vendor", status: "active" });
    vendor = await cookie("vendor-amaka"); otherVendor = await cookie("vendor-mama-k"); customer = await cookie("customer-teni");
    app = buildServer(); await app.ready();
  });
  afterAll(async () => { await app.close(); });
  it("validates vendor plans and keeps unpaid requests out of fulfillment", async () => {
    const body = { name: "Weekly Jollof", description: "Two fresh lunches", imageUrl: "/assets/hero-jollof.png", weeklyPriceNgn: 8000, capacity: 10, enrollmentCutoffHours: 24,
      days: [{ dayOfWeek: 1, items: [{ dishId: "dish-jollof-chicken", portions: 1 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }], fulfillmentModes: ["delivery", "pickup"], status: "published" };
    const forbidden = await app.inject({ method: "POST", url: "/v1/vendor/weekly-plans", headers: { cookie: customer }, payload: body });
    expect(forbidden.statusCode).toBe(403);
    const created = await app.inject({ method: "POST", url: "/v1/vendor/weekly-plans", headers: { cookie: vendor }, payload: body });
    expect(created.statusCode).toBe(201);
    planId = created.json().item.id as string;
    const publicList = await app.inject({ method: "GET", url: "/v1/vendors/vendor-amaka/weekly-plans" });
    expect(publicList.json()).toMatchObject([{ id: planId, weeklyPrice: { amount: 8000 } }]);
    const requestBody = { startWeek: futureMonday(), fulfillmentMode: "delivery", areaId: "area-ikotun", deliveryAddress: "12 Community Road, Ikotun, Lagos" };
    const ordersBefore = (await getDb().select().from(ordersTable)).length;
    const requested = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: requestBody });
    expect(requested.statusCode).toBe(201);
    expect(requested.json().item).toMatchObject({ status: "pending_payment", weeklyPrice: { amount: 8000 }, planSnapshot: { id: planId } });
    const duplicate = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: requestBody });
    expect(duplicate.json().item.id).toBe(requested.json().item.id);
    await app.inject({ method: "PATCH", url: `/v1/vendor/weekly-plans/${planId}`, headers: { cookie: vendor }, payload: { status: "paused" } });
    const pausedRetry = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: requestBody });
    expect(pausedRetry.json().item.id).toBe(requested.json().item.id);
    const changedRetry = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: { ...requestBody, deliveryAddress: "25 Different Street, Ikotun, Lagos" } });
    expect(changedRetry.statusCode).toBe(409);
    expect(changedRetry.json().error.code).toBe("request_conflict");
    await app.inject({ method: "PATCH", url: `/v1/vendor/weekly-plans/${planId}`, headers: { cookie: vendor }, payload: { status: "published" } });
    expect((await getDb().select().from(weeklyPlanRequestsTable)).length).toBe(1);
    expect((await getDb().select().from(ordersTable)).length).toBe(ordersBefore);
    const vendorRequests = await app.inject({ method: "GET", url: "/v1/vendor/weekly-plan-requests", headers: { cookie: vendor } });
    expect(vendorRequests.json().items[0].deliveryAddress).toBeUndefined();
    const cancelled = await app.inject({ method: "DELETE", url: `/v1/account/weekly-plan-requests/${requested.json().item.id}`, headers: { cookie: customer } });
    expect(cancelled.json().item.status).toBe("cancelled");
  });
  it("rejects invalid schedules, foreign ownership, unavailable fulfillment and cutoff", async () => {
    const base = { name: "Weekly Jollof", description: "Two fresh lunches", imageUrl: "/assets/hero-jollof.png", weeklyPriceNgn: 8000, capacity: 10, enrollmentCutoffHours: 24,
      days: [{ dayOfWeek: 1, items: [{ dishId: "dish-jollof-chicken", portions: 1 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }], fulfillmentModes: ["delivery", "pickup"], status: "published" };
    const invalidDay = await app.inject({ method: "POST", url: "/v1/vendor/weekly-plans", headers: { cookie: vendor }, payload: { ...base, days: [{ ...base.days[0], dayOfWeek: 8 }] } });
    expect(invalidDay.statusCode).toBe(400);
    const invalidDish = await app.inject({ method: "POST", url: "/v1/vendor/weekly-plans", headers: { cookie: vendor }, payload: { ...base, days: [{ ...base.days[0], items: [{ dishId: "dish-not-owned", portions: 1 }] }] } });
    expect(invalidDish.statusCode).toBe(400);
    const invalidWindow = await app.inject({ method: "POST", url: "/v1/vendor/weekly-plans", headers: { cookie: vendor }, payload: { ...base, days: [{ ...base.days[0], fulfillmentStart: "14:00", fulfillmentEnd: "12:00" }] } });
    expect(invalidWindow.statusCode).toBe(400);
    const otherEdit = await app.inject({ method: "PATCH", url: `/v1/vendor/weekly-plans/${planId}`, headers: { cookie: otherVendor }, payload: { name: "Stolen plan" } });
    expect(otherEdit.statusCode).toBe(404);
    const customerEdit = await app.inject({ method: "PATCH", url: `/v1/vendor/weekly-plans/${planId}`, headers: { cookie: customer }, payload: { name: "Stolen plan" } });
    expect(customerEdit.statusCode).toBe(403);
    const past = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: { startWeek: "2020-01-06", fulfillmentMode: "pickup" } });
    expect(past.statusCode).toBe(409);
    const outside = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: { startWeek: futureMonday(), fulfillmentMode: "delivery", areaId: "area-nowhere", deliveryAddress: "12 Unknown Street, Lagos" } });
    expect(outside.statusCode).toBe(422);
    await getDb().update(vendorsTable).set({ pickupSettingsJson: JSON.stringify({ mode: "delivery", addressNote: "Private", windowNote: "Closed" }) }).where(eq(vendorsTable.id, "vendor-amaka"));
    const unavailablePickup = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: customer }, payload: { startWeek: futureMonday(), fulfillmentMode: "pickup" } });
    expect(unavailablePickup.statusCode).toBe(422);
    const guest = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, payload: { startWeek: futureMonday(), fulfillmentMode: "pickup" } });
    expect(guest.statusCode).toBe(401);
    const vendorRequest = await app.inject({ method: "POST", url: `/v1/weekly-plans/${planId}/requests`, headers: { cookie: vendor }, payload: { startWeek: futureMonday(), fulfillmentMode: "pickup" } });
    expect(vendorRequest.statusCode).toBe(403);
  });
});
