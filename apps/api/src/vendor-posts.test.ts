import { beforeAll, afterAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { getDb, postsTable, sessionsTable, usersTable } from "./db";
import { eq } from "drizzle-orm";

describe("vendor posts", () => {
  let app: FastifyInstance;
  let owner: string;
  let other: string;
  const image = { kind: "image", src: "/assets/hero-jollof.png", width: 1080, height: 1350, alt: "Jollof rice" };
  async function cookie(id: string) { const token = crypto.randomBytes(32).toString("hex"); await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId: id, expiresAt: new Date(Date.now() + 60_000) }); return `mealhrs_session=${token}`; }
  beforeAll(async () => { await seedDatabase(); await getDb().insert(usersTable).values([{ id: "vendor-amaka", name: "Amaka", email: "posts-amaka@example.com", role: "vendor" }, { id: "vendor-mama-k", name: "Mama K", email: "posts-mama@example.com", role: "vendor" }]); owner = await cookie("vendor-amaka"); other = await cookie("vendor-mama-k"); app = buildServer(); await app.ready(); });
  afterAll(async () => { await app.close(); });
  it("requires owner and valid photo and offer", async () => {
    const body = { caption: "Fresh jollof", media: image, linkedOfferId: "offer-dish-jollof-chicken", status: "draft" };
    expect((await app.inject({ method: "POST", url: "/v1/vendor/posts", payload: body })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/v1/vendor/posts", headers: { cookie: other }, payload: body })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/v1/vendor/posts", headers: { cookie: owner }, payload: { ...body, media: { ...image, src: "https://evil.example/x.jpg" } } })).statusCode).toBe(400);
    const created = await app.inject({ method: "POST", url: "/v1/vendor/posts", headers: { cookie: owner }, payload: body });
    expect(created.statusCode).toBe(201);
    const id = created.json().item.post.id;
    expect((await app.inject({ method: "PATCH", url: `/v1/vendor/posts/${id}`, headers: { cookie: other }, payload: { caption: "stolen" } })).statusCode).toBe(404);
    const unlinked = await app.inject({ method: "PATCH", url: `/v1/vendor/posts/${id}`, headers: { cookie: owner }, payload: { linkedOfferId: null } });
    expect(unlinked.statusCode).toBe(200);
    expect(unlinked.json().item.post.linkedOfferId).toBeUndefined();
    expect((await getDb().select().from(postsTable).where(eq(postsTable.id, id)))[0]?.linkedOfferId).toBeNull();
  });
  it("keeps drafts and future schedules private, then paginates published posts", async () => {
    const scheduled = await app.inject({ method: "POST", url: "/v1/vendor/posts", headers: { cookie: owner }, payload: { caption: "Tomorrow", media: image, status: "scheduled", scheduledAt: new Date(Date.now() + 86400000).toISOString() } });
    expect(scheduled.statusCode).toBe(201);
    for (let i = 0; i < 7; i++) await getDb().insert(postsTable).values({ id: `post-page-${i}`, vendorId: "vendor-amaka", caption: `Page ${i}`, mediaJson: JSON.stringify(image), status: "published", publishedAt: new Date("2026-11-25T12:00:00Z") });
    const first = (await app.inject({ method: "GET", url: "/v1/discovery/feed?mode=explore_nigeria" })).json();
    expect(first.items).toHaveLength(6);
    expect(first.items.map((item: { post: { id: string } }) => item.post.id)).toEqual([6, 5, 4, 3, 2, 1].map((i) => `post-page-${i}`));
    expect(first.nextCursor).toBeTruthy();
    await getDb().update(postsTable).set({ status: "hidden" }).where(eq(postsTable.id, "post-page-1"));
    const second = (await app.inject({ method: "GET", url: `/v1/discovery/feed?mode=explore_nigeria&cursor=${first.nextCursor}` })).json();
    expect(second.items.some((item: { post: { id: string } }) => item.post.id === "post-page-0")).toBe(true);
    expect([...first.items, ...second.items].every((item: { post: { id: string } }) => item.post.id !== scheduled.json().item.post.id)).toBe(true);
  });
});
