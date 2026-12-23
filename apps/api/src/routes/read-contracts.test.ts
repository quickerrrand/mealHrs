import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  adminSupportCaseSchema,
  areaSummarySchema,
  customerAddressSchema,
  customerProfileSchema,
  deliveryEligibilitySchema,
  feedItemSchema,
  feedPageSchema,
  mealDropDetailSchema,
  mealDropSchema,
  mealListingSchema,
  meResponseSchema,
  menuOfferSchema,
  myVendorApplicationResponseSchema,
  notificationsResponseSchema,
  orderReadSchema,
  paymentStatusResponseSchema,
  payoutBatchesResponseSchema,
  payoutLinesResponseSchema,
  platformStatusSchema,
  postSocialSchema,
  vendorPostsResponseSchema,
  weeklyMealPlanSchema,
  weeklyPlanRequestsResponseSchema,
  weeklyPlansResponseSchema,
  searchResultsSchema,
  supportCaseSchema,
  vendorApplicationListResponseSchema,
  vendorBalanceSchema,
  vendorCatalogResponseSchema,
  vendorMenuSchema,
  vendorReviewsResponseSchema,
  vendorSchema,
} from "@mealhrs/contracts";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { getDb, vendorsTable } from "../db/index";
import { loadEnv } from "../env";
import { authHeaderFor } from "../test-helpers";

/*
 * Every GET the web's HTTP adapter (apps/web/src/lib/http-repositories.ts) reads, parsed with the exact
 * schema the web uses, so API drift from the domain types fails here instead of in HTTP mode.
 * Not covered: /v1/vendor/dashboard and /v1/admin/dashboard (the web reads them without a schema).
 */

const CUSTOMER = "customer-teni";
const VENDOR = "vendor-owner-amaka";
const ADMIN = "admin-nneka";

let app: FastifyInstance;
const ORIGINAL_PAYOUTS = process.env.FEATURE_PAYOUTS;

beforeAll(async () => {
  await seedDatabase();
  // Payout reads are legal-gated off by default; switch them on to check their shapes.
  process.env.FEATURE_PAYOUTS = "true";
  loadEnv();
  app = buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  if (ORIGINAL_PAYOUTS === undefined) delete process.env.FEATURE_PAYOUTS;
  else process.env.FEATURE_PAYOUTS = ORIGINAL_PAYOUTS;
  loadEnv();
});

