import { Writable } from "node:stream";
import fastify from "fastify";
import type { ErrorEvent } from "@sentry/node";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./observability", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability")>()),
  reportError: vi.fn(),
}));

const { reportError, scrubEvent } = await import("./observability");
const { registerErrorHandlers } = await import("./plugins/errors");
const { REDACT_PATHS } = await import("./server");

afterEach(() => vi.mocked(reportError).mockClear());

describe("error reporting", () => {
  async function appThrowing(statusCode?: number) {
    const app = fastify({ logger: false });
    registerErrorHandlers(app);
    app.get("/boom", () => {
      throw Object.assign(new Error("db down for +2348012345678"), statusCode ? { statusCode } : {});
    });
    await app.ready();
    return app;
  }

  it("reports 5xx with route context and returns the generic error", async () => {
    const app = await appThrowing();
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: { code: "internal", message: "Something went wrong. Try again." } });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]?.[1]).toMatchObject({ route: "/boom", method: "GET" });
    await app.close();
  });

  it("does not report 4xx", async () => {
    const app = await appThrowing(400);
    expect((await app.inject({ method: "GET", url: "/boom" })).statusCode).toBe(400);
    expect(reportError).not.toHaveBeenCalled();
    await app.close();
  });

  it("scrubs PII from events before they leave the process", () => {
    const event = scrubEvent({
      type: undefined,
      message: "OTP for +2348012345678 / ada@example.com",
      user: { id: "u1", email: "ada@example.com" },
      breadcrumbs: [{ message: "Bearer abc.def" }],
      request: { method: "POST", url: "https://api.test/v1/auth?phone=0801", headers: { authorization: "Bearer x" }, data: { phone: "+2348012345678" } },
      exception: { values: [{ type: "Error", value: "Authorization Bearer abc123 for 08012345678" }] },
    } satisfies ErrorEvent);
    expect(event.user).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.request).toEqual({ method: "POST", url: "https://api.test/v1/auth" });
    expect(event.message).toBe("OTP for [redacted] / [redacted]");
    expect(event.exception?.values?.[0]?.value).toBe("Authorization [redacted] for [redacted]");
  });
});

describe("log redaction", () => {
  it("redacts authorization, cookies, phones and OTP codes from request logs", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    // Same redact config as buildServer(), with a capturable stream.
    const app = fastify({ logger: { level: "info", redact: { paths: REDACT_PATHS, censor: "[redacted]" }, stream } });
    app.post("/v1/auth/otp/verify", (req) => {
      req.log.info({ req: { headers: req.headers }, body: req.body }, "verify attempt");
      return { ok: true };
    });
    await app.inject({
      method: "POST",
      url: "/v1/auth/otp/verify",
      headers: { authorization: "Bearer secret-token", cookie: "mh_session=secret-cookie" },
      payload: { phone: "+2348012345678", code: "123456", name: "Ada" },
    });
    await app.close();

    const output = lines.join("");
    expect(output).toContain("verify attempt");
    expect(output).toContain('"name":"Ada"');
    for (const secret of ["secret-token", "secret-cookie", "+2348012345678", "123456"]) expect(output).not.toContain(secret);
  });
});
