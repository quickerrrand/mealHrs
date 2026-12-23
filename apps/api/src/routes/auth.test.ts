import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { getDb, otpCodesTable, usersTable } from "../db/index";
import { one } from "../services/errors";
import type { ApiError, MeResponse, OtpRequestResponse, OtpVerifyResponse } from "@mealhrs/contracts";
import { present } from "../test-helpers";
import { OTP_MAX_ATTEMPTS, OTP_TTL_MS } from "./auth";

const ORIGINAL_ENV = { ...process.env };
let phoneSeq = 10;
// Reserved non-dialable test numbers, unique per test so per-phone limits don't collide.
const nextPhone = () => `+2348000000${String(phoneSeq++).padStart(3, "0")}`;

async function build(overrides: Record<string, string>): Promise<FastifyInstance> {
  process.env = { ...ORIGINAL_ENV, ...overrides };
  const app = buildServer();
  await app.ready();
  return app;
}

describe("phone OTP auth", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await seedDatabase();
  });

  beforeEach(async () => {
    app = await build({ AUTH_DEV_CODES: "1", SMS_PROVIDER: "none", ADMIN_PHONES: "+2348000000099" });
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    process.env = { ...ORIGINAL_ENV };
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  const request = (phone: string, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url: "/v1/auth/otp/request", payload: { phone }, headers });
  const verify = (phone: string, code: string, name?: string) =>
    app.inject({ method: "POST", url: "/v1/auth/otp/verify", payload: { phone, code, ...(name ? { name } : {}) } });

  it("issues a dev code, stores only its hash, and signs in a new customer", async () => {
    const phone = nextPhone();
    const req = await request(phone);
    expect(req.statusCode).toBe(202);
    const devCode = present(req.json<OtpRequestResponse>().devCode);
    expect(devCode).toMatch(/^\d{6}$/);

    const stored = await getDb().select().from(otpCodesTable).where(eq(otpCodesTable.phone, phone));
    expect(stored).toHaveLength(1);
    expect(one(stored).codeHash).not.toContain(devCode);

    const res = await verify(phone, devCode, "Ada Obi");
    expect(res.statusCode).toBe(200);
    const body = res.json<OtpVerifyResponse>();
    expect(body.user).toMatchObject({ role: "customer", name: "Ada Obi", phone, vendorId: null });
    expect(res.headers["set-cookie"]).toMatch(/^mh_session=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/);

    const me = await app.inject({ url: "/v1/auth/me", headers: { authorization: `Bearer ${body.sessionToken}` } });
    expect(me.json<MeResponse>().user.phone).toBe(phone);

    // Codes are single use.
    expect((await verify(phone, devCode)).statusCode).toBe(400);

    const logout = await app.inject({ method: "POST", url: "/v1/auth/logout", headers: { authorization: `Bearer ${body.sessionToken}` } });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers["set-cookie"]).toContain("Max-Age=0");
    const after = await app.inject({ url: "/v1/auth/me", headers: { authorization: `Bearer ${body.sessionToken}` } });
    expect(after.statusCode).toBe(401);
    expect(after.json()).toEqual({ error: { code: "unauthenticated", message: "Sign in to continue." } });
  });

  it("rejects malformed phones with the contract error shape", async () => {
    const res = await request("0803 123 4567");
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiError>().error.code).toBe("validation_failed");
  });

  it("burns the code after 5 wrong attempts", async () => {
    const phone = nextPhone();
    const devCode = present((await request(phone)).json<OtpRequestResponse>().devCode);
    const wrong = devCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i += 1) {
      expect((await verify(phone, wrong)).statusCode).toBe(400);
    }
    expect((await verify(phone, devCode)).statusCode).toBe(400);
  });

  it("rejects an expired code", async () => {
    const phone = nextPhone();
    const devCode = present((await request(phone)).json<OtpRequestResponse>().devCode);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + OTP_TTL_MS + 1000);
    try {
      expect((await verify(phone, devCode)).statusCode).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it("limits codes per phone", async () => {
    const phone = nextPhone();
    for (let i = 0; i < 3; i += 1) expect((await request(phone)).statusCode).toBe(202);
    const limited = await request(phone);
    expect(limited.statusCode).toBe(429);
    expect(limited.json<ApiError>().error.code).toBe("rate_limited");
  });

  it("limits OTP requests per IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) statuses.push((await request(nextPhone())).statusCode);
    expect(statuses.slice(0, 10).every((s) => s === 202)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("gives ADMIN_PHONES the admin role", async () => {
    const phone = "+2348000000099";
    const devCode = present((await request(phone)).json<OtpRequestResponse>().devCode);
    expect((await verify(phone, devCode)).json<OtpVerifyResponse>().user.role).toBe("admin");
  });

  it("refuses restricted accounts", async () => {
    const restricted = await getDb().select().from(usersTable).where(eq(usersTable.id, "customer-adaeze"));
    const phone = present(one(restricted).phone);
    const devCode = present((await request(phone)).json<OtpRequestResponse>().devCode);
    expect((await verify(phone, devCode)).statusCode).toBe(403);
  });

  it("never returns dev codes unless AUTH_DEV_CODES=1, and is unavailable without an SMS provider", async () => {
    await app.close();
    app = await build({ AUTH_DEV_CODES: "0", SMS_PROVIDER: "none" });
    const res = await request(nextPhone());
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>().error.code).toBe("sign_in_unavailable");
  });

  it("sends the code through Termii and does not echo it", async () => {
    await app.close();
    app = await build({ SMS_PROVIDER: "termii", TERMII_API_KEY: "test-key", TERMII_SENDER_ID: "MealHrs" });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const phone = nextPhone();
    const res = await request(phone);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ sent: true });

    const [url, init] = present(fetchMock.mock.calls[0]);
    expect(url).toBe("https://api.ng.termii.com/api/sms/send");
    expect(typeof init?.body).toBe("string");
    const sent = JSON.parse(typeof init?.body === "string" ? init.body : "") as { sms: string };
    expect(sent).toMatchObject({ api_key: "test-key", to: phone.slice(1), from: "MealHrs", type: "plain", channel: "generic" });
    const code = /(\d{6})/.exec(sent.sms)?.[1] ?? "";
    expect((await verify(phone, code)).statusCode).toBe(200);
  });

  it("reports sign-in unavailable when Termii fails", async () => {
    await app.close();
    app = await build({ SMS_PROVIDER: "termii", TERMII_API_KEY: "test-key" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const res = await request(nextPhone());
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>().error.code).toBe("sign_in_unavailable");
  });
});
