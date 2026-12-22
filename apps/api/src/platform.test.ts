import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { buildServer } from "./server";
import { assertSeedAllowed, seedDatabase } from "./db/seed";
import { auditLogsTable, getDb, rowsOf } from "./db/index";
import { parseEnv } from "./env";
import { isCheckoutFrozen } from "./platform-state";
import { maskAccountNumber, maskEmail, maskPhone, topAreaName } from "./routes/admin";
import type { ApiError } from "@mealhrs/contracts";
import { authHeaderFor } from "./test-helpers";

const ORIGINAL_ENV = { ...process.env };

describe("env (M-3)", () => {
  const prod = { NODE_ENV: "production", DATABASE_URL: "postgres://db.example.com/mealhrs", CORS_ORIGINS: "https://mealhrs.ng", PAYMENTS_MODE: "disabled", DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };

  it("accepts a minimal production config and keeps legal-gated features off", () => {
    const env = parseEnv(prod);
    expect(env.FEATURE_PAYOUTS).toBe(false);
    expect(env.FEATURE_RESTRICTED_GOODS).toBe(false);
    expect(env.SERVICE_FEE_KOBO).toBe(30000);
  });

  it.each([
    [{ DATABASE_URL: "" }, "DATABASE_URL"],
    [{ PAYMENTS_MODE: "simulator" }, "PAYMENTS_MODE"],
    [{ PAYMENTS_MODE: "paystack" }, "PAYSTACK_SECRET_KEY"],
    [{ AUTH_DEV_CODES: "1" }, "AUTH_DEV_CODES"],
    [{ CORS_ORIGINS: "" }, "CORS_ORIGINS"],
    [{ FEATURE_PAYOUTS: "true" }, "FEATURE_PAYOUTS"],
    [{ SMS_PROVIDER: "termii" }, "TERMII_API_KEY"],
    [{ ADMIN_PHONES: "08031234567" }, "ADMIN_PHONES"],
    [{ DATA_ENCRYPTION_KEY: "" }, "DATA_ENCRYPTION_KEY"],
    [{ DATA_ENCRYPTION_KEY: "c2hvcnQ=" }, "DATA_ENCRYPTION_KEY"],
    [{ IMAGE_HOSTS: "localhost" }, "IMAGE_HOSTS"],
    [{ IMAGE_HOSTS: "https://cdn.example.com" }, "IMAGE_HOSTS"],
  ])("refuses production config %o", (override, variable) => {
    expect(() => parseEnv({ ...prod, ...override })).toThrow(variable);
  });

  it("defaults payments to the simulator only outside production", () => {
    expect(parseEnv({ NODE_ENV: "development" }).PAYMENTS_MODE).toBe("simulator");
    expect(parseEnv({ ...prod, PAYMENTS_MODE: undefined }).PAYMENTS_MODE).toBe("disabled");
  });
});

