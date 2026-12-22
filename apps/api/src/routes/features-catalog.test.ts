import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { loadEnv } from "../env";
import { authHeaderFor } from "../test-helpers";
import {
  auditLogsTable,
  dishesTable,
  getDb,
  ordersTable,
  refundsTable,
  usersTable,
  vendorsTable,
} from "../db/index";
import { accountNumberContext, decryptField, encryptField, encryptLegacyBankDetails } from "../services/crypto";
import { isOpenAt, isOpenNow } from "../services/hours";
import { isAllowedImageUrl, stableUuid } from "../services/catalog";

type Json = Record<string, any>;

const ORIGINAL_ENV = { ...process.env };
let app: FastifyInstance;

beforeAll(async () => {
  Object.assign(process.env, { PAYMENTS_MODE: "simulator", IMAGE_HOSTS: "images.example-cdn.com" });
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
const call = async (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, user?: string, payload?: unknown) =>
  app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as Json }), headers: user ? await authHeaderFor(user) : {} });

const VENDOR = "vendor-owner-amaka"; // owns vendor-amaka
const dishBody = (over: Json = {}) => ({
  name: "Ofada Rice & Ayamase",
  description: "Local ofada rice with green pepper stew.",
  category: "Rice",
  priceKobo: 420_000,
  imageUrl: "https://images.example-cdn.com/ofada.jpg",
  allergens: null,
  optionGroups: [{ name: "Protein", required: true, maxSelect: 1, options: [{ name: "Beef", priceDeltaKobo: 0 }, { name: "Goat", priceDeltaKobo: 50_000 }] }],
  ...over,
});

describe("bank details encryption (LEG-07)", () => {
  it("round-trips and rejects tampering or a different context", () => {
    const value = encryptField("0123456789", accountNumberContext("vendor-x"));
    expect(value).not.toContain("0123456789");
    expect(decryptField(value, accountNumberContext("vendor-x"))).toBe("0123456789");
    expect(() => decryptField(value, accountNumberContext("vendor-y"))).toThrow();
    const [v, iv, tag, body] = value.split(".");
    const flipped = Buffer.from(body ?? "", "base64");
    flipped[0] = (flipped[0] ?? 0) ^ 1;
    expect(() => decryptField([v, iv, tag, flipped.toString("base64")].join("."), accountNumberContext("vendor-x"))).toThrow();
  });

  it("migrates legacy plaintext once, keeping only ciphertext + last4", async () => {
    await db().update(vendorsTable).set({ accountNumber: "1234509876", accountNumberCiphertext: null }).where(eq(vendorsTable.id, "vendor-garden-city"));
    expect(await encryptLegacyBankDetails()).toBe(1);
    expect(await encryptLegacyBankDetails()).toBe(0);
    const [row] = await db().select().from(vendorsTable).where(eq(vendorsTable.id, "vendor-garden-city"));
    expect(row.accountNumber).toBeNull();
    expect(row.accountNumberLast4).toBe("9876");
    expect(decryptField(row.accountNumberCiphertext, accountNumberContext("vendor-garden-city"))).toBe("1234509876");
    const plaintext = await db().execute(sql`SELECT count(*)::int AS n FROM vendors WHERE account_number IS NOT NULL`);
    expect(plaintext.rows[0].n).toBe(0);
  });

  it("admin dashboard shows only the last 4 digits", async () => {
    const res = await call("GET", "/v1/admin/dashboard", "admin-nneka");
    const amaka = res.json().vendors.find((v: Json) => v.vendor.id === "vendor-amaka");
    expect(amaka.compliance.accountNumber).toBe("••••6789");
    expect(res.body).not.toContain("0123456789");
    expect(res.body).not.toContain("v1.");
  });
});

