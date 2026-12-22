import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";

describe("customer authentication and access", () => {
  const app = buildServer();
  beforeAll(async () => { await seedDatabase(); await app.ready(); });
  afterAll(async () => { await app.close(); });

  it("registers a customer, reads their session, and revokes it", async () => {
    const denied = await app.inject({ method: "GET", url: "/v1/account/profile" });
    expect(denied.statusCode).toBe(401);
    for (const url of ["/v1/orders", "/v1/vendor/dashboard", "/v1/admin/dashboard", "/v1/admin/killswitch", "/v1/payments/paystack/verify/unknown"]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    }
    const registered = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { name: "Test Customer", email: "test.customer@example.com", password: "a-long-test-password" } });
    expect(registered.statusCode).toBe(201);
    expect(registered.json().user.role).toBe("customer");
    expect(registered.json().user.passwordHash).toBeUndefined();
    const cookie = registered.headers["set-cookie"];
    expect(cookie).toContain("HttpOnly");
    const session = String(cookie).split(";")[0];
    const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie: session } });
    expect(me.json().user.email).toBe("test.customer@example.com");
    expect((await app.inject({ method: "GET", url: "/v1/admin/dashboard", headers: { cookie: session } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: session } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/v1/account/profile", headers: { cookie: session } })).json().id).toBe(registered.json().user.id);
    expect((await app.inject({ method: "POST", url: "/v1/auth/logout", headers: { cookie: session } })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie: session } })).statusCode).toBe(401);
  });

  it("rejects role injection, duplicates and invalid login", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/auth/register", payload: { name: "Attacker", email: "attacker@example.com", password: "a-long-test-password", role: "admin" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/auth/register", payload: { name: "Duplicate", email: "test.customer@example.com", password: "a-long-test-password" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "test.customer@example.com", password: "wrong-password" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "test.customer@example.com", password: "a-long-test-password" } })).statusCode).toBe(200);
  });
});
