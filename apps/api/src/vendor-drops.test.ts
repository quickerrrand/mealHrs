import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { getDb, mealDropsTable, sessionsTable, usersTable } from "./db";
import { eq } from "drizzle-orm";

async function cookie(userId: string) {
  const token = crypto.randomBytes(32).toString("hex");
  await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId, expiresAt: new Date(Date.now() + 60_000) });
  return `mealhrs_session=${token}`;
}
describe("vendor Meal Drops", () => {
  const app = buildServer();
  let owner: string;
  let other: string;
  const payload = {
    name: "Holiday feast", description: "A festive batch", imageUrl: "/assets/hero-jollof.png",
    cutoffAt: "2030-12-24T12:00:00+01:00", fulfillmentDate: "2030-12-25",
    fulfillmentStart: "13:00", fulfillmentEnd: "16:00", capacity: 20,
    items: [{ dishId: "dish-jollof-chicken", quantityLimit: 2 }],
  };
  beforeAll(async () => {
    await seedDatabase();
    await getDb().insert(usersTable).values([
      { id: "vendor-amaka", name: "Amaka", email: "drops-amaka@example.com", role: "vendor", status: "active" },
      { id: "vendor-mama-k", name: "Mama K", email: "drops-mamak@example.com", role: "vendor", status: "active" },
    ]);
    owner = await cookie("vendor-amaka"); other = await cookie("vendor-mama-k");
    await app.ready();
  });
  afterAll(async () => { await app.close(); });
  it("validates schedule, capacity and dish ownership", async () => {
    const post = (body: object) => app.inject({ method: "POST", url: "/v1/vendor/meal-drops", headers: { cookie: owner }, payload: body });
    expect((await post({ ...payload, capacity: 0 })).statusCode).toBe(400);
    expect((await post({ ...payload, cutoffAt: "2030-12-26T12:00:00+01:00" })).statusCode).toBe(400);
    expect((await post({ ...payload, items: [{ dishId: "dish-egusi-pounded-yam", quantityLimit: 2 }] })).statusCode).toBe(400);
    expect((await post({ ...payload, vendorId: "vendor-mama-k" })).statusCode).toBe(400);
  });
  it("keeps legacy and completed batches closed", async () => {
    const legacy = (await app.inject({ method: "GET", url: "/v1/catalog/meal-drops/drop-amaka-sunday" })).json();
    expect(legacy.mealDrop.status).toBe("cutoff_passed");
    const legacyOffer = await app.inject({ method: "GET", url: `/v1/catalog/offers/${legacy.mealDrop.items[0].offerId}` });
    expect(legacyOffer.json().availability.status).toBe("unavailable");
    await getDb().update(mealDropsTable).set({ status: "completed" }).where(eq(mealDropsTable.id, "drop-amaka-sunday"));
    expect((await app.inject({ method: "GET", url: "/v1/catalog/meal-drops/drop-amaka-sunday" })).json().mealDrop.status).toBe("cutoff_passed");
    const reserved = await app.inject({ method: "PATCH", url: "/v1/vendor/meal-drops/drop-amaka-sunday", headers: { cookie: owner }, payload: { items: payload.items } });
    expect(reserved.statusCode).toBe(409);
    expect(reserved.json().error.code).toBe("drop_has_reservations");
  });
  it("persists owner changes and exposes public fields", async () => {
    const created = await app.inject({ method: "POST", url: "/v1/vendor/meal-drops", headers: { cookie: owner }, payload });
    expect(created.statusCode).toBe(201);
    const id = created.json().item.id as string;
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: other }, payload: { name: "Changed" } })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { capacity: 0 } })).statusCode).toBe(400);
    await getDb().update(mealDropsTable).set({ portionsReserved: 5 }).where(eq(mealDropsTable.id, id));
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { capacity: 4 } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { fulfillmentStart: "14:00" } })).statusCode).toBe(409);
    await getDb().update(mealDropsTable).set({ portionsReserved: 0 }).where(eq(mealDropsTable.id, id));
    const changed = await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { capacity: 25 } });
    expect(changed.statusCode).toBe(200);
    const detail = (await app.inject({ method: "GET", url: `/v1/catalog/meal-drops/${id}` })).json();
    expect(detail.mealDrop).toMatchObject({ name: payload.name, description: payload.description, imageUrl: payload.imageUrl, cutoffAt: payload.cutoffAt, fulfillmentDate: payload.fulfillmentDate, capacity: 25, remainingCapacity: 25, items: [{ dishId: payload.items[0]!.dishId, quantityLimit: 2 }] });
    expect(detail.dishes.map((dish: { id: string }) => dish.id)).toContain(payload.items[0]!.dishId);
    const offer = (await app.inject({ method: "GET", url: `/v1/catalog/offers/${detail.mealDrop.items[0].offerId}` })).json();
    expect(offer).toMatchObject({ orderingMode: "meal_drop", mealDropId: id, availability: { status: "preorder", cutoffAt: payload.cutoffAt } });
    const list = (await app.inject({ method: "GET", url: "/v1/catalog/vendors/vendor-amaka/meal-drops" })).json();
    expect(list.find((drop: { id: string }) => drop.id === id).fulfillmentWindow).toBe("13:00–16:00");
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: owner } })).json().mealDrops.some((drop: { id: string }) => drop.id === id)).toBe(true);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/meal-drops", headers: { cookie: owner } })).json().items.some((drop: { id: string }) => drop.id === id)).toBe(true);
    const paused = await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { status: "paused" } });
    expect(paused.json().item.status).toBe("paused");
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { status: "open" } })).json().item.status).toBe("open");
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/meal-drops/${id}`, headers: { cookie: owner }, payload: { status: "cancelled" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/v1/catalog/meal-drops/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/catalog/vendors/vendor-amaka/meal-drops" })).json().some((drop: { id: string }) => drop.id === id)).toBe(false);
  });
});
