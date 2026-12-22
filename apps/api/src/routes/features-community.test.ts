import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { loadEnv } from "../env";
import type { AdminSupportCase, PublicReview, SupportCase, VendorReviewsResponse } from "@mealhrs/contracts";
import type { CustomerAddress, CustomerProfile } from "@mealhrs/domain";
import { authHeaderFor } from "../test-helpers";
import { one } from "../services/errors";
import { addressesTable, getDb, ordersTable, refundsTable, sessionsTable, vendorsTable } from "../db/index";
import { publicAuthorName } from "../services/reviews";

type Body = Record<string, unknown>;
type CaseResponse = { case: SupportCase };
type FeedPage = { items: { vendor: { id: string }; post: { id: string } }[] };

const ORIGINAL_ENV = { ...process.env };
let app: FastifyInstance;

beforeAll(async () => {
  Object.assign(process.env, { PAYMENTS_MODE: "simulator" });
  loadEnv();
  await seedDatabase();
  app = buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  process.env = ORIGINAL_ENV;
  loadEnv();
});

const db = () => getDb();
const call = async (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, user?: string, payload?: object) =>
  app.inject({ method, url, ...(payload === undefined ? {} : { payload }), headers: user ? await authHeaderFor(user) : {} });
const vendorRow = async (id: string) => (await db().select().from(vendorsTable).where(eq(vendorsTable.id, id)))[0] as typeof vendorsTable.$inferSelect;

