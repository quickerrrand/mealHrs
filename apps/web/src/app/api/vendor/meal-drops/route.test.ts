import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { PATCH } from "./[id]/route";

const url = "http://localhost:3000/api/vendor/meal-drops";
afterEach(() => vi.unstubAllGlobals());

describe("vendor meal drops proxy", () => {
  it("forwards only the session cookie and preserves the response", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ items: [] }));
    vi.stubGlobal("fetch", upstream);
    const response = await GET(new Request(url, { headers: { cookie: "theme=dark; mealhrs_session=abc123; private=yes" } }));
    expect(await response.json()).toEqual({ items: [] });
    expect(upstream.mock.calls[0]?.[1]?.headers.Cookie).toBe("mealhrs_session=abc123");
    expect(upstream.mock.calls[0]?.[0]).toMatch(/\/v1\/vendor\/meal-drops$/);
  });

  it("rejects foreign origins and missing sessions", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const foreign = await POST(new Request(url, { method: "POST", headers: { origin: "https://other.example", "content-type": "application/json", cookie: "mealhrs_session=abc123" }, body: "{}" }));
    const anonymous = await PATCH(new Request(`${url}/drop-1`, { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: "drop-1" }) });
    expect(foreign.status).toBe(403);
    expect(anonymous.status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("encodes id and preserves mutation errors", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ error: "Invalid batch" }, { status: 422 }));
    vi.stubGlobal("fetch", upstream);
    const response = await PATCH(new Request(`${url}/drop%2F1`, { method: "PATCH", headers: { origin: "http://localhost:3000", "content-type": "application/json", cookie: "mealhrs_session=abc123" }, body: "{}" }), { params: Promise.resolve({ id: "drop/1" }) });
    expect(response.status).toBe(422);
    expect(upstream.mock.calls[0]?.[0]).toMatch(/\/v1\/vendor\/meal-drops\/drop%2F1$/);
  });
});
