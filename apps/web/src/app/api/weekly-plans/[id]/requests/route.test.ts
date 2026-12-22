import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
afterEach(() => vi.unstubAllGlobals());
describe("weekly request proxy", () => {
  it("requires a session and same origin", async () => {
    const context = { params: Promise.resolve({ id: "plan-1" }) };
    const url = "http://localhost:3000/api/weekly-plans/plan-1/requests";
    expect((await POST(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), context)).status).toBe(401);
    expect((await POST(new Request(url, { method: "POST", headers: { "content-type": "application/json", cookie: "mealhrs_session=abc", origin: "https://elsewhere.test" }, body: "{}" }), context)).status).toBe(403);
  });
  it("forwards only the session cookie", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ item: { id: "request-1" } }));
    vi.stubGlobal("fetch", upstream);
    const response = await POST(new Request("http://localhost:3000/api/weekly-plans/plan-1/requests", { method: "POST", headers: { "content-type": "application/json", cookie: "theme=dark; mealhrs_session=abc; private=yes" }, body: JSON.stringify({ startWeek: "2030-01-07" }) }), { params: Promise.resolve({ id: "plan-1" }) });
    expect(response.status).toBe(200);
    expect(upstream.mock.calls[0]?.[1]?.headers.Cookie).toBe("mealhrs_session=abc");
  });
});