async function read<T>(schema: z.ZodType<T>, url: string, user?: string): Promise<T> {
  const res = await app.inject({ method: "GET", url, headers: user ? await authHeaderFor(user) : {} });
  expect(res.statusCode, `${url}: ${res.body}`).toBe(200);
  const parsed = schema.safeParse(res.json());
  if (!parsed.success) throw new Error(`${url} drifted from its contract:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

describe("web read contracts", () => {
  it("discovery", async () => {
    for (const mode of ["explore_nigeria", "following", "near_me&areaId=area-ikotun"]) {
      await read(feedPageSchema, `/v1/discovery/feed?mode=${mode}`, CUSTOMER);
    }
    const search = await read(searchResultsSchema, "/v1/discovery/search?query=", CUSTOMER);
    expect(search.posts.length).toBeGreaterThan(0);
    expect(search.dishes.length).toBeGreaterThan(0);
    expect((await read(z.array(feedItemSchema), "/v1/discovery/saved-posts", CUSTOMER)).length).toBeGreaterThan(0);
    expect((await read(z.array(vendorSchema), "/v1/discovery/followed-vendors", CUSTOMER)).length).toBeGreaterThan(0);
    await read(postSocialSchema, "/v1/discovery/posts/post-vendor-amaka/social", CUSTOMER);
    await read(postSocialSchema, "/v1/discovery/posts/post-vendor-amaka/social");
  });

  it("weekly meal plans", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/v1/vendor/weekly-plans",
      headers: await authHeaderFor(VENDOR),
      payload: {
        name: "Contract plan",
        description: "Read-contract fixture",
        imageUrl: "/assets/hero-jollof.png",
        weeklyPriceKobo: 900_000,
        capacity: 5,
        enrollmentCutoffHours: 24,
        days: [{ dayOfWeek: 2, items: [{ dishId: "dish-jollof-chicken", portions: 1 }], fulfillmentStart: "12:00", fulfillmentEnd: "13:00" }],
        fulfillmentModes: ["pickup"],
        status: "published",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const plans = await read(z.array(weeklyMealPlanSchema), "/v1/catalog/vendors/vendor-amaka/weekly-plans");
    expect(plans.length).toBeGreaterThan(0);
    await read(weeklyMealPlanSchema, `/v1/catalog/weekly-plans/${plans[0]?.id}`);
    const nextMonday = new Date(Date.now() + ((8 - new Date().getUTCDay()) % 7 || 7) * 86_400_000 + 7 * 86_400_000).toISOString().slice(0, 10);
    const requested = await app.inject({
      method: "POST",
      url: `/v1/weekly-plans/${plans[0]?.id}/requests`,
      headers: await authHeaderFor(CUSTOMER),
      payload: { startWeek: nextMonday, fulfillmentMode: "pickup" },
    });
    expect(requested.statusCode, requested.body).toBe(201);
    await read(weeklyPlansResponseSchema, "/v1/vendor/weekly-plans", VENDOR);
    expect((await read(weeklyPlanRequestsResponseSchema, "/v1/vendor/weekly-plan-requests", VENDOR)).items).toHaveLength(1);
    expect((await read(weeklyPlanRequestsResponseSchema, "/v1/account/weekly-plan-requests", CUSTOMER)).items).toHaveLength(1);
  });

  it("catalog", async () => {
    const meals = await read(z.array(mealListingSchema), "/v1/catalog/meals");
    expect(meals.length).toBeGreaterThan(0);
    const vendor = await read(vendorSchema, `/v1/catalog/vendors/${meals[0]?.vendor.slug}`);
    await read(vendorMenuSchema, `/v1/catalog/vendors/${vendor.id}/menu`);
    await read(mealListingSchema, `/v1/catalog/dishes/${meals[0]?.dish.id}`);
    await read(menuOfferSchema, `/v1/catalog/offers/${meals[0]?.offer.id}`);
    await read(vendorReviewsResponseSchema, "/v1/catalog/vendors/vendor-amaka/reviews");

    const drops = await read(z.array(mealDropSchema), "/v1/catalog/vendors/vendor-amaka/meal-drops");
    expect(drops[0]).toMatchObject({ id: "drop-amaka-sunday", status: "open", capacity: 40, remainingCapacity: 12, timezone: "Africa/Lagos" });
    const detail = await read(mealDropDetailSchema, "/v1/catalog/meal-drops/drop-amaka-sunday");
    expect(detail.dishes.map((d) => d.id)).toEqual(["dish-jollof-chicken"]);
    // Seeded as "locked" with every portion reserved.
    const soldOut = await read(mealDropDetailSchema, "/v1/catalog/meal-drops/drop-butter-croissant");
    expect(soldOut.mealDrop).toMatchObject({ status: "sold_out", remainingCapacity: 0 });
  });

  it("hides kitchens that are not approved", async () => {
    const db = getDb();
    await db.update(vendorsTable).set({ status: "pending_review" }).where(eq(vendorsTable.id, "vendor-amaka"));
    try {
      const meals = await read(z.array(mealListingSchema), "/v1/catalog/meals");
      expect(meals.some((m) => m.vendor.id === "vendor-amaka")).toBe(false);
      expect(await read(z.array(mealDropSchema), "/v1/catalog/vendors/vendor-amaka/meal-drops")).toEqual([]);
      expect(await read(vendorMenuSchema, "/v1/catalog/vendors/vendor-amaka/menu")).toEqual([]);
      for (const url of ["/v1/catalog/dishes/dish-jollof-chicken", "/v1/catalog/offers/offer-dish-jollof-chicken", "/v1/catalog/meal-drops/drop-amaka-sunday"]) {
        expect((await app.inject({ method: "GET", url })).statusCode, url).toBe(404);
      }
    } finally {
      await db.update(vendorsTable).set({ status: "approved" }).where(eq(vendorsTable.id, "vendor-amaka"));
    }
  });

  it("delivery and platform", async () => {
    const areas = await read(z.array(areaSummarySchema), "/v1/delivery/areas");
    expect(areas.length).toBeGreaterThan(0);
    for (const areaId of ["area-ikotun", "area-wuse"]) {
      await read(deliveryEligibilitySchema, `/v1/delivery/eligibility?vendorId=vendor-amaka&areaId=${areaId}`);
    }
    await read(platformStatusSchema, "/v1/platform/status");
  });

  it("customer", async () => {
    await read(meResponseSchema, "/v1/auth/me", CUSTOMER);
    await read(customerProfileSchema, "/v1/account/profile", CUSTOMER);
    await read(z.array(customerAddressSchema), "/v1/account/addresses", CUSTOMER);
    const orders = await read(z.array(orderReadSchema), "/v1/orders", CUSTOMER);
    expect(orders.length).toBeGreaterThan(0);
    await read(orderReadSchema, `/v1/orders/${orders[0]?.id}`, CUSTOMER);
    await read(paymentStatusResponseSchema, "/v1/payments/seed-ref-20481/status", CUSTOMER);
    await read(notificationsResponseSchema, "/v1/notifications", CUSTOMER);
    await read(z.object({ items: z.array(supportCaseSchema) }), "/v1/support/cases", CUSTOMER);
    await read(myVendorApplicationResponseSchema, "/v1/vendor-applications/mine", "customer-bisi");
  });

  it("vendor", async () => {
    await read(vendorCatalogResponseSchema, "/v1/vendor/catalog", VENDOR);
    expect((await read(vendorPostsResponseSchema, "/v1/vendor/posts", VENDOR)).items.length).toBeGreaterThan(0);
    await read(vendorBalanceSchema, "/v1/vendor/balance", VENDOR);
    await read(payoutLinesResponseSchema, "/v1/vendor/payouts", VENDOR);
  });

  it("admin", async () => {
    await read(vendorApplicationListResponseSchema, "/v1/admin/vendor-applications", ADMIN);
    await read(z.object({ items: z.array(adminSupportCaseSchema) }), "/v1/admin/support/cases", ADMIN);
    await read(payoutBatchesResponseSchema, "/v1/admin/payout-batches", ADMIN);
  });
});
