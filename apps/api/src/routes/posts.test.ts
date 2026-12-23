import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import type { FeedItem, PostSocial, VendorPostRecord } from "@mealhrs/contracts";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { auditLogsTable, getDb, usersTable } from "../db/index";
import { authHeaderFor } from "../test-helpers";

const AMAKA = "vendor-owner-amaka";
const MAMA_K = "vendor-owner-mama-k";
const PENDING = "vendor-owner-bisi";
let app: FastifyInstance;

beforeAll(async () => {
  await seedDatabase();
  await getDb().insert(usersTable).values([
    { id: MAMA_K, name: "Kemi Bello", phone: "+2348000000071", role: "vendor", status: "active", vendorId: "vendor-mama-k" },
    { id: PENDING, name: "Bisi Lawal", phone: "+2348000000072", role: "vendor", status: "active", vendorId: "vendor-bisi-bowls" },
  ]);
  app = buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const call = async (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, user?: string, payload?: object) =>
  app.inject({ method, url, ...(payload === undefined ? {} : { payload }), headers: user ? await authHeaderFor(user) : {} });

const image = { kind: "image", src: "/assets/hero-jollof.png", width: 640, height: 360, alt: "Jollof" };
const post = { caption: "Fresh jollof today", media: image, linkedOfferId: "offer-dish-jollof-chicken", status: "published" };
const feedIds = async (user?: string) => (await call("GET", "/v1/discovery/feed?mode=explore_nigeria", user)).json<{ items: FeedItem[] }>().items.map((i) => i.post.id);

describe("stored posts", () => {
  it("serves seeded kitchen posts with their existing ids and real engagement", async () => {
    const feed = (await call("GET", "/v1/discovery/feed?mode=explore_nigeria")).json<{ items: FeedItem[] }>().items;
    expect(feed.map((i) => i.post.id)).toContain("post-vendor-amaka");
    const amaka = feed.find((i) => i.post.id === "post-vendor-amaka");
    expect(amaka?.dish?.id).toBe("dish-jollof-chicken");
    expect(amaka?.post.engagement).toEqual({ likes: 0, comments: 0, saves: 0 });
    const mamaK = feed.find((i) => i.post.id === "post-vendor-mama-k");
    expect(mamaK?.post.engagement.saves).toBe(1); // seeded save by customer-teni
  });

  it("only approved vendors create posts; vendors edit and delete only their own", async () => {
    expect((await call("POST", "/v1/vendor/posts", undefined, post)).statusCode).toBe(401);
    expect((await call("POST", "/v1/vendor/posts", "customer-teni", post)).statusCode).toBe(403);
    expect((await call("POST", "/v1/vendor/posts", PENDING, post)).statusCode).toBe(403);
    expect((await call("POST", "/v1/vendor/posts", MAMA_K, post)).statusCode).toBe(400); // Amaka's offer
    expect((await call("POST", "/v1/vendor/posts", AMAKA, { ...post, media: { ...image, src: "https://evil.example.com/a.png" } })).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/posts", AMAKA, { ...post, media: { kind: "video", src: "/assets/a.mp4", width: 1, height: 1, alt: "x" } })).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/posts", AMAKA, { ...post, status: "scheduled" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/posts", AMAKA, { ...post, status: "scheduled", scheduledAt: "2020-01-01T10:00:00+01:00" })).statusCode).toBe(400);

    const created = await call("POST", "/v1/vendor/posts", AMAKA, post);
    expect(created.statusCode, created.body).toBe(201);
    const record = created.json<{ item: VendorPostRecord }>().item;
    expect(record).toMatchObject({ status: "published", hiddenByAdmin: false, post: { vendorId: "vendor-amaka", linkedOfferId: "offer-dish-jollof-chicken" } });
    expect(await feedIds()).toContain(record.post.id);

    expect((await call("PATCH", `/v1/vendor/posts/${record.post.id}`, MAMA_K, { caption: "Stolen" })).statusCode).toBe(404);
    expect((await call("DELETE", `/v1/vendor/posts/${record.post.id}`, MAMA_K)).statusCode).toBe(404);

    const draft = await call("PATCH", `/v1/vendor/posts/${record.post.id}`, AMAKA, { status: "draft", linkedOfferId: null });
    expect(draft.json<{ item: VendorPostRecord }>().item).toMatchObject({ status: "draft", post: { caption: "Fresh jollof today" } });
    expect(draft.json<{ item: VendorPostRecord }>().item.post.linkedOfferId).toBeUndefined();
    expect(await feedIds()).not.toContain(record.post.id);

    const later = new Date(Date.now() + 86_400_000).toISOString();
    const scheduled = await call("PATCH", `/v1/vendor/posts/${record.post.id}`, AMAKA, { status: "scheduled", scheduledAt: later });
    expect(scheduled.json<{ item: VendorPostRecord }>().item).toMatchObject({ status: "scheduled", scheduledAt: later });
    expect(await feedIds()).not.toContain(record.post.id);

    const own = (await call("GET", "/v1/vendor/posts", AMAKA)).json<{ items: VendorPostRecord[] }>().items.map((r) => r.post.id);
    expect(own).toEqual(expect.arrayContaining([record.post.id, "post-vendor-amaka"]));
    expect((await call("GET", "/v1/vendor/posts", MAMA_K)).json<{ items: VendorPostRecord[] }>().items.map((r) => r.post.id)).toEqual(["post-vendor-mama-k"]);

    expect((await call("DELETE", `/v1/vendor/posts/${record.post.id}`, AMAKA)).statusCode).toBe(204);
    expect((await call("DELETE", `/v1/vendor/posts/${record.post.id}`, AMAKA)).statusCode).toBe(404);
  });

  it("likes, comments and reactions are per signed-in user; only authors delete comments", async () => {
    const url = "/v1/discovery/posts/post-vendor-amaka";
    expect((await call("PUT", `${url}/like`)).statusCode).toBe(401);
    expect((await call("PUT", "/v1/discovery/posts/post-nope/like", "customer-teni")).statusCode).toBe(404);

    for (let i = 0; i < 2; i++) expect((await call("PUT", `${url}/like`, "customer-teni")).json<PostSocial>()).toMatchObject({ likes: 1, liked: true });
    expect((await call("GET", `${url}/social`, "customer-chidera")).json<PostSocial>()).toMatchObject({ likes: 1, liked: false });
    expect((await call("GET", `${url}/social`)).json<PostSocial>()).toMatchObject({ likes: 1, liked: false });

    expect((await call("POST", `${url}/comments`, "customer-teni", { body: "" })).statusCode).toBe(400);
    expect((await call("POST", `${url}/comments`, "customer-teni", { body: "x".repeat(281) })).statusCode).toBe(400);
    const commented = await call("POST", `${url}/comments`, "customer-teni", { body: "Looks great" });
    expect(commented.statusCode).toBe(201);
    const [comment] = commented.json<PostSocial>().comments;
    expect(comment).toMatchObject({ author: "Teni A.", body: "Looks great", mine: true, likes: 0, viewerReaction: null });
    expect(commented.body).not.toContain("Adebayo");

    const reacted = await call("PUT", `${url}/comments/${comment!.id}/reaction`, "customer-chidera", { reaction: "love" });
    expect(reacted.json<PostSocial>().comments[0]).toMatchObject({ loves: 1, viewerReaction: "love", mine: false });
    const switched = await call("PUT", `${url}/comments/${comment!.id}/reaction`, "customer-chidera", { reaction: "like" });
    expect(switched.json<PostSocial>().comments[0]).toMatchObject({ likes: 1, loves: 0, viewerReaction: "like" });
    expect((await call("PUT", `${url}/comments/${comment!.id}/reaction`, "customer-chidera", { reaction: "angry" })).statusCode).toBe(400);
    expect((await call("GET", `${url}/social`, "customer-teni")).json<PostSocial>().comments[0]).toMatchObject({ likes: 1, viewerReaction: null });
    const unreacted = await call("DELETE", `${url}/comments/${comment!.id}/reaction`, "customer-chidera");
    expect(unreacted.json<PostSocial>().comments[0]).toMatchObject({ likes: 0, viewerReaction: null });

    expect((await call("DELETE", `${url}/comments/${comment!.id}`, "customer-chidera")).statusCode).toBe(404);
    expect((await call("DELETE", `/v1/discovery/posts/post-vendor-mama-k/comments/${comment!.id}`, "customer-teni")).statusCode).toBe(404);
    const feed = (await call("GET", "/v1/discovery/feed?mode=explore_nigeria")).json<{ items: FeedItem[] }>().items;
    expect(feed.find((i) => i.post.id === "post-vendor-amaka")?.post.engagement).toMatchObject({ likes: 1, comments: 1 });
    expect((await call("DELETE", `${url}/comments/${comment!.id}`, "customer-teni")).json<PostSocial>()).toMatchObject({ commentsCount: 0, comments: [] });

    expect((await call("DELETE", `${url}/like`, "customer-teni")).json<PostSocial>()).toMatchObject({ likes: 0, liked: false });
  });

  it("admin hide removes a post from feed, search, saves and social; audited and idempotent", async () => {
    const target = "post-vendor-mama-k";
    expect((await call("POST", `/v1/admin/posts/${target}/hide`, "customer-teni", { reason: "Spam" })).statusCode).toBe(403);
    expect((await call("POST", `/v1/admin/posts/${target}/hide`, "admin-nneka", { reason: "" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/admin/posts/post-nope/hide", "admin-nneka", { reason: "Spam" })).statusCode).toBe(404);
    for (let i = 0; i < 2; i++) expect((await call("POST", `/v1/admin/posts/${target}/hide`, "admin-nneka", { reason: "Misleading claims" })).statusCode).toBe(204);

    expect(await feedIds()).not.toContain(target);
    const search = (await call("GET", "/v1/discovery/search?query=")).json<{ posts: { id: string }[] }>();
    expect(search.posts.map((p) => p.id)).not.toContain(target);
    expect((await call("GET", "/v1/discovery/saved-posts", "customer-teni")).json<FeedItem[]>().map((i) => i.post.id)).not.toContain(target);
    expect((await call("GET", `/v1/discovery/posts/${target}/social`)).statusCode).toBe(404);
    expect((await call("PUT", `/v1/discovery/saved-posts/${target}`, "customer-chidera")).statusCode).toBe(404);

    // The kitchen sees it flagged and cannot republish it.
    const republished = await call("PATCH", `/v1/vendor/posts/${target}`, MAMA_K, { status: "published" });
    expect(republished.json<{ item: VendorPostRecord }>().item.hiddenByAdmin).toBe(true);
    expect(await feedIds()).not.toContain(target);

    const audits = await getDb().select().from(auditLogsTable).where(eq(auditLogsTable.action, "post_hidden"));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorUserId: "admin-nneka", target: `${target}: Misleading claims` });
  });
});