describe("reviews (EG-6)", () => {
  it("formats author names without surnames", () => {
    expect(publicAuthorName("Teni Adebayo")).toBe("Teni A.");
    expect(publicAuthorName("Madonna")).toBe("Madonna");
  });

  it("lists visible reviews with a computed average, never invented", async () => {
    const res = await call("GET", "/v1/catalog/vendors/vendor-amaka/reviews");
    expect(res.json()).toMatchObject({ count: 2, average: 4.5 });
    expect(res.json<VendorReviewsResponse>().items[0]).toMatchObject({ authorName: "Chidera O.", rating: 4 });
    expect(res.body).not.toContain("Okafor");
    expect((await vendorRow("vendor-amaka")).rating).toBe("4.5");
    expect((await vendorRow("vendor-royal-suya")).rating).toBeNull(); // no reviews → unrated
    expect((await call("GET", "/v1/catalog/vendors/vendor-bisi-bowls/reviews")).statusCode).toBe(404); // not approved
  });

  it("allows only the order's customer, only after completion, once", async () => {
    const body = { rating: 5, comment: "Lovely crust." };
    expect((await call("POST", "/v1/orders/order-mh-20473/review", undefined, body)).statusCode).toBe(401);
    expect((await call("POST", "/v1/orders/order-mh-20473/review", "customer-chidera", body)).statusCode).toBe(404); // not theirs
    expect((await call("POST", "/v1/orders/order-mh-20481/review", "customer-teni", body)).statusCode).toBe(409); // still preparing
    expect((await call("POST", "/v1/orders/order-mh-20473/review", "customer-teni", { rating: 6, comment: "" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/orders/order-mh-20473/review", "customer-teni", { rating: 5, comment: "x".repeat(1001) })).statusCode).toBe(400);

    const created = await call("POST", "/v1/orders/order-mh-20473/review", "customer-teni", body);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json<{ review: PublicReview }>().review).toMatchObject({ authorName: "Teni A.", rating: 5, comment: "Lovely crust." });
    expect((await call("POST", "/v1/orders/order-mh-20473/review", "customer-teni", body)).statusCode).toBe(409);
    expect(await vendorRow("vendor-butter-crumb")).toMatchObject({ rating: "5.0", reviewCount: 1 });
  });

  it("admin can hide a review; the rating is recomputed from visible reviews", async () => {
    expect((await call("POST", "/v1/admin/reviews/review-seed-1/hide", "customer-teni", { reason: "spam" })).statusCode).toBe(403);
    expect((await call("POST", "/v1/admin/reviews/review-seed-1/hide", "admin-nneka", { reason: "" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/admin/reviews/review-nope/hide", "admin-nneka", { reason: "Off-topic" })).statusCode).toBe(404);
    expect((await call("POST", "/v1/admin/reviews/review-seed-1/hide", "admin-nneka", { reason: "Off-topic" })).statusCode).toBe(204);
    expect((await call("POST", "/v1/admin/reviews/review-seed-1/hide", "admin-nneka", { reason: "Off-topic" })).statusCode).toBe(204);
    const res = (await call("GET", "/v1/catalog/vendors/vendor-amaka/reviews")).json<VendorReviewsResponse>();
    expect(res).toMatchObject({ count: 1, average: 4 });
    expect(res.items.map((r) => r.id)).not.toContain("review-seed-1");
    expect(await vendorRow("vendor-amaka")).toMatchObject({ rating: "4.0", reviewCount: 1 });
    expect((await call("GET", "/v1/catalog/vendors/amakas-kitchen")).json()).toMatchObject({ rating: 4, reviewCount: 1 });
  });
});

describe("support cases (EG-6)", () => {
  it("validates and scopes cases to the signed-in customer", async () => {
    expect((await call("POST", "/v1/support/cases", undefined, { category: "other", message: "Hello there team" })).statusCode).toBe(401);
    expect((await call("POST", "/v1/support/cases", "customer-teni", { category: "other", message: "short" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/support/cases", "customer-teni", { category: "refund", message: "Hello there team" })).statusCode).toBe(400);
    const notMine = await call("POST", "/v1/support/cases", "customer-teni", { orderId: "order-mh-20482", category: "order_issue", message: "This is not my order at all." });
    expect(notMine.statusCode).toBe(404);
    const mine = await call("GET", "/v1/support/cases", "customer-teni");
    expect(mine.json<{ items: SupportCase[] }>().items).toEqual([]); // the seeded case belongs to Chidera
    expect((await call("GET", "/v1/admin/support/cases", "customer-teni")).statusCode).toBe(403);
  });

  it("admin resolves with a refund through the refund service, idempotently", async () => {
    const created = await call("POST", "/v1/support/cases", "customer-teni", {
      orderId: "order-mh-20481",
      category: "order_issue",
      message: "One of the two jollof packs was missing.",
    });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json<CaseResponse>().case.id;
    expect(created.json<CaseResponse>().case).toMatchObject({ orderReference: "MH-20481", status: "open", resolution: null });

    const list = await call("GET", "/v1/admin/support/cases", "admin-nneka");
    expect(list.json<{ items: AdminSupportCase[] }>().items.find((c) => c.id === id)).toMatchObject({ customerName: "Teni Adebayo" });

    const resolve = (body: Body, user = "admin-nneka") => call("POST", `/v1/admin/support/cases/${id}/resolve`, user, body);
    const key = randomUUID();
    expect((await resolve({ resolution: "refund_partial", note: "Missing pack", idempotencyKey: key })).statusCode).toBe(400);
    expect((await resolve({ resolution: "refund_full", amountKobo: 100, note: "Missing pack", idempotencyKey: key })).statusCode).toBe(400);
    expect((await resolve({ resolution: "no_refund", note: "Missing pack", idempotencyKey: key }, "vendor-owner-amaka")).statusCode).toBe(403);
    expect((await resolve({ resolution: "refund_partial", amountKobo: 99_000_000, note: "Too much", idempotencyKey: key })).statusCode).toBe(409);

    const ok = await resolve({ resolution: "refund_partial", amountKobo: 450_000, note: "Refunding the missing pack.", idempotencyKey: key });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<CaseResponse>().case).toMatchObject({ status: "resolved", resolution: "refund_partial" });
    expect((await resolve({ resolution: "refund_partial", amountKobo: 450_000, note: "Refunding the missing pack.", idempotencyKey: key })).json<CaseResponse>().case.id).toBe(id);
    expect((await resolve({ resolution: "no_refund", note: "Again", idempotencyKey: randomUUID() })).statusCode).toBe(409);

    const refunds = await db().select().from(refundsTable).where(eq(refundsTable.orderId, "order-mh-20481"));
    expect(refunds.map((r) => r.amountKobo)).toEqual([450_000]);
    expect(one(refunds).id).toBe(ok.json<CaseResponse>().case.refundId);
    expect((await call("GET", "/v1/support/cases", "customer-teni")).json<{ items: SupportCase[] }>().items[0]).toMatchObject({ id, status: "resolved" });
  });

  it("no_refund on a case without an order; refunds need an order", async () => {
    const created = await call("POST", "/v1/support/cases", "customer-teni", { category: "account", message: "Please update my phone number." });
    const id = created.json<CaseResponse>().case.id;
    const refund = await call("POST", `/v1/admin/support/cases/${id}/resolve`, "admin-nneka", { resolution: "refund_full", note: "n/a", idempotencyKey: randomUUID() });
    expect(refund.statusCode).toBe(409);
    const ok = await call("POST", `/v1/admin/support/cases/${id}/resolve`, "admin-nneka", { resolution: "no_refund", note: "Explained the OTP flow.", idempotencyKey: randomUUID() });
    expect(ok.json<CaseResponse>().case).toMatchObject({ resolution: "no_refund", refundId: null });
  });
});

describe("account (EG-7)", () => {
  it("edits name/email with validation and uniqueness", async () => {
    expect((await call("PATCH", "/v1/account/profile", undefined, { name: "Teni" })).statusCode).toBe(401);
    expect((await call("PATCH", "/v1/account/profile", "customer-teni", {})).statusCode).toBe(400);
    expect((await call("PATCH", "/v1/account/profile", "customer-teni", { email: "not-an-email" })).statusCode).toBe(400);
    expect((await call("PATCH", "/v1/account/profile", "customer-teni", { email: "chidera@example.com" })).statusCode).toBe(409);
    const ok = await call("PATCH", "/v1/account/profile", "customer-teni", { name: "Teni A. Adebayo", email: null });
    expect(ok.json()).toMatchObject({ id: "customer-teni", name: "Teni A. Adebayo", email: null });
  });

  it("sets a default address only on the caller's own addresses", async () => {
    const add = async (user: string, label: string) =>
      (await call("POST", "/v1/account/addresses", user, { label, line1: "12 Test Road, Ikotun", areaId: "area-ikotun", areaName: "Ikotun" })).json<CustomerAddress>().id;
    const home = await add("customer-teni", "Home");
    const work = await add("customer-teni", "Work");
    const theirs = await add("customer-chidera", "Home");
    expect((await call("PATCH", `/v1/account/addresses/${theirs}`, "customer-teni", { isDefault: true })).statusCode).toBe(404);
    expect((await call("PATCH", `/v1/account/addresses/${work}`, "customer-teni", { isDefault: false })).statusCode).toBe(400);
    const res = await call("PATCH", `/v1/account/addresses/${work}`, "customer-teni", { isDefault: true });
    expect(res.json()).toMatchObject({ id: work, isDefault: true });
    const rows = await db().select().from(addressesTable).where(eq(addressesTable.userId, "customer-teni"));
    expect(rows.filter((r) => r.isDefault).map((r) => r.id)).toEqual([work]);
    expect(rows.some((r) => r.id === home)).toBe(true);
    expect((await call("GET", "/v1/account/profile", "customer-teni")).json<CustomerProfile>().defaultAddressId).toBe(work);
  });
});

describe("saves and follows (EG-7)", () => {
  it("is signed-in only, idempotent, and drives the following feed", async () => {
    expect((await call("PUT", "/v1/discovery/follows/vendor-royal-suya")).statusCode).toBe(401);
    expect((await call("PUT", "/v1/discovery/follows/vendor-bisi-bowls", "customer-chidera")).statusCode).toBe(404); // not public
    expect((await call("PUT", "/v1/discovery/saved-posts/post-vendor-nope", "customer-chidera")).statusCode).toBe(404);
    expect((await call("PUT", "/v1/discovery/saved-posts/random", "customer-chidera")).statusCode).toBe(404);

    for (let i = 0; i < 2; i++) {
      expect((await call("PUT", "/v1/discovery/follows/vendor-royal-suya", "customer-chidera")).statusCode).toBe(204);
      expect((await call("PUT", "/v1/discovery/saved-posts/post-vendor-amaka", "customer-chidera")).statusCode).toBe(204);
    }
    const feed = await call("GET", "/v1/discovery/feed?mode=following", "customer-chidera");
    expect(feed.json<FeedPage>().items.map((i) => i.vendor.id)).toEqual(["vendor-royal-suya"]);
    expect((await call("GET", "/v1/discovery/feed?mode=following")).json<FeedPage>().items).toEqual([]);
    expect((await call("GET", "/v1/discovery/saved-posts", "customer-chidera")).json<FeedPage["items"]>().map((i) => i.post.id)).toEqual(["post-vendor-amaka"]);

    expect((await call("DELETE", "/v1/discovery/follows/vendor-royal-suya", "customer-chidera")).statusCode).toBe(204);
    expect((await call("DELETE", "/v1/discovery/follows/vendor-royal-suya", "customer-chidera")).statusCode).toBe(204);
    expect((await call("DELETE", "/v1/discovery/saved-posts/post-vendor-amaka", "customer-chidera")).statusCode).toBe(204);
    expect((await call("GET", "/v1/discovery/followed-vendors", "customer-chidera")).json()).toEqual([]);
    expect((await call("GET", "/v1/discovery/saved-posts", "customer-chidera")).json()).toEqual([]);
  });
});

describe("admin user restriction", () => {
  it("restricting revokes every session; reactivating allows a new sign-in", async () => {
    const headers = await authHeaderFor("customer-chidera");
    expect((await app.inject({ method: "GET", url: "/v1/auth/me", headers })).statusCode).toBe(200);
    const body = { status: "restricted", reason: "Repeated chargebacks" };
    expect((await call("POST", "/v1/admin/users/customer-chidera/status", "customer-teni", body)).statusCode).toBe(403);
    expect((await call("POST", "/v1/admin/users/admin-nneka/status", "admin-nneka", body)).statusCode).toBe(403);
    expect((await call("POST", "/v1/admin/users/nobody/status", "admin-nneka", body)).statusCode).toBe(404);
    expect((await call("POST", "/v1/admin/users/customer-chidera/status", "admin-nneka", { status: "banned", reason: "x y z" })).statusCode).toBe(400);

    const res = await call("POST", "/v1/admin/users/customer-chidera/status", "admin-nneka", body);
    expect(res.json()).toEqual({ id: "customer-chidera", status: "restricted" });
    expect(await db().select().from(sessionsTable).where(eq(sessionsTable.userId, "customer-chidera"))).toHaveLength(0);
    expect((await app.inject({ method: "GET", url: "/v1/auth/me", headers })).statusCode).toBe(401);

    await call("POST", "/v1/admin/users/customer-chidera/status", "admin-nneka", { status: "active", reason: "Resolved with the bank" });
    expect((await call("GET", "/v1/auth/me", "customer-chidera")).statusCode).toBe(200);
    // Unchanged orders: restriction does not touch order data.
    expect(await db().select().from(ordersTable).where(eq(ordersTable.customerId, "customer-chidera"))).not.toHaveLength(0);
  });
});
