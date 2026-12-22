import { describe, expect, it, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import type { FastifyInstance } from "fastify";
import { getDb, sessionsTable, usersTable } from "./db";

async function fixtureCookie(userId: string) {
  const token = crypto.randomBytes(32).toString("hex");
  await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId, expiresAt: new Date(Date.now() + 60_000) });
  return `mealhrs_session=${token}`;
}

describe("API End-to-End Endpoint Verification", () => {
  let app: FastifyInstance;
  let customerCookie: string;
  let otherCustomerCookie: string;
  let vendorCookie: string;
  let adminCookie: string;
  let priorPaystackSecret: string | undefined;
  const checkoutPayload = () => ({ clientRequestId: crypto.randomUUID(), vendorId: "vendor-amaka", fulfillmentMode: "delivery", areaId: "area-ikotun", deliveryAddress: "12 Community Road, Ikotun, Lagos", items: [{ dishId: "dish-jollof-chicken", quantity: 2 }] });

  beforeAll(async () => {
    await seedDatabase();
    priorPaystackSecret = process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;
    await getDb().insert(usersTable).values({ id: "vendor-amaka", name: "Amaka", email: "amaka@example.com", role: "vendor", status: "active" });
    customerCookie = await fixtureCookie("customer-teni");
    otherCustomerCookie = await fixtureCookie("customer-chidera");
    vendorCookie = await fixtureCookie("vendor-amaka");
    adminCookie = await fixtureCookie("admin-nneka");
    app = buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    if (priorPaystackSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = priorPaystackSecret;
  });

  it("GET /v1/health: returns healthy service heartbeat", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/health",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("mealhrs-api");
  });

  it("GET /v1/discovery/feed: returns social reels & meals from active kitchens across modes", async () => {
    // Mode: for_you
    const resForYou = await app.inject({
      method: "GET",
      url: "/v1/discovery/feed?mode=for_you",
    });
    expect(resForYou.statusCode).toBe(200);
    const bodyForYou = JSON.parse(resForYou.body);
    expect(bodyForYou.items.length).toBeGreaterThanOrEqual(1);

    // Mode: following
    const resFollowing = await app.inject({
      method: "GET",
      url: "/v1/discovery/feed?mode=following",
    });
    expect(resFollowing.statusCode).toBe(401);

    // Mode: near_me in unsupported area
    const resNearMe = await app.inject({
      method: "GET",
      url: "/v1/discovery/feed?mode=near_me&areaId=area-ikeja",
    });
    expect(resNearMe.statusCode).toBe(200);
    expect(JSON.parse(resNearMe.body).items.length).toBe(0);
  });

  it("persists post likes, comments, and exclusive comment reactions", async () => {
    const feed = (await app.inject({ method: "GET", url: "/v1/discovery/feed?mode=explore_nigeria" })).json();
    const postId = feed.items.find((item: { vendor: { id: string } }) => item.vendor.id === "vendor-amaka")?.post.id as string;
    const path = `/v1/discovery/posts/${postId}`;
    const guest = await app.inject({ method: "GET", url: `${path}/social` });
    expect(guest.statusCode).toBe(200);
    expect(guest.json().liked).toBe(false);
    expect((await app.inject({ method: "PUT", url: `${path}/like` })).statusCode).toBe(401);
    const firstLike = await app.inject({ method: "PUT", url: `${path}/like`, headers: { cookie: customerCookie } });
    expect(firstLike.statusCode).toBe(200);
    expect(firstLike.json().liked).toBe(true);
    expect((await app.inject({ method: "PUT", url: `${path}/like`, headers: { cookie: customerCookie } })).json().likes).toBe(firstLike.json().likes);
    expect((await app.inject({ method: "GET", url: `${path}/social`, headers: { cookie: otherCustomerCookie } })).json().liked).toBe(false);
    const created = await app.inject({ method: "POST", url: `${path}/comments`, headers: { cookie: customerCookie }, payload: { body: "  Fresh lunch  " } });
    expect(created.statusCode).toBe(200);
    expect(created.json().comments[0].body).toBe("Fresh lunch");
    const refreshedFeed = (await app.inject({ method: "GET", url: "/v1/discovery/feed?mode=explore_nigeria" })).json();
    const refreshedPost = refreshedFeed.items.find((item: { post: { id: string } }) => item.post.id === postId)?.post;
    expect(refreshedPost.engagement).toMatchObject({ likes: firstLike.json().likes, comments: created.json().commentsCount });
    const search = (await app.inject({ method: "GET", url: "/v1/discovery/search?query=" })).json();
    expect(search.posts.find((post: { id: string }) => post.id === postId)?.engagement.comments).toBe(created.json().commentsCount);
    const managed = (await app.inject({ method: "GET", url: "/v1/vendor/posts", headers: { cookie: vendorCookie } })).json();
    expect(managed.items.find((item: { post: { id: string } }) => item.post.id === postId)?.post.engagement.comments).toBe(created.json().commentsCount);
    const edited = await app.inject({ method: "PATCH", url: `/v1/vendor/posts/${postId}`, headers: { cookie: vendorCookie }, payload: { caption: "Fresh food for today" } });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().item.post.engagement).toMatchObject({ likes: firstLike.json().likes, comments: created.json().commentsCount });
    const commentId = created.json().comments[0].id as string;
    const reactionUrl = `${path}/comments/${commentId}/reaction`;
    expect((await app.inject({ method: "PUT", url: reactionUrl, headers: { cookie: otherCustomerCookie }, payload: { reaction: "like" } })).json().comments[0].likes).toBe(1);
    const switched = await app.inject({ method: "PUT", url: reactionUrl, headers: { cookie: otherCustomerCookie }, payload: { reaction: "love" } });
    expect(switched.json().comments[0]).toMatchObject({ likes: 0, loves: 1, viewerReaction: "love" });
    expect((await app.inject({ method: "GET", url: `${path}/social` })).json().comments[0]).toMatchObject({ loves: 1, viewerReaction: null });
    expect((await app.inject({ method: "DELETE", url: reactionUrl, headers: { cookie: otherCustomerCookie } })).json().comments[0].loves).toBe(0);
    expect((await app.inject({ method: "DELETE", url: `${path}/like`, headers: { cookie: customerCookie } })).json().liked).toBe(false);
    expect((await app.inject({ method: "POST", url: `${path}/comments`, headers: { cookie: customerCookie }, payload: { body: " " } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: reactionUrl, headers: { cookie: customerCookie }, payload: { reaction: "angry" } })).statusCode).toBe(400);
  });

  it("GET /v1/discovery/saved-posts & followed-vendors: returns user bookmarks and kitchens", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/discovery/saved-posts" })).statusCode).toBe(401);
    const savedRes = await app.inject({
      method: "GET",
      url: "/v1/discovery/saved-posts",
      headers: { cookie: customerCookie },
    });
    expect(savedRes.statusCode).toBe(200);
    expect(JSON.parse(savedRes.body)).toEqual([]);
    const publicFeed = (await app.inject({ method: "GET", url: "/v1/discovery/feed?mode=explore_nigeria" })).json();
    const postId = publicFeed.items[0]?.post.id as string;
    expect(postId).toBeTruthy();
    expect((await app.inject({ method: "PUT", url: `/v1/discovery/saved-posts/${postId}`, headers: { cookie: customerCookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "PUT", url: `/v1/discovery/saved-posts/${postId}`, headers: { cookie: customerCookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/v1/discovery/saved-posts", headers: { cookie: customerCookie } })).json().map((item: { post: { id: string } }) => item.post.id)).toEqual([postId]);
    expect((await app.inject({ method: "DELETE", url: `/v1/discovery/saved-posts/${postId}`, headers: { cookie: customerCookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/v1/discovery/saved-posts", headers: { cookie: customerCookie } })).json()).toEqual([]);

    expect((await app.inject({ method: "GET", url: "/v1/discovery/followed-vendors" })).statusCode).toBe(401);
    const followedRes = await app.inject({
      method: "GET",
      url: "/v1/discovery/followed-vendors",
      headers: { cookie: customerCookie },
    });
    expect(followedRes.statusCode).toBe(200);
    expect(JSON.parse(followedRes.body)).toEqual([]);
  });

  it("GET /v1/discovery/search: searches across vendors and menu dishes", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/discovery/search?query=jollof",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.dishes.length).toBeGreaterThanOrEqual(1);
    expect(body.dishes[0].dish.name).toContain("Jollof");
  });

  it("GET /v1/catalog/meals: lists all meals and offers across nationwide kitchens", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/meals",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.length).toBeGreaterThanOrEqual(1);
    expect(body[0].dish).toBeDefined();
    expect(body[0].offer).toBeDefined();
  });

  it("GET /v1/catalog/vendors/:slug: returns vendor profile or 404 if not found", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/amakas-kitchen",
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.slug).toBe("amakas-kitchen");
    expect(body.verified).toBe(true);

    const notFoundRes = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/non-existent-vendor-xyz",
    });
    expect(notFoundRes.statusCode).toBe(404);
  });

  it("GET /v1/catalog/vendors/:vendorId/menu & meal-drops: returns vendor's specific catalog", async () => {
    const menuRes = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/vendor-amaka/menu",
    });
    expect(menuRes.statusCode).toBe(200);
    const menu = JSON.parse(menuRes.body);
    expect(menu.length).toBeGreaterThanOrEqual(1);

    const dropsRes = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/vendor-amaka/meal-drops",
    });
    expect(dropsRes.statusCode).toBe(200);
    const drops = JSON.parse(dropsRes.body);
    expect(drops.length).toBeGreaterThanOrEqual(1);
  });

  it("GET /v1/catalog/dishes/:dishId: returns dish details or 404", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/dishes/dish-jollof-chicken",
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.dish.name).toContain("Jollof");

    const notFound = await app.inject({
      method: "GET",
      url: "/v1/catalog/dishes/dish-non-existent",
    });
    expect(notFound.statusCode).toBe(404);
  });

  it("GET /v1/catalog/offers/:offerId: returns offer or 404", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/offers/offer-dish-jollof-chicken",
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.dishId).toBe("dish-jollof-chicken");

    const notFound = await app.inject({
      method: "GET",
      url: "/v1/catalog/offers/offer-unknown-id",
    });
    expect(notFound.statusCode).toBe(404);
  });

  it("GET /v1/catalog/meal-drops/:mealDropId: returns meal drop details or 404", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/meal-drops/drop-amaka-sunday",
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.mealDrop.name).toContain("Sunday");
    expect(body.dishes.length).toBeGreaterThanOrEqual(1);

    const notFound = await app.inject({
      method: "GET",
      url: "/v1/catalog/meal-drops/drop-unknown",
    });
    expect(notFound.statusCode).toBe(404);
  });

  it("GET /v1/delivery/areas: returns nationwide active coverage hubs", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/delivery/areas",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.length).toBeGreaterThanOrEqual(6);

    const states = new Set(body.map((h: any) => h.state));
    expect(states.has("Lagos")).toBe(true);
    expect(states.has("Abuja (FCT)")).toBe(true);
  });

  it("GET /v1/delivery/eligibility: returns accurate delivery fee and coverage estimate", async () => {
    // 1. Explicitly eligible zone
    const resEligible = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=area-ikotun",
    });
    expect(resEligible.statusCode).toBe(200);
    const bodyEligible = JSON.parse(resEligible.body);
    expect(bodyEligible.status).toBe("eligible");
    expect(bodyEligible.deliveryFee.amount).toBe(800);
    expect(bodyEligible.estimate).toBe("30–45 min");

    // 2. Pickup only vendor
    const resPickup = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-butter-crumb&areaId=area-surulere",
    });
    expect(resPickup.statusCode).toBe(200);
    expect(JSON.parse(resPickup.body).status).toBe("pickup_only");

    // 3. Outside coverage area
    const resOutside = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=area-ikeja",
    });
    expect(resOutside.statusCode).toBe(200);
    expect(JSON.parse(resOutside.body).status).toBe("outside_area");

    // A nearby area must not inherit a fabricated default delivery rule.
    const resUnconfigured = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=area-surulere",
    });
    expect(JSON.parse(resUnconfigured.body).status).toBe("outside_area");
  });

  it("persists a customer follow and filters the Following feed", async () => {
    const base = "/v1/discovery/followed-vendors";
    expect((await app.inject({ method: "GET", url: base })).statusCode).toBe(401);
    const headers = { cookie: customerCookie };
    expect(JSON.parse((await app.inject({ method: "GET", url: base, headers })).body)).toEqual([]);
    expect((await app.inject({ method: "PUT", url: `${base}/vendor-amaka`, headers })).statusCode).toBe(200);
    expect((await app.inject({ method: "PUT", url: `${base}/vendor-amaka`, headers })).statusCode).toBe(200);
    expect(JSON.parse((await app.inject({ method: "GET", url: base, headers })).body).map((vendor: { id: string }) => vendor.id)).toEqual(["vendor-amaka"]);
    const feed = JSON.parse((await app.inject({ method: "GET", url: "/v1/discovery/feed?mode=following", headers })).body);
    expect(feed.items.length).toBeGreaterThan(0);
    expect(feed.items.every((item: { vendor: { id: string } }) => item.vendor.id === "vendor-amaka")).toBe(true);
    expect((await app.inject({ method: "DELETE", url: `${base}/vendor-amaka`, headers })).statusCode).toBe(200);
    expect(JSON.parse((await app.inject({ method: "GET", url: base, headers })).body)).toEqual([]);
    expect((await app.inject({ method: "PUT", url: `${base}/vendor-butter-crumb`, headers: { cookie: vendorCookie } })).statusCode).toBe(200);
    expect(JSON.parse((await app.inject({ method: "GET", url: base, headers: { cookie: vendorCookie } })).body).map((vendor: { id: string }) => vendor.id)).toEqual(["vendor-butter-crumb"]);
  });

  it("GET /v1/cart: returns customer active cart", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/cart" })).statusCode).toBe(401);
    const res = await app.inject({
      method: "GET",
      url: "/v1/cart",
      headers: { cookie: customerCookie },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.vendorId).toBe("vendor-amaka");
    expect(body.items).toEqual([]);
  });

  it("GET /v1/account/profile & addresses: returns authenticated customer dossier", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/account/profile" })).statusCode).toBe(401);
    const profileRes = await app.inject({
      method: "GET",
      url: "/v1/account/profile",
      headers: { cookie: customerCookie },
    });
    expect(profileRes.statusCode).toBe(200);
    const profile = JSON.parse(profileRes.body);
    expect(profile.name).toBe("Teni Adebayo");

    const addressRes = await app.inject({
      method: "GET",
      url: "/v1/account/addresses",
      headers: { cookie: customerCookie },
    });
    expect(addressRes.statusCode).toBe(200);
    const addresses = JSON.parse(addressRes.body);
    expect(addresses).toEqual([]);
    const otherProfile = await app.inject({ method: "GET", url: "/v1/account/profile", headers: { cookie: otherCustomerCookie } });
    expect(otherProfile.statusCode).toBe(200);
    expect(otherProfile.json().id).toBe("customer-chidera");
  });

  it("POST /v1/orders/checkout: writes order to database and returns order confirmation", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/orders/checkout", payload: {} })).statusCode).toBe(401);
    const res = await app.inject({
      method: "POST",
      url: "/v1/orders/checkout",
      headers: { cookie: customerCookie },
      payload: { ...checkoutPayload(), vendorName: "Tampered Kitchen", totalNgn: 1 },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.order.reference).toMatch(/^MH-[A-F0-9]{16}$/);
    expect(body.order.paymentStatus).toBe("pending");
    expect(body.order.vendorName).toBe("Amaka's Kitchen");
    expect(body.order.total.amount).toBeGreaterThan(1);

    // Verify it persists by querying orders list
    const listRes = await app.inject({
      method: "GET",
      url: "/v1/orders",
      headers: { cookie: customerCookie },
    });
    const list = JSON.parse(listRes.body);
    const created = list.find((o: any) => o.reference === body.order.reference);
    expect(created).toBeDefined();
    expect(created.vendorName).toBe("Amaka's Kitchen");
    const otherOrders = await app.inject({ method: "GET", url: "/v1/orders", headers: { cookie: otherCustomerCookie } });
    expect(otherOrders.json().some((order: { id: string }) => order.id === body.order.id)).toBe(false);

    // Query single order by ID
    const singleRes = await app.inject({
      method: "GET",
      url: `/v1/orders/${body.order.id}`,
      headers: { cookie: customerCookie },
    });
    expect(singleRes.statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/v1/orders/${body.order.id}`, headers: { cookie: otherCustomerCookie } })).statusCode).toBe(404);

    // 404 for unknown order
    const notFoundRes = await app.inject({
      method: "GET",
      url: "/v1/orders/order-non-existent-999",
      headers: { cookie: customerCookie },
    });
    expect(notFoundRes.statusCode).toBe(404);
  });

  it("payment initialization is unavailable without a Paystack secret", async () => {
    const checkout = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customerCookie }, payload: checkoutPayload() });
    expect(checkout.statusCode).toBe(201);
    const orderId = checkout.json().order.id;
    const initialize = await app.inject({ method: "POST", url: "/v1/payments/paystack/initialize", headers: { cookie: customerCookie }, payload: { orderId, email: "teni@example.com", amountNgn: checkout.json().order.total.amount } });
    expect(initialize.statusCode).toBe(503);
    const verify = await app.inject({ method: "GET", url: `/v1/payments/paystack/verify/${orderId}`, headers: { cookie: customerCookie } });
    expect(verify.statusCode).toBe(503);
    const webhook = await app.inject({ method: "POST", url: "/v1/payments/paystack/webhook", payload: { event: "charge.success" } });
    expect(webhook.statusCode).toBe(503);
    const order = await app.inject({ method: "GET", url: `/v1/orders/${orderId}`, headers: { cookie: customerCookie } });
    expect(order.json().paymentStatus).toBe("pending");
  });

  it("returns the same order for a retried request and rejects request ID reuse", async () => {
    const payload = checkoutPayload();
    const first = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customerCookie }, payload });
    expect(first.statusCode).toBe(201);
    const retry = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customerCookie }, payload });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().order.id).toBe(first.json().order.id);
    const changed = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customerCookie }, payload: { ...payload, items: [{ dishId: "dish-jollof-chicken", quantity: 1 }] } });
    expect(changed.statusCode).toBe(409);
    const anotherCustomer = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: otherCustomerCookie }, payload });
    expect(anotherCustomer.statusCode).toBe(409);
  });

  it("keeps unpaid checkout out of vendor operational orders", async () => {
    const before = await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: vendorCookie } });
    expect(before.statusCode).toBe(200);
    const priorOpen = before.json().overview.openImmediateOrders;
    const checkout = await app.inject({ method: "POST", url: "/v1/orders/checkout", headers: { cookie: customerCookie }, payload: checkoutPayload() });
    expect(checkout.statusCode).toBe(201);
    expect(checkout.json().order.paymentStatus).toBe("pending");
    const after = await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: vendorCookie } });
    expect(after.statusCode).toBe(200);
    expect(after.json().immediateOrders.some((order: { id: string }) => order.id === checkout.json().order.id)).toBe(false);
    expect(after.json().overview.openImmediateOrders).toBe(priorOpen);
  });
  it("POST /v1/admin/killswitch & GET: triggers emergency platform freeze and blocks checkout", async () => {
    // 1. Initial state
    const initialGet = await app.inject({
      method: "GET",
      url: "/v1/admin/killswitch",
      headers: { cookie: adminCookie },
    });
    expect(initialGet.statusCode).toBe(200);

    // 2. Activate killswitch
    const freezeRes = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: { cookie: adminCookie },
      payload: {
        enabled: true,
        reason: "Suspected abnormal settlement traffic",
        adminId: "super_admin_nneka",
      },
    });
    expect(freezeRes.statusCode).toBe(200);
    const freezeBody = JSON.parse(freezeRes.body);
    expect(freezeBody.killswitchActive).toBe(true);

    // 3. Attempt checkout while killswitch is active -> must fail with 503
    const blockedCheckoutRes = await app.inject({
      method: "POST",
      url: "/v1/orders/checkout",
      headers: { cookie: customerCookie },
      payload: checkoutPayload(),
    });
    expect(blockedCheckoutRes.statusCode).toBe(503);
    const blockedBody = JSON.parse(blockedCheckoutRes.body);
    expect(blockedBody.error.code).toBe("checkout_unavailable");

    // 4. Lift killswitch
    const unfreezeRes = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: { cookie: adminCookie },
      payload: {
        enabled: false,
        reason: "Platform audit complete, normal operations restored",
        adminId: "super_admin_nneka",
      },
    });
    expect(unfreezeRes.statusCode).toBe(200);
    expect(JSON.parse(unfreezeRes.body).killswitchActive).toBe(false);

    // 5. Checkout now succeeds
    const allowedCheckoutRes = await app.inject({
      method: "POST",
      url: "/v1/orders/checkout",
      headers: { cookie: customerCookie },
      payload: checkoutPayload(),
    });
    expect(allowedCheckoutRes.statusCode).toBe(201);
  });

  it("GET /v1/vendor/dashboard: returns active vendor operations and orders", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dashboard" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/vendor/dashboard", headers: { cookie: customerCookie } })).statusCode).toBe(403);
    const res = await app.inject({
      method: "GET",
      url: "/v1/vendor/dashboard",
      headers: { cookie: vendorCookie },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.vendor.name).toBe("Amaka's Kitchen");
    expect(body.onboarding.status).toBe("ready");
    expect(body.verification.status).toBe("approved");
    expect(body.menu.length).toBeGreaterThanOrEqual(1);
  });

  it("GET /v1/admin/dashboard: returns commercial pulse and nationwide directory", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/admin/dashboard" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/admin/dashboard", headers: { cookie: customerCookie } })).statusCode).toBe(403);
    const res = await app.inject({
      method: "GET",
      url: "/v1/admin/dashboard",
      headers: { cookie: adminCookie },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.access.name).toBe("Nneka Okafor");
    expect(body.coverage.length).toBeGreaterThanOrEqual(6);
    expect(body.auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(body.vendors.length).toBeGreaterThanOrEqual(6);
  });
});
