import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { getDb, sessionsTable, usersTable } from "./db";
import { imageUrlsAllowed } from "./vendor-catalog";

async function cookie(userId: string) {
  const token = crypto.randomBytes(32).toString("hex");
  await getDb().insert(sessionsTable).values({
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    userId, expiresAt: new Date(Date.now() + 60_000),
  });
  return `mealhrs_session=${token}`;
}

describe("vendor immediate dishes", () => {
  const app = buildServer();
  let owner: string;
  let otherVendor: string;
  let customer: string;
  const payload = {
    name: "Fresh Moi Moi", description: "Steamed bean pudding", category: "Mains",
    priceNgn: 3500, imageUrls: ["/assets/hero-jollof.png"], allergens: ["fish"],
    optionGroups: [], dailyLimit: 10, preparationEstimate: "15–20 min",
  };
  beforeAll(async () => {
    await seedDatabase();
    await getDb().insert(usersTable).values([
      { id: "vendor-amaka", name: "Amaka", email: "catalog-amaka@example.com", role: "vendor", status: "active" },
      { id: "vendor-mama-k", name: "Mama K", email: "catalog-mamak@example.com", role: "vendor", status: "active" },
    ]);
    owner = await cookie("vendor-amaka");
    otherVendor = await cookie("vendor-mama-k");
    customer = await cookie("customer-teni");
    await app.ready();
  });
  afterAll(async () => { await app.close(); });

  it("validates payload and requires a vendor session", async () => {
    expect(imageUrlsAllowed(["https://media.example.com/dish.jpg"], "media.example.com")).toBe(true);
    expect(imageUrlsAllowed(["https://elsewhere.example.com/dish.jpg"], "media.example.com")).toBe(false);
    expect(imageUrlsAllowed(["/assets/hero-jollof.png"])).toBe(true);
    expect(imageUrlsAllowed(["https://media.example.com/dish.jpg"], "")).toBe(false);
    expect((await app.inject({ method: "POST", url: "/v1/vendor/dishes", payload })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/v1/vendor/dishes", headers: { cookie: customer }, payload })).statusCode).toBe(403);
    const bad = await app.inject({ method: "POST", url: "/v1/vendor/dishes", headers: { cookie: owner }, payload: { ...payload, vendorId: "vendor-mama-k" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("invalid_input");
  });

  it("persists and reflects changes only to the owner and public catalog", async () => {
    const created = await app.inject({ method: "POST", url: "/v1/vendor/dishes", headers: { cookie: owner }, payload });
    expect(created.statusCode).toBe(201);
    const id = created.json().item.dish.id as string;
    expect(created.json().item).toMatchObject({ dailyLimit: 10, remainingToday: 10, archived: false });
    expect(created.json().item.dish.vendorId).toBe("vendor-amaka");
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/dishes/${id}`, headers: { cookie: otherVendor }, payload: { name: "Changed" } })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dishes", headers: { cookie: otherVendor } })).json().items.some((entry: { dish: { id: string } }) => entry.dish.id === id)).toBe(false);
    const changed = await app.inject({ method: "PATCH", url: `/v1/vendor/dishes/${id}`, headers: { cookie: owner }, payload: { name: "Spicy Moi Moi", remainingToday: 0 } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().item.offer.isAvailable).toBe(false);
    const soldOutOrder = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customer }, payload: {
      clientRequestId: crypto.randomUUID(), vendorId: "vendor-amaka", fulfillmentMode: "pickup",
      items: [{ dishId: id, quantity: 1 }],
    } });
    expect(soldOutOrder.statusCode).toBe(409);
    expect(soldOutOrder.json().error.code).toBe("item_unavailable");
    const meals = (await app.inject({ method: "GET", url: "/v1/catalog/meals" })).json();
    expect(meals.find((entry: { dish: { id: string } }) => entry.dish.id === id).dish.name).toBe("Spicy Moi Moi");
    expect((await app.inject({ method: "GET", url: "/v1/discovery/search?query=Spicy%20Moi%20Moi" })).json().dishes).toHaveLength(1);
    const archived = await app.inject({ method: "PATCH", url: `/v1/vendor/dishes/${id}`, headers: { cookie: owner }, payload: { archived: true } });
    expect(archived.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/v1/catalog/dishes/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/catalog/meals" })).json().some((entry: { dish: { id: string } }) => entry.dish.id === id)).toBe(false);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: owner } })).json().menu.some((entry: { dish: { id: string } }) => entry.dish.id === id)).toBe(true);
    const restored = await app.inject({ method: "PATCH", url: `/v1/vendor/dishes/${id}`, headers: { cookie: owner }, payload: { archived: false, remainingToday: 3, imageUrls: [] } });
    expect(restored.json().item).toMatchObject({ archived: false, remainingToday: 3, dish: { imageUrl: "/assets/dish-placeholder.svg", imageUrls: [] } });
    expect((await app.inject({ method: "GET", url: `/v1/catalog/dishes/${id}` })).statusCode).toBe(200);
  });
});
