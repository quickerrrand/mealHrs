import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import crypto, { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, sql } from "drizzle-orm";
import { buildServer } from "../server";
import { seedDatabase } from "../db/seed";
import { loadEnv } from "../env";
import { setCheckoutFrozen } from "../platform-state";
import type { ApiError, CheckoutResponse, PaymentStatusResponse, Quote, RefundResponse } from "@mealhrs/contracts";
import type { DeliveryEligibility, Order, VendorDashboardSnapshot, VendorOrder } from "@mealhrs/domain";
import { authHeaderFor } from "../test-helpers";
import { one } from "../services/errors";
import {
  getDb,
  dishesTable,
  ledgerEntriesTable,
  mealDropsTable,
  ordersTable,
  outboxTable,
  paymentEventsTable,
  vendorDeliveryZonesTable,
  vendorsTable,
} from "../db/index";
import { reconcile } from "../services/reconcile";

const SECRET = "test_webhook_secret_only_for_tests";
const ENV = { PAYMENTS_MODE: "simulator", PAYSTACK_SECRET_KEY: SECRET };

type Body = Record<string, unknown>;
type WebhookResult = { result: string };

describe("money and order domain", () => {
  let app: FastifyInstance;
  const saved = { ...process.env };

  const useEnv = (over: Record<string, string | undefined>) => {
    Object.assign(process.env, ENV, over);
    for (const [k, v] of Object.entries(over)) if (v === undefined) delete process.env[k];
    loadEnv();
  };

  beforeAll(async () => {
    Object.assign(process.env, ENV);
    await seedDatabase();
    app = buildServer();
    await app.ready();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    useEnv({});
  });

  afterAll(async () => {
    await app.close();
    process.env = saved;
    loadEnv();
  });

  const db = () => getDb();
  const checkoutBody = (over: Body = {}) => ({
    vendorId: "vendor-amaka",
    orderingMode: "immediate",
    fulfillmentMode: "delivery",
    areaId: "area-ikotun",
    deliveryAddress: "5 Community Road, Ikotun, Lagos",
    idempotencyKey: randomUUID(),
    items: [{ offerId: "offer-dish-jollof-chicken", quantity: 2 }],
    ...over,
  });
  const post = async (url: string, payload: object, user?: string) =>
    app.inject({ method: "POST", url, payload, headers: user ? await authHeaderFor(user) : {} });
  const get = async (url: string, user?: string) => app.inject({ method: "GET", url, headers: user ? await authHeaderFor(user) : {} });
  const place = async (over: Body = {}, user = "customer-teni") => {
    const res = await post("/v1/orders/checkout", checkoutBody(over), user);
    expect(res.statusCode, res.body).toBe(201);
    return res.json<CheckoutResponse>();
  };
  const orderRow = async (reference: string) =>
    one(await db().select().from(ordersTable).where(eq(ordersTable.paymentReference, reference)));
  const webhook = (payload: object, secret = SECRET) => {
    const raw = JSON.stringify(payload);
    const signature = crypto.createHmac("sha512", secret).update(raw).digest("hex");
    return app.inject({
      method: "POST",
      url: "/v1/payments/paystack/webhook",
      payload: raw,
      headers: { "content-type": "application/json", "x-paystack-signature": signature },
    });
  };
  const charge = (reference: string, amount: number, id: number, currency = "NGN") => ({
    event: "charge.success",
    data: { id, reference, amount, currency, status: "success" },
  });
  const pay = (reference: string) =>
    post(`/v1/payments/simulator/${reference}/complete`, { outcome: "success" }, "customer-teni");

  /* ---------------------------------- Quote --------------------------------- */

  it("quotes from DB prices in kobo and ignores client totals (C-3)", async () => {
    const res = await post("/v1/checkout/quote", { ...checkoutBody(), totalKobo: 1, unitKobo: 1 });
    expect(res.statusCode).toBe(200);
    const quote = res.json<Quote>();
    expect(quote.lines[0]).toMatchObject({ unitKobo: 450_000, lineKobo: 900_000, quantity: 2 });
    expect(quote).toMatchObject({ subtotalKobo: 900_000, deliveryFeeKobo: 80_000, serviceFeeKobo: 30_000, tipKobo: 0, totalKobo: 1_010_000 });
    expect(quote.eligibility.status).toBe("eligible");
    expect(quote.issues).toEqual([]);
  });

  it("reports wrong vendor, outside area, unknown offers and invalid input", async () => {
    const wrong = (await post("/v1/checkout/quote", checkoutBody({ items: [{ offerId: "offer-dish-suya-platter", quantity: 1 }] }))).json<Quote>();
    expect(wrong.issues.map((i) => i.code)).toContain("wrong_vendor");

    const outside = (await post("/v1/checkout/quote", checkoutBody({ areaId: "area-ikeja" }))).json<Quote>();
    expect(outside.eligibility.status).toBe("outside_area");
    expect(outside.issues.map((i) => i.code)).toContain("not_eligible");

    const unknown = (await post("/v1/checkout/quote", checkoutBody({ items: [{ offerId: "offer-nope", quantity: 1 }] }))).json<Quote>();
    expect(unknown.issues[0]?.code).toBe("unavailable");

    const bad = await post("/v1/checkout/quote", { vendorId: "vendor-amaka" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json<ApiError>().error.code).toBe("validation_failed");
  });

  it("enforces minimum order, paused kitchens, pickup-only kitchens and restricted goods (H-13, M-19)", async () => {
    await db().update(vendorDeliveryZonesTable).set({ minimumOrderKobo: 2_000_000 }).where(eq(vendorDeliveryZonesTable.id, "zone-amaka-egbe"));
    const below = (await post("/v1/checkout/quote", checkoutBody({ areaId: "area-egbe" }))).json<Quote>();
    expect(below.eligibility.status).toBe("below_minimum");

    await db().update(vendorsTable).set({ acceptsOrders: false }).where(eq(vendorsTable.id, "vendor-garden-city"));
    const paused = (await post(
      "/v1/checkout/quote",
      checkoutBody({ vendorId: "vendor-garden-city", areaId: "area-gra-ph", items: [{ offerId: "offer-dish-bole-fish", quantity: 1 }] }),
    )).json<Quote>();
    expect(paused.issues.map((i) => i.code)).toContain("vendor_paused");
    await db().update(vendorsTable).set({ acceptsOrders: true }).where(eq(vendorsTable.id, "vendor-garden-city"));

    const pickupOnly = (await get("/v1/delivery/eligibility?vendorId=vendor-butter-crumb&areaId=area-surulere")).json<DeliveryEligibility>();
    expect(pickupOnly.status).toBe("pickup_only");
    const noZone = (await get("/v1/delivery/eligibility?vendorId=vendor-mama-k&areaId=area-ikotun")).json<DeliveryEligibility>();
    expect(noZone.status).toBe("outside_area");

    await db().update(dishesTable).set({ restricted: true }).where(eq(dishesTable.id, "dish-suya-platter"));
    const restricted = (await post(
      "/v1/checkout/quote",
      checkoutBody({ vendorId: "vendor-royal-suya", fulfillmentMode: "pickup", items: [{ offerId: "offer-dish-suya-platter", quantity: 1 }] }),
    )).json<Quote>();
    expect(restricted.issues.map((i) => i.code)).toContain("restricted");
    await db().update(dishesTable).set({ restricted: false }).where(eq(dishesTable.id, "dish-suya-platter"));
  });

  it("checks Meal Drop state, per-order limits and cutoff on the server (C-7)", async () => {
    const drop = (over: Body) => post("/v1/checkout/quote", checkoutBody({ orderingMode: "meal_drop", ...over }));
    const locked = (await drop({
      vendorId: "vendor-butter-crumb",
      fulfillmentMode: "pickup",
      mealDropId: "drop-butter-croissant",
      items: [{ offerId: "offer-dish-artisan-sourdough", quantity: 1 }],
    })).json<Quote>();
    expect(locked.issues.length).toBeGreaterThan(0);

    const tooMany = (await drop({ mealDropId: "drop-amaka-sunday", items: [{ offerId: "offer-dish-jollof-chicken", quantity: 5 }] })).json<Quote>();
    expect(tooMany.issues.map((i) => i.code)).toContain("quantity_limit");

    await db().update(mealDropsTable).set({ cutoffAt: new Date(Date.now() - 1000) }).where(eq(mealDropsTable.id, "drop-mama-k-seafood"));
    const late = (await drop({
      vendorId: "vendor-mama-k",
      mealDropId: "drop-mama-k-seafood",
      fulfillmentMode: "pickup",
      items: [{ offerId: "offer-dish-egusi-pounded-yam", quantity: 1 }],
    })).json<Quote>();
    expect(late.issues.map((i) => i.code)).toContain("cutoff_passed");
  });

  /* -------------------------------- Checkout -------------------------------- */

  it("requires a session, creates a pending order priced by the server, and is idempotent (C-4, H-22)", async () => {
    expect((await post("/v1/orders/checkout", checkoutBody())).statusCode).toBe(401);

    const body = checkoutBody({ paymentStatus: "paid", totalNgn: 1, callbackUrl: "https://evil.example/steal", tipKobo: 50_000, cutlery: true, deliveryNote: "Gate 2" });
    const first = await post("/v1/orders/checkout", body, "customer-teni");
    expect(first.statusCode).toBe(201);
    const data = first.json<CheckoutResponse>();
    expect(data.order.paymentStatus).toBe("pending");
    expect(data.order.orderStatus).toBe("pending_vendor");
    expect(data.order.total.amount).toBe(10_600); // 9,000 + 800 + 300 + 500 tip
    expect(data.order.tip?.amount).toBe(500);
    expect(data.order.cutlery).toBe(true);
    expect(data.order.deliveryNote).toBe("Gate 2");
    expect(data.order.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(data.order.reference).toMatch(/^MH-[A-Z2-9]{8}$/);
    expect(data.payment.provider).toBe("simulator");
    expect(data.payment.authorizationUrl).toBe(`http://localhost:3000/checkout/payment-result?reference=${data.payment.reference}&simulated=1`);

    const replay = await post("/v1/orders/checkout", body, "customer-teni");
    expect(replay.statusCode).toBe(200);
    expect(replay.json<CheckoutResponse>().order.id).toBe(data.order.id);

    const otherUser = await post("/v1/orders/checkout", body, "customer-chidera");
    expect(otherUser.statusCode).toBe(201);
    expect(otherUser.json<CheckoutResponse>().order.id).not.toBe(data.order.id);

    const issues = await post("/v1/orders/checkout", checkoutBody({ areaId: "area-ikeja" }), "customer-teni");
    expect(issues.statusCode).toBe(409);
    expect(issues.json<ApiError>().error.code).toBe("checkout_issues");
    expect(issues.json<ApiError>().error.issues?.length).toBeGreaterThan(0);
  });

  it("refuses checkout while the platform is frozen (503 platform_frozen)", async () => {
    await setCheckoutFrozen(true, "incident drill", { id: "admin-nneka", name: "Nneka" });
    const res = await post("/v1/orders/checkout", checkoutBody(), "customer-teni");
    await setCheckoutFrozen(false, "drill over", { id: "admin-nneka", name: "Nneka" });
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>().error.code).toBe("platform_frozen");
  });

  it("reserves Meal Drop portions atomically and releases them when payment fails (C-7)", async () => {
    const portions = async () => one(await db().select().from(mealDropsTable).where(eq(mealDropsTable.id, "drop-amaka-sunday"))).portionsReserved;
    const before = await portions();
    const data = await place({ orderingMode: "meal_drop", mealDropId: "drop-amaka-sunday", items: [{ offerId: "offer-dish-jollof-chicken", quantity: 3 }] });
    expect(data.order.mealDropId).toBe("drop-amaka-sunday");
    expect(await portions()).toBe(before + 3);

    const failed = await post(`/v1/payments/simulator/${data.payment.reference}/complete`, { outcome: "failed" }, "customer-teni");
    expect(failed.json()).toMatchObject({ paymentStatus: "failed", orderStatus: "cancelled" });
    expect(await portions()).toBe(before);

    // A late success for the failed payment cannot resurrect it.
    expect((await pay(data.payment.reference)).json<PaymentStatusResponse>().paymentStatus).toBe("failed");
  });

  it("never oversells a Meal Drop under concurrent checkouts", async () => {
    await db().update(mealDropsTable).set({ portionsMax: 30, portionsReserved: 28 }).where(eq(mealDropsTable.id, "drop-amaka-sunday"));
    const attempt = (user: string) =>
      post("/v1/orders/checkout", checkoutBody({ orderingMode: "meal_drop", mealDropId: "drop-amaka-sunday", items: [{ offerId: "offer-dish-jollof-chicken", quantity: 2 }] }), user);
    const results = await Promise.all([attempt("customer-teni"), attempt("customer-chidera")]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const drop = one(await db().select().from(mealDropsTable).where(eq(mealDropsTable.id, "drop-amaka-sunday")));
    expect(drop.portionsReserved).toBe(30);
    await expect(db().update(mealDropsTable).set({ portionsReserved: 31 }).where(eq(mealDropsTable.id, "drop-amaka-sunday"))).rejects.toThrow();
  });

  it("returns the same order to concurrent checkouts with one idempotency key, even for the last portion", async () => {
    await db().update(mealDropsTable).set({ portionsMax: 30, portionsReserved: 29 }).where(eq(mealDropsTable.id, "drop-amaka-sunday"));
    const body = checkoutBody({ orderingMode: "meal_drop", mealDropId: "drop-amaka-sunday", items: [{ offerId: "offer-dish-jollof-chicken", quantity: 1 }] });
    const results = await Promise.all([1, 2, 3].map(() => post("/v1/orders/checkout", body, "customer-teni")));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 201]);
    expect(new Set(results.map((r) => r.json<CheckoutResponse>().order.id)).size).toBe(1);
    const drop = one(await db().select().from(mealDropsTable).where(eq(mealDropsTable.id, "drop-amaka-sunday")));
    expect(drop.portionsReserved).toBe(30);
  });

  /* ---------------------------- Payments (H-15) ---------------------------- */

  it("webhook: wrong amount is a no-op; the correct amount pays exactly once under concurrency (H-3, H-15)", async () => {
    const data = await place();
    const reference = data.payment.reference;
    const row = await orderRow(reference);
    expect(row.paymentStatus).toBe("pending");

    const under = await webhook(charge(reference, row.totalKobo - 100, 9001));
    expect(under.statusCode).toBe(200);
    expect((await orderRow(reference)).paymentStatus).toBe("pending");
    const usd = await webhook(charge(reference, row.totalKobo, 9002, "USD"));
    expect(usd.statusCode).toBe(200);
    expect((await orderRow(reference)).paymentStatus).toBe("pending");

    const [a, b] = await Promise.all([webhook(charge(reference, row.totalKobo, 9003)), webhook(charge(reference, row.totalKobo, 9003))]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect([a.json<WebhookResult>().result, b.json<WebhookResult>().result].sort()).toEqual(["duplicate", "paid"]);
    // A different event for the same charge (e.g. server-side verify) is also a no-op.
    expect((await webhook(charge(reference, row.totalKobo, 9004))).json<WebhookResult>().result).toBe("not_pending");
    expect((await orderRow(reference)).paymentStatus).toBe("paid");

    const ledger = await db().select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.orderId, row.id));
    const debits = ledger.filter((e) => e.direction === "debit").reduce((s, e) => s + e.amountKobo, 0);
    const credits = ledger.filter((e) => e.direction === "credit").reduce((s, e) => s + e.amountKobo, 0);
    expect(debits).toBe(row.totalKobo);
    expect(credits).toBe(row.totalKobo);
    expect(new Set(ledger.map((e) => e.transactionId)).size).toBe(1);
    const outbox = await db().select().from(outboxTable).where(eq(outboxTable.dedupeKey, `order.paid:${row.id}`));
    expect(outbox).toHaveLength(1);
    const events = await db().select().from(paymentEventsTable).where(eq(paymentEventsTable.reference, reference));
    expect(events.map((e) => e.outcome).sort()).toEqual(["amount_mismatch", "amount_mismatch", "not_pending", "received"]);

    await expect(db().execute(sql`UPDATE ledger_entries SET amount_kobo = 1`)).rejects.toThrow();
    await expect(db().execute(sql`DELETE FROM ledger_entries`)).rejects.toThrow();
  });

  it("webhook: bad signature is 401, missing secret is 500 (C-5)", async () => {
    const data = await place();
    const reference = data.payment.reference;
    const total = (await orderRow(reference)).totalKobo;
    expect((await webhook(charge(reference, total, 9100), "wrong-secret")).statusCode).toBe(401);
    const unsigned = await app.inject({ method: "POST", url: "/v1/payments/paystack/webhook", payload: charge(reference, total, 9101) });
    expect(unsigned.statusCode).toBe(401);

    useEnv({ PAYSTACK_SECRET_KEY: undefined });
    const noSecret = await webhook(charge(reference, total, 9102));
    expect(noSecret.statusCode).toBe(500);
    expect(noSecret.json<ApiError>().error.code).toBe("internal");
    useEnv({});
    expect((await orderRow(reference)).paymentStatus).toBe("pending");
  });

  it("payment status is read-only and scoped; the deleted endpoints are gone (C-4, H-2)", async () => {
    const data = await place();
    const ref = data.payment.reference;
    expect((await get(`/v1/payments/${ref}/status`)).statusCode).toBe(401);
    expect((await get(`/v1/payments/${ref}/status`, "customer-chidera")).statusCode).toBe(404);
    expect((await get(`/v1/payments/nope/status`, "customer-teni")).statusCode).toBe(404);
    expect((await get(`/v1/payments/${ref}/status`, "customer-teni")).json()).toMatchObject({ reference: ref, paymentStatus: "pending" });
    expect((await get(`/v1/payments/${ref}/status`, "vendor-owner-amaka")).statusCode).toBe(200);
    expect((await get(`/v1/payments/paystack/verify/${ref}`, "customer-teni")).statusCode).toBe(404);
    expect((await post("/v1/payments/paystack/initialize", { orderId: "x", email: "a@b.c", amountNgn: 1 }, "customer-teni")).statusCode).toBe(404);

    expect((await post(`/v1/payments/simulator/${ref}/complete`, { outcome: "success" }, "customer-chidera")).statusCode).toBe(404);
    expect((await pay(ref)).json()).toMatchObject({ paymentStatus: "paid", orderStatus: "pending_vendor" });
    expect((await get(`/v1/payments/${ref}/status`, "customer-teni")).json<PaymentStatusResponse>().paymentStatus).toBe("paid");
  });

  it("marks the order failed and returns 503 when Paystack init fails, never a fabricated URL (H-1)", async () => {
    useEnv({ PAYMENTS_MODE: "paystack" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: false }), { status: 500 })));
    const key = randomUUID();
    const res = await post("/v1/orders/checkout", checkoutBody({ idempotencyKey: key }), "customer-teni");
    expect(res.statusCode).toBe(503);
    expect(res.json<ApiError>().error.code).toBe("payments_unavailable");
    const row = one(await db().select().from(ordersTable).where(and(eq(ordersTable.customerId, "customer-teni"), eq(ordersTable.idempotencyKey, key))));
    expect(row.paymentStatus).toBe("failed");
    expect(row.orderStatus).toBe("cancelled");
  });

  it("paystack mode: callback from WEB_ORIGIN, webhook pays, reconcile reports mismatches (H-4, H-6)", async () => {
    useEnv({ PAYMENTS_MODE: "paystack" });
    const calls: { url: string; body: { callback_url?: string; amount?: number } | null }[] = [];
    let txns: Body[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: typeof init?.body === "string" ? (JSON.parse(init.body) as { callback_url?: string; amount?: number }) : null });
        const data = url.includes("/transaction/initialize")
          ? { authorization_url: "https://checkout.paystack.com/abc123" }
          : txns;
        return new Response(JSON.stringify({ status: true, data }), { status: 200 });
      }),
    );
    const data = await place({ callbackUrl: "https://evil.example" });
    expect(data.payment).toMatchObject({ provider: "paystack", authorizationUrl: "https://checkout.paystack.com/abc123" });
    const init = calls.find((c) => c.url.includes("initialize"))!;
    expect(init.body?.callback_url).toBe(`http://localhost:3000/checkout/payment-result?reference=${data.payment.reference}`);
    expect(init.body?.amount).toBe(1_010_000);

    const row = await orderRow(data.payment.reference);
    expect((await webhook(charge(data.payment.reference, row.totalKobo, 9200))).json<WebhookResult>().result).toBe("paid");

    txns = [
      { id: 1, reference: data.payment.reference, amount: row.totalKobo, currency: "NGN", status: "success" },
      { id: 2, reference: "unknown-ref", amount: 5000, currency: "NGN", status: "success" },
    ];
    const result = await reconcile({ from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) });
    expect(result.mismatches).toEqual([{ reference: "unknown-ref", kind: "missing_locally", localKobo: null, providerKobo: 5000 }]);
  });

  /* ------------------------- Order reads and vendors ------------------------ */

  it("order reads are scoped; pickup code and address only for the owner (C-2, H-20, M-20)", async () => {
    const data = await place({ fulfillmentMode: "pickup", areaId: undefined, deliveryAddress: undefined });
    const id = data.order.id;
    expect(data.order.pickupCode).toMatch(/^\d{6}$/);
    expect(data.order.pickupAddress).toBeUndefined(); // not before the kitchen confirms a paid order

    expect((await get(`/v1/orders/${id}`)).statusCode).toBe(401);
    expect((await get(`/v1/orders/${id}`, "customer-chidera")).statusCode).toBe(404);
    const asVendor = (await get(`/v1/orders/${id}`, "vendor-owner-amaka")).json<Order>();
    expect(asVendor.pickupCode).toBeUndefined();
    expect((await get(`/v1/orders/${id}`, "admin-nneka")).statusCode).toBe(200);

    await pay(data.payment.reference);
    await post(`/v1/vendor/orders/${id}/transition`, { event: "accept" }, "vendor-owner-amaka");
    const owner = (await get(`/v1/orders/${id}`, "customer-teni")).json<Order>();
    expect(owner.pickupCode).toBe(data.order.pickupCode);
    expect(owner).toHaveProperty("pickupAddress");
    expect(owner.events.map((e) => e.label)).toEqual(["Order placed", "Payment confirmed", "Kitchen accepted"]);

    const mine = (await get("/v1/orders", "customer-chidera")).json<Order[]>();
    expect(mine.every((o) => o.customerName === "Chidera Okafor")).toBe(true);
  });

  it("vendor transitions follow the state machine; reject cancels and refunds (H-14, H-4)", async () => {
    const unpaid = await place();
    const unpaidMove = await post(`/v1/vendor/orders/${unpaid.order.id}/transition`, { event: "accept" }, "vendor-owner-amaka");
    expect(unpaidMove.statusCode).toBe(409);
    expect((await get("/v1/vendor/orders", "vendor-owner-amaka")).json<VendorOrder[]>().some((o) => o.id === unpaid.order.id)).toBe(false);

    const order = await place();
    await pay(order.payment.reference);
    const move = (event: string, user = "vendor-owner-amaka") => post(`/v1/vendor/orders/${order.order.id}/transition`, { event }, user);
    expect((await move("accept", "customer-teni")).statusCode).toBe(403);
    expect((await move("mark_ready")).statusCode).toBe(409);
    expect((await move("accept")).json<{ order: VendorOrder }>().order.orderStatus).toBe("confirmed");
    expect((await move("start_preparing")).json<{ order: VendorOrder }>().order.fulfillmentStatus).toBe("preparing");

    const seededOtherKitchen = await post("/v1/vendor/orders/order-mh-20482/transition", { event: "start_preparing" }, "vendor-owner-amaka");
    expect(seededOtherKitchen.statusCode).toBe(404);

    const toReject = await place();
    await pay(toReject.payment.reference);
    const rejected = (await post(`/v1/vendor/orders/${toReject.order.id}/transition`, { event: "reject" }, "vendor-owner-amaka")).json<{ order: VendorOrder }>();
    expect(rejected.order.orderStatus).toBe("cancelled");
    expect(rejected.order.paymentStatus).toBe("refunded"); // simulator refunds complete immediately
    const refundLedger = await db().select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.orderId, toReject.order.id));
    expect(refundLedger.some((e) => e.account === "refunds_clearing")).toBe(true);
  });

  it("admin refunds are admin-only, idempotent and capped at the amount paid (H-4)", async () => {
    const order = await place();
    await pay(order.payment.reference);
    const key = randomUUID();
    const url = `/v1/admin/orders/${order.order.id}/refund`;
    expect((await post(url, { reason: "Late delivery", idempotencyKey: key, amountKobo: 100_000 }, "vendor-owner-amaka")).statusCode).toBe(403);

    const first = await post(url, { reason: "Late delivery", idempotencyKey: key, amountKobo: 100_000 }, "admin-nneka");
    expect(first.statusCode).toBe(202);
    expect(first.json<RefundResponse>().refund).toMatchObject({ status: "processed", amountKobo: 100_000 });
    const again = await post(url, { reason: "Late delivery", idempotencyKey: key, amountKobo: 100_000 }, "admin-nneka");
    expect(again.json<RefundResponse>().refund.id).toBe(first.json<RefundResponse>().refund.id);
    expect((await orderRow(order.payment.reference)).paymentStatus).toBe("paid"); // partial

    const tooMuch = await post(url, { reason: "Too much", idempotencyKey: randomUUID(), amountKobo: 10_000_000 }, "admin-nneka");
    expect(tooMuch.statusCode).toBe(409);
    const rest = await post(url, { reason: "Rest", idempotencyKey: randomUUID() }, "admin-nneka");
    expect(rest.json<RefundResponse>().refund.amountKobo).toBe(1_010_000 - 100_000);
    expect((await orderRow(order.payment.reference)).paymentStatus).toBe("refunded");
  });

  it("vendor dashboard is scoped to the session and invents no figures (C-12, H-5)", async () => {
    expect((await get("/v1/vendor/dashboard")).statusCode).toBe(401);
    expect((await get("/v1/vendor/dashboard", "customer-teni")).statusCode).toBe(403);
    expect((await get("/v1/vendor/dashboard", "admin-nneka")).statusCode).toBe(400);
    const dash = (await get("/v1/vendor/dashboard", "vendor-owner-amaka")).json<VendorDashboardSnapshot>();
    expect(dash.vendor.id).toBe("vendor-amaka");
    expect(dash.verification.foodSafetyCertified).toBe(false);
    expect(dash.verification.accountVerified).toBe(false);
    expect(dash.payoutAccount.verified).toBe(false);
    expect(dash.earnings.collectedAmount).toBeNull();
    expect(dash.transactions.every((t) => t.status !== "settled")).toBe(true);
    expect([...dash.immediateOrders, ...dash.mealDropOrders].every((o) => o.vendorId === "vendor-amaka")).toBe(true);
    expect(JSON.stringify(dash)).not.toMatch(/28650|26718|LSMOH|NIN \/ BVN/);
  });

  it("payouts and settlements stay off behind FEATURE_PAYOUTS", async () => {
    expect((await get("/v1/vendor/payouts", "vendor-owner-amaka")).json<ApiError>().error.code).toBe("feature_disabled");
    expect((await get("/v1/admin/settlements", "admin-nneka")).statusCode).toBe(403);
  });
});
