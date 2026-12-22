import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";

const url = "http://localhost:3000/api/vendor/fulfillment";
afterEach(() => vi.unstubAllGlobals());

describe("vendor fulfillment proxy", () => {
  it("forwards only the session cookie and returns saved settings", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ zones: [], pickupSettings: {}, operatingSchedule: {} }));
    vi.stubGlobal("fetch", upstream);
    const response = await GET(new Request(url, { headers: { cookie: "theme=dark; mealhrs_session=abc123; private=yes" } }));
    expect(response.status).toBe(200);
    expect(upstream.mock.calls[0]?.[1]?.headers.Cookie).toBe("mealhrs_session=abc123");
    expect(upstream.mock.calls[0]?.[0]).toMatch(/\/v1\/vendor\/fulfillment$/);
  });

  it("blocks cross-origin writes and anonymous requests", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    expect((await PUT(new Request(url, { method: "PUT", headers: { origin: "https://other.example", "content-type": "application/json", cookie: "mealhrs_session=abc123" }, body: "{}" }))).status).toBe(403);
    expect((await GET(new Request(url))).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });
});