describe("operating hours (isOpenNow)", () => {
  // 2026-12-21 is a Monday. Lagos = UTC+1.
  const at = (isoUtc: string) => new Date(isoUtc);
  const weekday = (open: string, close: string) => [1, 2, 3, 4, 5].map((day) => ({ day, open, close, closed: false }));

  it("treats no configured hours as no restriction", () => {
    expect(isOpenAt([], at("2026-12-21T03:00:00Z"))).toBe(true);
  });

  it("uses Lagos time, closed days and missing days", () => {
    const days = [...weekday("09:00", "17:00"), { day: 6, open: "09:00", close: "17:00", closed: true }];
    expect(isOpenAt(days, at("2026-12-21T08:00:00Z"))).toBe(true); // 09:00 Lagos Monday
    expect(isOpenAt(days, at("2026-12-21T07:59:00Z"))).toBe(false); // 08:59 Lagos
    expect(isOpenAt(days, at("2026-12-21T16:00:00Z"))).toBe(false); // 17:00 Lagos: close is exclusive
    expect(isOpenAt(days, at("2026-12-26T10:00:00Z"))).toBe(false); // Saturday closed
    expect(isOpenAt(days, at("2026-12-27T10:00:00Z"))).toBe(false); // Sunday not configured
  });

  it("handles windows past midnight", () => {
    const days = [{ day: 5, open: "18:00", close: "02:00", closed: false }]; // Friday night
    expect(isOpenAt(days, at("2026-12-25T22:00:00Z"))).toBe(true); // Fri 23:00 Lagos
    expect(isOpenAt(days, at("2026-12-26T00:30:00Z"))).toBe(true); // Sat 01:30 Lagos
    expect(isOpenAt(days, at("2026-12-26T01:00:00Z"))).toBe(false); // Sat 02:00 Lagos
  });

  it("reads stored hours (seeded: Amala Skye closed Sundays)", async () => {
    expect(await isOpenNow("vendor-amala-skye", at("2026-12-27T12:00:00Z"))).toBe(false);
    expect(await isOpenNow("vendor-amala-skye", at("2026-12-28T12:00:00Z"))).toBe(true);
    expect(await isOpenNow("vendor-amaka", at("2026-12-27T03:00:00Z"))).toBe(true); // no hours set
  });
});

