import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { getDb, sessionsTable, usersTable } from "./db";

describe("vendor fulfillment persistence", () => {
  const app = buildServer();
  let cookie: string;
  beforeAll(async () => {
    await seedDatabase();
    await getDb().insert(usersTable).values({ id: "vendor-amaka", name: "Amaka", email: "delivery-vendor@example.com", role: "vendor", status: "active" });
    const token = crypto.randomBytes(32).toString("hex");
    await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId: "vendor-amaka", expiresAt: new Date(Date.now() + 60_000) });
    cookie = `mealhrs_session=${token}`;
    await app.ready();
  });
  afterAll(async () => { await app.close(); });

  it("requires an approved vendor and rejects unknown areas", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/vendor/fulfillment" })).statusCode).toBe(401);
    const current = (await app.inject({ method: "GET", url: "/v1/vendor/fulfillment", headers: { cookie } })).json();
    const response = await app.inject({ method: "PUT", url: "/v1/vendor/fulfillment", headers: { cookie }, payload: { ...current, zones: [{ ...current.zones[0], areaId: "area-imaginary" }] } });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("invalid_area");
  });

  it("saves settings and removes disabled delivery eligibility", async () => {
    const current = (await app.inject({ method: "GET", url: "/v1/vendor/fulfillment", headers: { cookie } })).json();
    const payload = { ...current, zones: current.zones.map((zone: { areaId: string }) => zone.areaId === "area-ikotun" ? { ...zone, enabled: false } : zone), pickupSettings: { ...current.pickupSettings, mode: "delivery" } };
    const saved = await app.inject({ method: "PUT", url: "/v1/vendor/fulfillment", headers: { cookie }, payload });
    expect(saved.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/fulfillment", headers: { cookie } })).json().zones.find((zone: { areaId: string }) => zone.areaId === "area-ikotun").enabled).toBe(false);
    expect((await app.inject({ method: "GET", url: "/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=area-ikotun" })).json().status).toBe("delivery_paused");
  });
});
