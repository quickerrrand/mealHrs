import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const url = "http://localhost:3000/api/orders/checkout";

afterEach(() => vi.unstubAllGlobals());

describe("checkout proxy", () => {
  it("forwards only the session cookie and preserves the order response", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ success: true, order: { id: "order-1" } }, { status: 201 }));
    vi.stubGlobal("fetch", upstream);
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json", cookie: "theme=dark; mealhrs_session=abc123; other=private" },
      body: JSON.stringify({ clientRequestId: "11111111-1111-4111-8111-111111111111" }),
    }));

    expect(response.status).toBe(201);
    expect((await response.json()).order.id).toBe("order-1");
    expect(upstream).toHaveBeenCalledOnce();
    expect(upstream.mock.calls[0]?.[1]?.headers.Cookie).toBe("mealhrs_session=abc123");
  });

  it("rejects missing sessions and foreign origins before reaching the API", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const anonymous = await POST(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(anonymous.status).toBe(401);
    const foreign = await POST(new Request(url, { method: "POST", headers: { origin: "https://other.example", "content-type": "application/json", cookie: "mealhrs_session=abc123" }, body: "{}" }));
    expect(foreign.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });
});