describe("vendor catalog (EG-4)", () => {
  it("requires a vendor (or admin with ?vendorId) and scopes to the caller's own kitchen", async () => {
    expect((await call("GET", "/v1/vendor/catalog")).statusCode).toBe(401);
    expect((await call("GET", "/v1/vendor/catalog", "customer-teni")).statusCode).toBe(403);
    expect((await call("GET", "/v1/vendor/catalog", "admin-nneka")).statusCode).toBe(400);
    expect((await call("GET", "/v1/vendor/catalog?vendorId=vendor-missing", "admin-nneka")).statusCode).toBe(404);
    const own = await call("GET", "/v1/vendor/catalog?vendorId=vendor-mama-k", VENDOR); // vendors cannot pick another kitchen
    expect(own.statusCode).toBe(200);
    expect(own.json().dishes.map((d: Json) => d.id)).toEqual(["dish-jollof-chicken"]);
    expect(own.json().zones[0]).toMatchObject({ areaId: "area-egbe", deliveryFeeKobo: 90_000 });
    expect(own.json().hours).toEqual({ days: [], specialClosureNote: null });
  });

  it("validates dish input: image host, https, price, restricted categories", async () => {
    const bad = async (over: Json) => (await call("POST", "/v1/vendor/dishes", VENDOR, dishBody(over))).statusCode;
    expect(await bad({ imageUrl: "https://evil.example.com/x.jpg" })).toBe(400);
    expect(await bad({ imageUrl: "http://images.example-cdn.com/x.jpg" })).toBe(400);
    expect(await bad({ imageUrl: "javascript:alert(1)" })).toBe(400);
    expect(await bad({ priceKobo: 0 })).toBe(400);
    expect(await bad({ priceKobo: 12.5 })).toBe(400);
    expect(await bad({ category: "Palm wine" })).toBe(403);
    expect(await bad({ optionGroups: [{ name: "Size", required: true, maxSelect: 3, options: [{ name: "S", priceDeltaKobo: 0 }] }] })).toBe(400);
    expect(isAllowedImageUrl("/assets/hero-jollof.png")).toBe(true);
    expect(isAllowedImageUrl("/assets/../secrets.png")).toBe(false);
  });

  it("creates, edits and archives a dish; other kitchens cannot touch it", async () => {
    const created = await call("POST", "/v1/vendor/dishes", VENDOR, dishBody());
    expect(created.statusCode, created.body).toBe(201);
    const dish = created.json();
    expect(dish).toMatchObject({ priceKobo: 420_000, allergens: null, isAvailable: true, restricted: false });
    expect(dish.optionGroups[0].options[1]).toMatchObject({ name: "Goat", priceDeltaKobo: 50_000 });

    // Public menu shows it with the option delta in display naira, and the quote prices the option.
    const menu = (await call("GET", "/v1/catalog/vendors/vendor-amaka/menu")).json();
    const listed = menu.find((m: Json) => m.dish.id === dish.id);
    expect(listed.dish.optionGroups[0].choices[1].priceDelta).toMatchObject({ amount: 500 });
    const quote = await call("POST", "/v1/checkout/quote", undefined, {
      vendorId: "vendor-amaka",
      orderingMode: "immediate",
      fulfillmentMode: "pickup",
      items: [{ offerId: `offer-${dish.id}`, quantity: 1, optionIds: [dish.optionGroups[0].options[1].id] }],
    });
    expect(quote.json().lines[0].unitKobo).toBe(470_000);

    // Another vendor cannot edit or archive it (indistinguishable from missing).
    await db().update(usersTable).set({ vendorId: "vendor-mama-k" }).where(eq(usersTable.id, "customer-adaeze"));
    await db().update(usersTable).set({ role: "vendor", status: "active" }).where(eq(usersTable.id, "customer-adaeze"));
    expect((await call("PATCH", `/v1/vendor/dishes/${dish.id}`, "customer-adaeze", { priceKobo: 1 })).statusCode).toBe(404);
    expect((await call("DELETE", `/v1/vendor/dishes/${dish.id}`, "customer-adaeze")).statusCode).toBe(404);

    const patched = await call("PATCH", `/v1/vendor/dishes/${dish.id}`, VENDOR, { priceKobo: 450_000, allergens: [] });
    expect(patched.json()).toMatchObject({ priceKobo: 450_000, allergens: [] });
    expect(patched.json().optionGroups[0].options[1].id).toBe(dish.optionGroups[0].options[1].id); // stable ids

    expect((await call("DELETE", `/v1/vendor/dishes/${dish.id}`, VENDOR)).statusCode).toBe(204);
    expect((await call("GET", `/v1/catalog/dishes/${dish.id}`)).statusCode).toBe(404);
    const [row] = await db().select().from(dishesTable).where(eq(dishesTable.id, dish.id));
    expect(row.archivedAt).not.toBeNull();
    expect(row.isAvailable).toBe(false);
    expect((await call("PATCH", `/v1/vendor/dishes/${dish.id}`, VENDOR, { priceKobo: 1 })).statusCode).toBe(404);
  });

  it("replaces zones (kobo) and rejects unknown or duplicate areas", async () => {
    const zone = { areaId: "area-surulere", enabled: true, deliveryFeeKobo: 70_000, minimumOrderKobo: 150_000, estimate: "30–40 min", immediateEnabled: true, scheduledEnabled: false };
    expect((await call("PUT", "/v1/vendor/zones", VENDOR, { zones: [{ ...zone, areaId: "area-nowhere" }] })).statusCode).toBe(400);
    expect((await call("PUT", "/v1/vendor/zones", VENDOR, { zones: [zone, zone] })).statusCode).toBe(400);
    expect((await call("PUT", "/v1/vendor/zones", VENDOR, { zones: [{ ...zone, deliveryFeeKobo: -1 }] })).statusCode).toBe(400);
    const res = await call("PUT", "/v1/vendor/zones", VENDOR, { zones: [zone, { ...zone, areaId: "area-ikotun", deliveryFeeKobo: 80_000 }] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().zones.map((z: Json) => [z.areaId, z.name, z.deliveryFeeKobo])).toEqual([
      ["area-ikotun", "Ikotun", 80_000],
      ["area-surulere", "Surulere", 70_000],
    ]);
    const eligibility = await call("POST", "/v1/checkout/quote", undefined, {
      vendorId: "vendor-amaka", orderingMode: "immediate", fulfillmentMode: "delivery", areaId: "area-egbe",
      items: [{ offerId: "offer-dish-jollof-chicken", quantity: 1 }],
    });
    expect(eligibility.json().eligibility.status).toBe("outside_area"); // Egbe zone was removed
  });

  it("updates storefront and hours with validation", async () => {
    expect((await call("PATCH", "/v1/vendor/storefront", VENDOR, { whatsAppPhone: "08031234567" })).statusCode).toBe(400);
    expect((await call("PATCH", "/v1/vendor/storefront", VENDOR, { fulfillmentModes: [] })).statusCode).toBe(400);
    const sf = await call("PATCH", "/v1/vendor/storefront", VENDOR, { whatsAppPhone: "+2348000000005", pickupWindowNote: "12–4pm", fulfillmentModes: ["pickup", "delivery"] });
    expect(sf.json()).toMatchObject({ whatsAppPhone: "+2348000000005", pickupWindowNote: "12–4pm", acceptsOrders: true });

    expect((await call("PUT", "/v1/vendor/hours", VENDOR, { days: [{ day: 7, open: "09:00", close: "17:00", closed: false }], specialClosureNote: null })).statusCode).toBe(400);
    expect((await call("PUT", "/v1/vendor/hours", VENDOR, { days: [{ day: 1, open: "9am", close: "17:00", closed: false }], specialClosureNote: null })).statusCode).toBe(400);
    const days = [{ day: 1, open: "09:00", close: "17:00", closed: false }, { day: 1, open: "10:00", close: "17:00", closed: false }];
    expect((await call("PUT", "/v1/vendor/hours", VENDOR, { days, specialClosureNote: null })).statusCode).toBe(400);
    const hours = await call("PUT", "/v1/vendor/hours", VENDOR, { days: [days[0]], specialClosureNote: "Closed 1 Jan" });
    expect(hours.json()).toEqual({ days: [days[0]], specialClosureNote: "Closed 1 Jan" });
    await call("PUT", "/v1/vendor/hours", VENDOR, { days: [], specialClosureNote: null }); // leave no limit for later tests
  });
});

describe("meal drops (EG-4)", () => {
  const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const dropBody = (over: Json = {}) => ({ dishId: "dish-jollof-chicken", title: "Friday Jollof Batch", batchDate: "2027-01-08", cutoffAt: future(24), portionsMax: 10, maxPerOrder: 3, ...over });

  it("validates cutoff, ownership of the dish and limits", async () => {
    expect((await call("POST", "/v1/vendor/meal-drops", VENDOR, dropBody({ cutoffAt: future(-1) }))).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/meal-drops", VENDOR, dropBody({ dishId: "dish-egusi-pounded-yam" }))).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/meal-drops", VENDOR, dropBody({ maxPerOrder: 11 }))).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor/meal-drops", VENDOR, dropBody({ batchDate: "8 Jan" }))).statusCode).toBe(400);
    expect((await call("PATCH", "/v1/vendor/meal-drops/drop-mama-k-seafood", VENDOR, { portionsMax: 50 })).statusCode).toBe(404);
  });

  it("cancelling refunds every paid order exactly once", async () => {
    const created = await call("POST", "/v1/vendor/meal-drops", VENDOR, dropBody());
    expect(created.statusCode, created.body).toBe(201);
    const drop = created.json();

    const order = async (customer: string, pay: boolean) => {
      const res = await call("POST", "/v1/orders/checkout", customer, {
        vendorId: "vendor-amaka", orderingMode: "meal_drop", mealDropId: drop.id, fulfillmentMode: "pickup",
        items: [{ offerId: "offer-dish-jollof-chicken", quantity: 2 }], idempotencyKey: randomUUID(),
      });
      expect(res.statusCode, res.body).toBe(201);
      if (pay) await call("POST", `/v1/payments/simulator/${res.json().payment.reference}/complete`, customer, { outcome: "success" });
      return res.json().order.id as string;
    };
    const paidA = await order("customer-teni", true);
    const paidB = await order("customer-chidera", true);
    const unpaid = await order("customer-teni", false);

    expect((await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, VENDOR, { portionsMax: 5 })).statusCode).toBe(409); // 6 reserved
    expect((await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, VENDOR, { cutoffAt: future(-2) })).statusCode).toBe(400);
    expect((await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, "customer-teni", { status: "cancelled" })).statusCode).toBe(403);

    const cancel = await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, VENDOR, { status: "cancelled" });
    expect(cancel.statusCode, cancel.body).toBe(200);
    expect(cancel.json()).toMatchObject({ mealDrop: { status: "cancelled" }, refundedOrders: 2 });
    const again = await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, VENDOR, { status: "cancelled" });
    expect(again.json().refundedOrders).toBe(0);
    expect((await call("PATCH", `/v1/vendor/meal-drops/${drop.id}`, VENDOR, { status: "open" })).statusCode).toBe(409);

    for (const id of [paidA, paidB]) {
      const refunds = await db().select().from(refundsTable).where(eq(refundsTable.orderId, id));
      expect(refunds).toHaveLength(1);
      const [row] = await db().select().from(ordersTable).where(eq(ordersTable.id, id));
      expect(refunds[0].amountKobo).toBe(row.totalKobo);
      expect(row.orderStatus).toBe("cancelled");
      expect(row.paymentStatus).toBe("refunded"); // simulator refunds complete immediately
    }
    const [pending] = await db().select().from(ordersTable).where(eq(ordersTable.id, unpaid));
    expect(pending.orderStatus).toBe("cancelled");
    expect(await db().select().from(refundsTable).where(eq(refundsTable.orderId, unpaid))).toHaveLength(0);
    expect(stableUuid("x")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("vendor onboarding + admin review (EG-5)", () => {
  const application = (over: Json = {}) => ({
    kitchenName: "Iya Bose Kitchen",
    category: "Nigerian kitchen",
    publicArea: "Garki, Abuja",
    state: "Abuja (FCT)",
    areaIds: ["area-garki"],
    kitchenAddress: "4 Test Street, Garki, Abuja",
    cacNumber: null,
    bankName: "Test Bank",
    accountNumber: "0000000042",
    accountName: "Iya Bose Kitchen",
    hygieneCertNumber: "TEST-HYG-0042",
    ...over,
  });

  it("validates input and blocks accounts that already have a kitchen", async () => {
    expect((await call("POST", "/v1/vendor-applications", undefined, application())).statusCode).toBe(401);
    expect((await call("POST", "/v1/vendor-applications", VENDOR, application())).statusCode).toBe(403);
    expect((await call("POST", "/v1/vendor-applications", "admin-nneka", application())).statusCode).toBe(403);
    expect((await call("POST", "/v1/vendor-applications", "customer-chidera", application({ accountNumber: "12345" }))).statusCode).toBe(400);
    expect((await call("POST", "/v1/vendor-applications", "customer-chidera", application({ areaIds: ["area-mars"] }))).statusCode).toBe(400);
  });

  it("submits, requests changes, resubmits, approves; only last4 ever leaves the API", async () => {
    const submitted = await call("POST", "/v1/vendor-applications", "customer-chidera", application());
    expect(submitted.statusCode, submitted.body).toBe(201);
    const app1 = submitted.json().application;
    expect(app1).toMatchObject({ status: "submitted", accountNumberLast4: "0042", applicant: { id: "customer-chidera" } });
    expect(submitted.body).not.toContain("0000000042");
    expect((await call("POST", "/v1/vendor-applications", "customer-chidera", application())).statusCode).toBe(409);

    const [vendor] = await db().select().from(vendorsTable).where(eq(vendorsTable.id, app1.vendorId));
    expect(vendor).toMatchObject({ status: "pending_review", verified: false, accountNumber: null });
    expect(decryptField(vendor.accountNumberCiphertext, accountNumberContext(vendor.id))).toBe("0000000042");
    expect((await call("GET", "/v1/catalog/vendors/" + vendor.slug)).statusCode).toBe(404); // not public yet

    const mine = await call("GET", "/v1/vendor-applications/mine", "customer-chidera");
    expect(mine.json().application.id).toBe(app1.id);
    expect((await call("GET", "/v1/vendor-applications/mine", "customer-teni")).json()).toEqual({ application: null });

    expect((await call("GET", "/v1/admin/vendor-applications", "customer-chidera")).statusCode).toBe(403);
    const list = await call("GET", "/v1/admin/vendor-applications?status=submitted", "admin-nneka");
    expect(list.json().items.map((a: Json) => a.vendorId)).toEqual(expect.arrayContaining([app1.vendorId, "vendor-bisi-bowls"]));
    expect(list.body).not.toMatch(/0000000042|0000000017/);

    const review = (body: Json, user = "admin-nneka") => call("POST", `/v1/admin/vendors/${app1.vendorId}/review`, user, body);
    expect((await review({ decision: "approve", note: "ok" }, VENDOR)).statusCode).toBe(403);
    expect((await review({ decision: "maybe", note: "ok" })).statusCode).toBe(400);
    expect((await call("POST", "/v1/admin/vendors/vendor-nope/review", "admin-nneka", { decision: "approve", note: "Looks fine" })).statusCode).toBe(404);

    const changes = await review({ decision: "request_changes", note: "Upload a clearer hygiene certificate." });
    expect(changes.json().application).toMatchObject({ status: "changes_requested", reviewNote: "Upload a clearer hygiene certificate." });
    expect((await review({ decision: "approve", note: "Looks fine" })).statusCode).toBe(409); // not submitted

    const resubmitted = await call("POST", "/v1/vendor-applications", "customer-chidera", application({ accountNumber: "0000000043" }));
    expect(resubmitted.json().application).toMatchObject({ id: app1.id, vendorId: app1.vendorId, status: "submitted", accountNumberLast4: "0043" });

    const approved = await review({ decision: "approve", note: "Documents checked.", hygieneCertVerified: true });
    expect(approved.json().application).toMatchObject({ status: "approved", hygieneCertVerified: true });
    const [user] = await db().select().from(usersTable).where(eq(usersTable.id, "customer-chidera"));
    expect(user).toMatchObject({ role: "vendor", vendorId: app1.vendorId });
    expect((await call("GET", "/v1/catalog/vendors/" + vendor.slug)).statusCode).toBe(200);
    expect((await call("GET", "/v1/vendor/catalog", "customer-chidera")).statusCode).toBe(200);
    const audit = await db().select().from(auditLogsTable).where(eq(auditLogsTable.target, app1.vendorId));
    expect(audit.map((a: Json) => a.action).sort()).toEqual(["vendor_application_approved", "vendor_application_changes_requested"]);
  });
});