describe("seed guard (H-10)", () => {
  const base = { NODE_ENV: "development" as const, DATABASE_URL: undefined, ALLOW_DESTRUCTIVE_SEED: false };
  it("allows embedded or local databases outside production", () => {
    expect(() => assertSeedAllowed(base)).not.toThrow();
    expect(() => assertSeedAllowed({ ...base, DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/mealhrs" })).not.toThrow();
  });
  it("refuses production and remote databases unless explicitly allowed", () => {
    expect(() => assertSeedAllowed({ ...base, NODE_ENV: "production" })).toThrow(/production/);
    const remote = { ...base, DATABASE_URL: "postgresql://u:p@db.example.com:5432/mealhrs" };
    expect(() => assertSeedAllowed(remote)).toThrow(/non-local/);
    expect(() => assertSeedAllowed({ ...remote, ALLOW_DESTRUCTIVE_SEED: true })).not.toThrow();
  });
});

describe("masking (C-2)", () => {
  it("keeps only the last 4 digits / first letter", () => {
    expect(maskAccountNumber("0123456789")).toBe("••••6789");
    expect(maskAccountNumber(null)).toBeNull();
    expect(maskPhone("+2348000000001")).toBe("+234••••••0001");
    expect(maskEmail("teni@example.com")).toBe("t•••@example.com");
  });
});

describe("admin analytics top area (EG-3)", () => {
  it("is null when no order carries an area, else the most-ordered hub name", () => {
    expect(topAreaName([{ areaId: null }], [])).toBeNull();
    const hubs = [{ areaId: "area-ikotun", name: "Ikotun" }];
    expect(topAreaName([{ areaId: "area-ikotun" }, { areaId: "area-yaba" }, { areaId: "area-ikotun" }], hubs)).toBe("Ikotun");
    expect(topAreaName([{ areaId: "area-yaba" }], hubs)).toBe("area-yaba");
  });
});

describe("platform server hardening", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await seedDatabase();
    process.env = { ...ORIGINAL_ENV, CORS_ORIGINS: "https://app.mealhrs.ng" };
    app = buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    process.env = ORIGINAL_ENV;
  });

  it("CORS only allows the configured origins, with credentials (H-7)", async () => {
    const allowed = await app.inject({ url: "/v1/health/live", headers: { origin: "https://app.mealhrs.ng" } });
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://app.mealhrs.ng");
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");
    const evil = await app.inject({ url: "/v1/health/live", headers: { origin: "https://evil.example" } });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sets security headers (helmet) and serves live/ready health (H-8, H-28)", async () => {
    const live = await app.inject({ url: "/v1/health/live" });
    expect(live.json()).toEqual({ status: "ok" });
    expect(live.headers["x-content-type-options"]).toBe("nosniff");
    expect((await app.inject({ url: "/v1/health/ready" })).json()).toEqual({ status: "ready" });
  });

  it("returns the contract error shape for 404, bad JSON and unexpected errors (H-9)", async () => {
    const missing = await app.inject({ url: "/v1/nope" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: { code: "not_found", message: "Not found." } });

    const badJson = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(badJson.statusCode).toBe(400);
    expect(badJson.json<ApiError>().error.code).toBe("validation_failed");

    const boom = buildServer();
    boom.get("/boom", async () => {
      throw new Error("relation \"secret_table\" does not exist");
    });
    const res = await boom.inject({ url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: { code: "internal", message: "Something went wrong. Try again." } });
    await boom.close();
  });

  it("persists the killswitch in the database across server instances (C-6)", async () => {
    const admin = await authHeaderFor("admin-nneka");
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: admin,
      payload: { enabled: true, reason: "Incident drill" },
    });
    expect(res.statusCode).toBe(200);

    const fresh = buildServer();
    const status = await fresh.inject({ url: "/v1/platform/status" });
    expect(status.json()).toMatchObject({ checkoutFrozen: true, reason: "Incident drill" });
    expect(await isCheckoutFrozen()).toEqual({ frozen: true, reason: "Incident drill" });
    await fresh.close();

    const logs = await getDb().select().from(auditLogsTable);
    const entry = logs.find((l: typeof auditLogsTable.$inferSelect) => l.action === "emergency_platform_freeze_activated");
    expect(entry).toMatchObject({ adminName: "Nneka Okafor", actorUserId: "admin-nneka" });

    await app.inject({ method: "POST", url: "/v1/admin/killswitch", headers: admin, payload: { enabled: false, reason: "Drill over" } });
    expect(await isCheckoutFrozen()).toEqual({ frozen: false, reason: null });
  });

  it("validates killswitch input", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: await authHeaderFor("admin-nneka"),
      payload: { enabled: "yes" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error.code).toBe("validation_failed");
  });

  it("audit_logs is append-only, but the dev seed can still TRUNCATE it (M-1)", async () => {
    const db = getDb();
    await expect(db.execute(sql`UPDATE audit_logs SET action = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(db.execute(sql`DELETE FROM audit_logs`)).rejects.toThrow(/append-only/);
    await seedDatabase();
    const logs = await db.select().from(auditLogsTable);
    expect(logs.map((l: typeof auditLogsTable.$inferSelect) => l.id).sort()).toEqual(["log-1", "log-2"]);
  });

  it("rejects non-E.164 phones and unknown roles at the database (M-1)", async () => {
    const db = getDb();
    await expect(db.execute(sql`INSERT INTO users (id, name, phone) VALUES ('x1', 'X', '0803 123 4567')`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO users (id, name, role) VALUES ('x2', 'X', 'superuser')`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO vendors (id, slug, name, handle, description, public_area, category, avatar_url, cover_url) VALUES ('v-new', 'v-new', 'New', '@new', 'd', 'Yaba, Lagos', 'c', '/a', '/c')`)).resolves.toBeDefined();
    const vendor = rowsOf(await db.execute(sql`SELECT verified, status, rating FROM vendors WHERE id = 'v-new'`));
    expect(vendor).toEqual([{ verified: false, status: "pending_review", rating: null }]);
  });
});
