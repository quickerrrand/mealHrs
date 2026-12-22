import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import type { FastifyInstance } from "fastify";
import type { PlatformStatus } from "@mealhrs/contracts";
import type { AdminDashboardSnapshot, Cart, CustomerAddress, CustomerProfile, DeliveryEligibility, Dish, MealDrop, MenuOffer, Vendor } from "@mealhrs/domain";
import { authHeaderFor, present } from "./test-helpers";

type Items = { items: unknown[] };

describe("API End-to-End Endpoint Verification", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await seedDatabase();
    app = buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /v1/health: returns healthy service heartbeat", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/health",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ status: string; service: string }>();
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
    const bodyForYou = resForYou.json<Items>();
    expect(bodyForYou.items.length).toBeGreaterThanOrEqual(1);

    // Mode: following
    const resFollowing = await app.inject({
      method: "GET",
      url: "/v1/discovery/feed?mode=following",
    });
    expect(resFollowing.statusCode).toBe(200);
    const bodyFollowing = resFollowing.json<Items>();
    expect(bodyFollowing.items.length).toBeLessThanOrEqual(2);

    // Mode: near_me in unsupported area
    const resNearMe = await app.inject({
      method: "GET",
      url: "/v1/discovery/feed?mode=near_me&areaId=area-ikeja",
    });
    expect(resNearMe.statusCode).toBe(200);
    expect(resNearMe.json<Items>().items.length).toBe(0);
  });

  it("GET /v1/discovery/saved-posts & followed-vendors: only the signed-in user's own saves/follows", async () => {
    for (const url of ["/v1/discovery/saved-posts", "/v1/discovery/followed-vendors"]) {
      const anon = await app.inject({ method: "GET", url });
      expect(anon.statusCode).toBe(200);
      expect(anon.json()).toEqual([]);
      const other = await app.inject({ method: "GET", url, headers: await authHeaderFor("customer-chidera") });
      expect(other.json()).toEqual([]);
    }
    const teni = await authHeaderFor("customer-teni");
    const saved = await app.inject({ method: "GET", url: "/v1/discovery/saved-posts", headers: teni });
    expect(saved.json<{ post: { id: string } }[]>().map((item) => item.post.id)).toEqual(["post-vendor-mama-k"]);
    const followed = await app.inject({ method: "GET", url: "/v1/discovery/followed-vendors", headers: teni });
    expect(followed.json<Vendor[]>().map((v) => v.id)).toEqual(["vendor-amaka"]);
  });

  it("GET /v1/discovery/search: searches across vendors and menu dishes", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/discovery/search?query=jollof",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ dishes: { dish: Dish }[] }>();
    expect(body.dishes.length).toBeGreaterThanOrEqual(1);
    expect(body.dishes[0]?.dish.name).toContain("Jollof");
  });

  it("GET /v1/catalog/meals: lists all meals and offers across nationwide kitchens", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/meals",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ dish: Dish; offer: MenuOffer }[]>();
    expect(body.length).toBeGreaterThanOrEqual(1);
    expect(body[0]?.dish).toBeDefined();
    expect(body[0]?.offer).toBeDefined();
  });

  it("GET /v1/catalog/vendors/:slug: returns vendor profile or 404 if not found", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/amakas-kitchen",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<Vendor>();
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
    const menu = menuRes.json<{ dish: Dish; offer: MenuOffer }[]>();
    expect(menu.length).toBeGreaterThanOrEqual(1);

    const dropsRes = await app.inject({
      method: "GET",
      url: "/v1/catalog/vendors/vendor-amaka/meal-drops",
    });
    expect(dropsRes.statusCode).toBe(200);
    const drops = dropsRes.json<MealDrop[]>();
    expect(drops.length).toBeGreaterThanOrEqual(1);
  });

  it("GET /v1/catalog/dishes/:dishId: returns dish details or 404", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/catalog/dishes/dish-jollof-chicken",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ dish: Dish }>();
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
    const body = res.json<MenuOffer>();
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
    const body = res.json<{ mealDrop: MealDrop; dishes: Dish[] }>();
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
    const body = res.json<{ state: string }[]>();
    expect(body.length).toBeGreaterThanOrEqual(6);

    const states = new Set(body.map((h) => h.state));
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
    expect(resEligible.json<DeliveryEligibility>()).toMatchObject({ status: "eligible", deliveryFee: { amount: 800 }, estimate: "30–45 min" });

    // 2. Pickup only vendor
    const resPickup = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-butter-crumb&areaId=area-surulere",
    });
    expect(resPickup.statusCode).toBe(200);
    expect(resPickup.json<DeliveryEligibility>().status).toBe("pickup_only");

    // 3. Outside coverage area
    const resOutside = await app.inject({
      method: "GET",
      url: "/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=area-ikeja",
    });
    expect(resOutside.statusCode).toBe(200);
    expect(resOutside.json<DeliveryEligibility>().status).toBe("outside_area");
  });

  it("GET /v1/cart: returns customer active cart", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/cart",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<Cart>();
    expect(body.vendorId).toBe("vendor-amaka");
    expect(body.items.length).toBeGreaterThanOrEqual(1);
  });

  it("GET /v1/account/profile & addresses: requires a session and returns the signed-in user's own data", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/account/profile" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/account/addresses" })).statusCode).toBe(401);

    const teni = await authHeaderFor("customer-teni");
    const profileRes = await app.inject({ method: "GET", url: "/v1/account/profile", headers: teni });
    expect(profileRes.statusCode).toBe(200);
    expect(profileRes.json<CustomerProfile>().name).toBe("Teni Adebayo");
    expect(profileRes.json<CustomerProfile>().defaultAddressId).toBeNull(); // no address yet: null, not ""

    const created = await app.inject({
      method: "POST",
      url: "/v1/account/addresses",
      headers: teni,
      payload: { label: "Home", line1: "12 Community Road", areaId: "area-ikotun", areaName: "Ikotun" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json<CustomerAddress>().isDefault).toBe(true);

    const addressRes = await app.inject({ method: "GET", url: "/v1/account/addresses", headers: teni });
    expect(addressRes.json()).toHaveLength(1);

    // Another customer cannot see or delete it.
    const chidera = await authHeaderFor("customer-chidera");
    expect((await app.inject({ method: "GET", url: "/v1/account/addresses", headers: chidera })).json()).toEqual([]);
    const id = created.json<CustomerAddress>().id;
    expect((await app.inject({ method: "DELETE", url: `/v1/account/addresses/${id}`, headers: chidera })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/v1/account/addresses/${id}`, headers: teni })).statusCode).toBe(204);
  });

  it("POST /v1/admin/killswitch & GET: admin-only, persisted, actor from the session", async () => {
    const admin = await authHeaderFor("admin-nneka");
    expect((await app.inject({ method: "GET", url: "/v1/admin/killswitch" })).statusCode).toBe(401);
    const asCustomer = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: await authHeaderFor("customer-teni"),
      payload: { enabled: true, reason: "not allowed" },
    });
    expect(asCustomer.statusCode).toBe(403);

    const freezeRes = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: admin,
      payload: { enabled: true, reason: "Suspected abnormal settlement traffic", adminId: "forged" },
    });
    expect(freezeRes.statusCode).toBe(200);
    expect(freezeRes.json()).toMatchObject({ checkoutFrozen: true, reason: "Suspected abnormal settlement traffic" });
    expect((await app.inject({ method: "GET", url: "/v1/platform/status" })).json<PlatformStatus>().checkoutFrozen).toBe(true);

    const unfreezeRes = await app.inject({
      method: "POST",
      url: "/v1/admin/killswitch",
      headers: admin,
      payload: { enabled: false, reason: "Platform audit complete" },
    });
    expect(unfreezeRes.json()).toMatchObject({ checkoutFrozen: false, reason: null });
  });

  it("GET /v1/admin/dashboard: admin-only snapshot with masked PII and no invented figures", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/admin/dashboard" })).statusCode).toBe(401);
    const asVendor = await app.inject({ method: "GET", url: "/v1/admin/dashboard", headers: await authHeaderFor("vendor-owner-amaka") });
    expect(asVendor.statusCode).toBe(403);

    const res = await app.inject({ method: "GET", url: "/v1/admin/dashboard", headers: await authHeaderFor("admin-nneka") });
    expect(res.statusCode).toBe(200);
    const body = res.json<AdminDashboardSnapshot>();
    expect(body.access.name).toBe("Nneka Okafor");
    expect(body.deliveryZones.length).toBeGreaterThanOrEqual(6);
    expect(body.auditLog.length).toBeGreaterThanOrEqual(1);
    expect(body.vendors.length).toBeGreaterThanOrEqual(6);

    const compliance = present(present(body.vendors.find((v) => v.vendor.id === "vendor-amaka")).compliance);
    expect(compliance.accountNumber).toBe("••••6789");
    expect(compliance.foodSafetyCertified).toBe(false);
    expect(compliance.hygieneCertNumber).toBeNull();
    const raw = res.body;
    for (const leaked of ["0123456789", "+2348000000001", "teni@example.com", "LSMOH-EHO-1020", "+234 803 219 4481"]) {
      expect(raw).not.toContain(leaked);
    }
    expect(body.settings).not.toHaveProperty("instantSettlement");
    expect(body.finance).not.toHaveProperty("pendingEscrowNgn");
    expect(body.flags).toMatchObject({ payouts: false, restrictedGoods: false });
    expect(body.settings.supportEmail).toBeNull(); // unknown, not ""
    // Two seeded paid orders: ₦10,100 + ₦6,300 (plus any paid orders earlier tests created).
    expect(present(body.finance.grossOrderValue).amount).toBeGreaterThanOrEqual(16_400);
  });
});
