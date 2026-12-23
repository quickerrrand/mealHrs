import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fastify, { type FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { seedDatabase } from "../db/seed";
import { getDb, rowsOf, sessionsTable } from "../db/index";
import { runMigrations } from "../db/migrate";
import { createSession, registerAuth, requireUser, revokeSession } from "./auth";
import type { ApiError, AuthUser } from "@mealhrs/contracts";
import { authHeaderFor } from "../test-helpers";

type WhoAmI = { user: AuthUser | null };

describe("auth plugin", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await seedDatabase();
    app = fastify();
    registerAuth(app);
    app.get("/whoami", async (req) => ({ user: req.user }));
    app.get("/vendor-only", { preHandler: requireUser("vendor") }, async (req) => ({ vendorId: req.user?.vendorId }));
    app.get("/any-user", { preHandler: requireUser() }, async () => ({ ok: true }));
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("is anonymous without a token, and with an unknown token", async () => {
    expect((await app.inject({ url: "/whoami" })).json()).toEqual({ user: null });
    const res = await app.inject({ url: "/whoami", headers: { authorization: "Bearer not-a-real-token" } });
    expect(res.json()).toEqual({ user: null });
  });

  it("resolves the user from a bearer token, including vendorId", async () => {
    const res = await app.inject({ url: "/whoami", headers: await authHeaderFor("vendor-owner-amaka") });
    expect(res.json<WhoAmI>().user).toEqual({
      id: "vendor-owner-amaka",
      role: "vendor",
      vendorId: "vendor-amaka",
      name: "Amaka Eze",
      phone: "+2348000000005",
    });
  });

  it("resolves the user from the mh_session cookie", async () => {
    const { token } = await createSession("customer-teni");
    const res = await app.inject({ url: "/whoami", headers: { cookie: `theme=dark; mh_session=${encodeURIComponent(token)}` } });
    expect(res.json<WhoAmI>().user).toMatchObject({ id: "customer-teni", role: "customer", vendorId: null });
  });

  it("stores only a hash of the token", async () => {
    const { token } = await createSession("customer-teni");
    const rows = await getDb().select().from(sessionsTable).where(eq(sessionsTable.userId, "customer-teni"));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows as (typeof sessionsTable.$inferSelect)[]) expect(row.tokenHash).not.toBe(token);
  });

  it("ignores expired and revoked sessions", async () => {
    const { token } = await createSession("customer-teni");
    await getDb()
      .update(sessionsTable)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessionsTable.userId, "customer-teni"));
    expect((await app.inject({ url: "/whoami", headers: { authorization: `Bearer ${token}` } })).json<WhoAmI>().user).toBeNull();

    const fresh = await createSession("customer-teni");
    await revokeSession(fresh.token);
    expect((await app.inject({ url: "/whoami", headers: { authorization: `Bearer ${fresh.token}` } })).json<WhoAmI>().user).toBeNull();
  });

  it("ignores sessions of restricted users", async () => {
    const res = await app.inject({ url: "/whoami", headers: await authHeaderFor("customer-adaeze") });
    expect(res.json<WhoAmI>().user).toBeNull();
  });

  it("requireUser returns 401 when signed out and 403 for the wrong role", async () => {
    const anon = await app.inject({ url: "/vendor-only" });
    expect(anon.statusCode).toBe(401);
    expect(anon.json<ApiError>().error.code).toBe("unauthenticated");

    const customer = await app.inject({ url: "/vendor-only", headers: await authHeaderFor("customer-teni") });
    expect(customer.statusCode).toBe(403);
    expect(customer.json<ApiError>().error.code).toBe("forbidden");

    const vendor = await app.inject({ url: "/vendor-only", headers: await authHeaderFor("vendor-owner-amaka") });
    expect(vendor.statusCode).toBe(200);
    expect(vendor.json()).toEqual({ vendorId: "vendor-amaka" });

    expect((await app.inject({ url: "/any-user", headers: await authHeaderFor("admin-nneka") })).statusCode).toBe(200);
    expect((await app.inject({ url: "/any-user" })).statusCode).toBe(401);
  });

  it("migrations are idempotent and recorded", async () => {
    expect(await runMigrations()).toEqual([]);
    const result = await getDb().execute("SELECT name FROM schema_migrations ORDER BY name");
    const names = rowsOf<{ name: string }>(result).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(["0000_baseline.sql", "0001_sessions.sql"]));
  });
});
