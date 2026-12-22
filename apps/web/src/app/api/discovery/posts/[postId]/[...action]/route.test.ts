import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST, PUT } from "./route";

const url = "http://localhost:3000/api/discovery/posts/post-1";
const context = (action: string[]) => ({ params: Promise.resolve({ postId: "post-1", action }) });
afterEach(() => vi.unstubAllGlobals());

describe("public food story proxy", () => {
  it("allows guest reads and forwards only the session cookie when present", async () => {
    const upstream = vi.fn().mockImplementation(async () => Response.json({ likes: 2, liked: false, commentsCount: 0, comments: [] }));
    vi.stubGlobal("fetch", upstream);
    const guest = await GET(new Request(`${url}/social`), context(["social"]));
    expect(guest.status).toBe(200);
    expect(upstream.mock.calls[0]?.[1]?.headers.Cookie).toBeUndefined();
    const member = await GET(new Request(`${url}/social`, { headers: { cookie: "theme=dark; mealhrs_session=abc123; private=yes" } }), context(["social"]));
    expect(member.status).toBe(200);
    expect(upstream.mock.calls[1]?.[1]?.headers.Cookie).toBe("mealhrs_session=abc123");
  });

  it("requires a session and same origin for writes", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    expect((await PUT(new Request(`${url}/like`, { method: "PUT" }), context(["like"]))).status).toBe(401);
    expect((await POST(new Request(`${url}/comments`, { method: "POST", headers: { origin: "https://elsewhere.example", cookie: "mealhrs_session=abc123" }, body: "{}" }), context(["comments"]))).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards supported mutations and rejects unrelated routes", async () => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ likes: 1, liked: true, commentsCount: 0, comments: [] }));
    vi.stubGlobal("fetch", upstream);
    const request = new Request(`${url}/comments/comment-1/reaction`, { method: "DELETE", headers: { cookie: "mealhrs_session=abc123" } });
    expect((await DELETE(request, context(["comments", "comment-1", "reaction"]))).status).toBe(200);
    expect(upstream.mock.calls[0]?.[0]).toMatch(/\/v1\/discovery\/posts\/post-1\/comments\/comment-1\/reaction$/);
    expect((await GET(new Request(`${url}/unknown`), context(["unknown"]))).status).toBe(400);
  });
});
