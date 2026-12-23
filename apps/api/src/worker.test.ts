import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, sql } from "drizzle-orm";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import { loadEnv } from "./env";
import type { ApiError, CheckoutResponse, NotificationsResponse, PaymentStatusResponse, PayoutBatchResponse, PayoutBatchesResponse, PayoutLinesResponse, RefundResponse, VendorBalance } from "@mealhrs/contracts";
import { authHeaderFor, present } from "./test-helpers";
import { one } from "./services/errors";
import {
  getDb,
  ledgerEntriesTable,
  mealDropsTable,
  notificationsTable,
  ordersTable,
  outboxTable,
  reconciliationRunsTable,
  refundsTable,
} from "./db/index";
import { markPaid } from "./services/payments";
import { expirePendingCheckouts, timeoutUnacceptedOrders } from "./services/expiry";
import { runDailyReconcile } from "./services/reconcile";
import { processOutbox } from "./services/refunds";
import { notifyFromOutbox } from "./services/notifications";
import { runWorkerTick } from "./worker";

const ENV = { PAYMENTS_MODE: "simulator", PAYSTACK_SECRET_KEY: "test_secret_only_for_tests" };
type Body = Record<string, unknown>;
type OrderRow = typeof ordersTable.$inferSelect;

describe("worker jobs, refunds guard, notifications and payouts (EG-1, EG-8, EG-9, EG-16)", () => {
  let app: FastifyInstance;
  const saved = { ...process.env };
  const useEnv = (over: Record<string, string | undefined>) => {
    Object.assign(process.env, ENV);
    for (const [k, v] of Object.entries(over)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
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
    useEnv({ ORDER_ACCEPT_TIMEOUT_MINUTES: undefined, FEATURE_PAYOUTS: undefined, COMMISSION_BPS: undefined });
  });
  afterAll(async () => {
    await app.close();
    process.env = saved;
    loadEnv();
  });

  const db = () => getDb();
  const post = async (url: string, payload: object, user?: string) =>
    app.inject({ method: "POST", url, payload, headers: user ? await authHeaderFor(user) : {} });
  const get = async (url: string, user?: string) => app.inject({ method: "GET", url, headers: user ? await authHeaderFor(user) : {} });
  const place = async (over: Body = {}) => {
    const res = await post(
      "/v1/orders/checkout",
      {
        vendorId: "vendor-amaka",
        orderingMode: "immediate",
        fulfillmentMode: "delivery",
        areaId: "area-ikotun",
        deliveryAddress: "5 Community Road, Ikotun, Lagos",
        idempotencyKey: randomUUID(),
        items: [{ offerId: "offer-dish-jollof-chicken", quantity: 2 }],
        ...over,
      },
      "customer-teni",
    );
    expect(res.statusCode, res.body).toBe(201);
    return res.json<CheckoutResponse>();
  };
  const placeDrop = (quantity: number) =>
    place({ orderingMode: "meal_drop", mealDropId: "drop-amaka-sunday", items: [{ offerId: "offer-dish-jollof-chicken", quantity }] });
  const order = async (id: string): Promise<OrderRow> => one(await db().select().from(ordersTable).where(eq(ordersTable.id, id)));
  const portions = async () => one(await db().select().from(mealDropsTable).where(eq(mealDropsTable.id, "drop-amaka-sunday"))).portionsReserved;
  const age = (id: string, column: "created_at" | "updated_at", minutes: number) =>
    db().execute(sql`update orders set ${sql.raw(column)} = ${sql.raw(column)} - make_interval(mins => ${minutes}) where id = ${id}`);
  const paySim = (reference: string) => post(`/v1/payments/simulator/${reference}/complete`, { outcome: "success" }, "customer-teni");
  const move = (id: string, event: string) => post(`/v1/vendor/orders/${id}/transition`, { event }, "vendor-owner-amaka");

  /** Stubs Paystack: initialize, verify, refund list and refund create; records every call. */
  const stubPaystack = (opts: { verify?: Body | Error; refunds?: Body[]; createdRefund?: Body } = {}) => {
    const calls: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        calls.push({ method, url, body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null });
        let data: unknown;
        if (url.includes("/transaction/initialize")) data = { authorization_url: "https://checkout.paystack.com/x" };
        else if (url.includes("/transaction/verify/")) {
          if (opts.verify instanceof Error) throw opts.verify;
          data = opts.verify;
        } else if (url.includes("/refund?transaction=")) data = opts.refunds ?? [];
        else if (url.endsWith("/refund") && method === "POST") data = opts.createdRefund ?? { id: 9999, status: "pending" };
        return new Response(JSON.stringify({ status: true, data }), { status: 200 });
      }),
    );
    return calls;
  };

  /* ---------------------------- Checkout expiry ---------------------------- */

  it("expires stale unpaid checkouts and releases Meal Drop portions exactly once", async () => {
    const before = await portions();
    const stale = await placeDrop(2);
    const fresh = await placeDrop(1);
    expect(await portions()).toBe(before + 3);
    await age(stale.order.id, "created_at", 31);

    const first = await expirePendingCheckouts();
    expect(first.expired).toBe(1);
    const second = await expirePendingCheckouts();
    expect(second.expired).toBe(0);

    expect(await portions()).toBe(before + 1); // only the stale order's 2 portions, once
    expect(await order(stale.order.id)).toMatchObject({ paymentStatus: "failed", orderStatus: "cancelled" });
    expect((await order(fresh.order.id)).paymentStatus).toBe("pending");
    // A late success cannot resurrect it.
    expect((await paySim(stale.payment.reference)).json<PaymentStatusResponse>().paymentStatus).toBe("failed");
  });

  it("verifies with Paystack before expiring: adopts a late payment, expires an abandoned one, skips when unreachable", async () => {
    useEnv({ PAYMENTS_MODE: "paystack" });
    stubPaystack();
    const before = await portions();
    const late = await placeDrop(1);
    await age(late.order.id, "created_at", 45);
    const total = (await order(late.order.id)).totalKobo;

    stubPaystack({ verify: new Error("network down") });
    expect(await expirePendingCheckouts()).toMatchObject({ skipped: 1, expired: 0 });
    expect((await order(late.order.id)).paymentStatus).toBe("pending");

    stubPaystack({ verify: { id: 555, status: "success", amount: total, currency: "NGN", reference: late.payment.reference } });
    expect(await expirePendingCheckouts()).toMatchObject({ adopted: 1, expired: 0 });
    expect((await order(late.order.id)).paymentStatus).toBe("paid");
    expect(await portions()).toBe(before + 1); // kept: the customer paid

    stubPaystack();
    const abandoned = await placeDrop(1);
    await age(abandoned.order.id, "created_at", 45);
    stubPaystack({ verify: { id: 556, status: "abandoned", amount: 0, currency: "NGN", reference: abandoned.payment.reference } });
    expect(await expirePendingCheckouts()).toMatchObject({ expired: 1 });
    expect((await order(abandoned.order.id)).orderStatus).toBe("cancelled");
    expect(await portions()).toBe(before + 1);
  });

  /* --------------------------- Accept timeout (OD-7) --------------------------- */

  it("times out unaccepted paid orders only when ORDER_ACCEPT_TIMEOUT_MINUTES is set, and refunds them", async () => {
    const placed = await place();
    await paySim(placed.payment.reference);
    await age(placed.order.id, "updated_at", 30);
    expect(await timeoutUnacceptedOrders()).toBe(0); // unset = disabled

    useEnv({ ORDER_ACCEPT_TIMEOUT_MINUTES: "20" });
    expect(await timeoutUnacceptedOrders()).toBe(1);
    expect(await timeoutUnacceptedOrders()).toBe(0);
    await processOutbox(); // executes the refund, which queues the refund.processed notification
    await processOutbox();
    expect(await order(placed.order.id)).toMatchObject({ orderStatus: "timed_out", paymentStatus: "refunded" });
    const refunds = await db().select().from(refundsTable).where(eq(refundsTable.orderId, placed.order.id));
    expect(refunds).toHaveLength(1);
    const notes = await db().select().from(notificationsTable).where(eq(notificationsTable.orderId, placed.order.id));
    expect(notes.map((n) => n.title).sort()).toEqual([
      `New paid order ${placed.order.reference}`,
      `Order ${placed.order.reference} was not accepted`,
      `Refund for ${placed.order.reference} processed`,
    ]);
  });

  /* -------------------------- Refund guard (EG-9) -------------------------- */

  const paystackPaidOrder = async () => {
    useEnv({ PAYMENTS_MODE: "paystack" });
    stubPaystack();
    const placed = await place();
    const row = await order(placed.order.id);
    await markPaid(placed.payment.reference, {
      provider: "paystack",
      providerEventId: `charge.success:${randomUUID()}`,
      eventType: "charge.success",
      amountKobo: row.totalKobo,
      currency: "NGN",
    });
    return { placed, row };
  };
  const adminRefund = (orderId: string) => post(`/v1/admin/orders/${orderId}/refund`, { reason: "Wrong order", idempotencyKey: randomUUID() }, "admin-nneka");
  const refundRow = async (orderId: string) => one(await db().select().from(refundsTable).where(eq(refundsTable.orderId, orderId)));

  it("adopts an existing Paystack refund instead of submitting a duplicate", async () => {
    const { placed, row } = await paystackPaidOrder();
    const calls = stubPaystack({
      verify: { id: 4242, status: "success", amount: row.totalKobo, currency: "NGN", reference: placed.payment.reference },
      refunds: [
        { id: 700, amount: row.totalKobo, status: "failed" },
        { id: 777, amount: row.totalKobo, status: "pending" },
      ],
    });
    expect((await adminRefund(placed.order.id)).statusCode).toBe(202);
    expect(calls.some((c) => c.url.includes("/refund?transaction=4242"))).toBe(true);
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/refund"))).toBe(false);
    expect(await refundRow(placed.order.id)).toMatchObject({ status: "processing", providerRefundId: "777" });
  });

  it("finalises an adopted refund that Paystack already processed", async () => {
    const { placed, row } = await paystackPaidOrder();
    stubPaystack({
      verify: { id: 4343, status: "success", amount: row.totalKobo, currency: "NGN", reference: placed.payment.reference },
      refunds: [{ id: 888, amount: 1, status: "processed", merchant_note: "" }, { id: 889, amount: row.totalKobo, status: "processed" }],
    });
    expect((await adminRefund(placed.order.id)).json<RefundResponse>().refund.status).toBe("processed");
    expect((await refundRow(placed.order.id)).providerRefundId).toBe("889");
    expect((await order(placed.order.id)).paymentStatus).toBe("refunded");
  });

  it("submits a new refund tagged with our id when none exists", async () => {
    const { placed, row } = await paystackPaidOrder();
    const calls = stubPaystack({
      verify: { id: 4444, status: "success", amount: row.totalKobo, currency: "NGN", reference: placed.payment.reference },
      refunds: [],
      createdRefund: { id: 901, status: "pending" },
    });
    await adminRefund(placed.order.id);
    const refund = await refundRow(placed.order.id);
    const create = calls.find((c) => c.method === "POST" && c.url.endsWith("/refund"));
    expect(create?.body).toMatchObject({ amount: row.totalKobo, merchant_note: `mealhrs-refund:${refund.id}` });
    expect(refund).toMatchObject({ status: "processing", providerRefundId: "901" });
  });

  /* --------------------------- Notifications (EG-16) --------------------------- */

  it("creates notifications once per event and serves them to the recipient only", async () => {
    const placed = await place();
    await paySim(placed.payment.reference);
    await processOutbox();
    await processOutbox();
    const paidRow = one(await db().select().from(outboxTable).where(eq(outboxTable.dedupeKey, `order.paid:${placed.order.id}`)));
    expect(await notifyFromOutbox(paidRow)).toBe(0); // a retry of the same event creates nothing

    const forVendor = await db()
      .select()
      .from(notificationsTable)
      .where(and(eq(notificationsTable.orderId, placed.order.id), eq(notificationsTable.userId, "vendor-owner-amaka")));
    expect(forVendor).toHaveLength(1);
    expect(forVendor[0]).toMatchObject({ kind: "order_paid", title: `New paid order ${placed.order.reference}` });

    expect((await move(placed.order.id, "accept")).statusCode).toBe(200);
    await processOutbox();
    expect((await get("/v1/notifications")).statusCode).toBe(401);
    const mine = (await get("/v1/notifications", "customer-teni")).json<NotificationsResponse>();
    const accepted = present(mine.items.find((n) => n.orderId === placed.order.id));
    expect(accepted).toMatchObject({ kind: "order_update", title: `Order ${placed.order.reference} accepted`, readAt: null });
    expect(mine.items.every((n) => n.kind !== "order_paid")).toBe(true);

    expect((await post(`/v1/notifications/${accepted.id}/read`, {}, "customer-chidera")).statusCode).toBe(404);
    expect((await post(`/v1/notifications/${accepted.id}/read`, {}, "customer-teni")).statusCode).toBe(204);
    const after = (await get("/v1/notifications", "customer-teni")).json<NotificationsResponse>();
    expect(present(after.items.find((n) => n.id === accepted.id)).readAt).not.toBeNull();
  });

  /* ------------------------- Reconciliation runs (EG-1) ------------------------- */

  it("persists one reconciliation run per day and records provider errors", async () => {
    const run = await runDailyReconcile(new Date("2026-12-20T08:00:00Z"));
    expect(run).toMatchObject({ runDate: "2026-12-19", status: "ok", mode: "simulator", mismatchCount: 0 });
    expect(await runDailyReconcile(new Date("2026-12-20T09:00:00Z"))).toBeNull();

    useEnv({ PAYMENTS_MODE: "paystack" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const failed = await runDailyReconcile(new Date("2026-12-21T08:00:00Z"));
    expect(failed).toMatchObject({ runDate: "2026-12-20", status: "error" });
    expect(await runDailyReconcile(new Date("2026-12-21T08:05:00Z"))).toBeNull(); // retried only after an hour
    const rows = await db().select().from(reconciliationRunsTable);
    expect(rows).toHaveLength(2);
  });

  it("isolates a failing job from the rest of the tick", async () => {
    const ran: string[] = [];
    const results = await runWorkerTick({
      broken: async () => {
        throw new Error("boom");
      },
      fine: async () => ran.push("fine"),
    });
    expect(results.broken).toEqual({ error: "boom" });
    expect(ran).toEqual(["fine"]);
  });

  /* ------------------------------ Payouts (EG-8) ------------------------------ */

  it("keeps every payout endpoint 403 feature_disabled while FEATURE_PAYOUTS is off", async () => {
    for (const res of [
      await get("/v1/vendor/balance", "vendor-owner-amaka"),
      await get("/v1/vendor/payouts", "vendor-owner-amaka"),
      await get("/v1/admin/payout-batches", "admin-nneka"),
      await post("/v1/admin/payout-batches", { idempotencyKey: randomUUID() }, "admin-nneka"),
      await post("/v1/admin/payout-batches/x/execute", {}, "admin-nneka"),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.json<ApiError>().error.code).toBe("feature_disabled");
    }
    expect((await get("/v1/vendor/balance", "customer-teni")).statusCode).toBe(403);
    expect((await get("/v1/vendor/balance")).statusCode).toBe(401);
  });

  it("books commission from COMMISSION_BPS and keeps the ledger balanced", async () => {
    useEnv({ COMMISSION_BPS: "1000" });
    const placed = await place();
    await paySim(placed.payment.reference);
    const row = await order(placed.order.id);
    const ledger = await db().select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.orderId, row.id));
    const amount = (account: string) => ledger.find((e) => e.account === account)?.amountKobo;
    expect(amount("platform_commission")).toBe(row.subtotalKobo / 10);
    expect(amount("vendor_payable")).toBe(row.subtotalKobo - row.subtotalKobo / 10);
    const net = ledger.reduce((s, e) => s + (e.direction === "debit" ? e.amountKobo : -e.amountKobo), 0);
    expect(net).toBe(0);
  });

  it("computes balances from the ledger and creates idempotent draft batches; execution stays off (OD-1)", async () => {
    useEnv({ FEATURE_PAYOUTS: "true" });
    const placed = await place({ tipKobo: 20_000 });
    await paySim(placed.payment.reference);
    const row = await order(placed.order.id);
    const before = (await get("/v1/vendor/balance", "vendor-owner-amaka")).json<VendorBalance>();
    expect(before.currency).toBe("NGN");
    expect(before.pendingKobo).toBeGreaterThanOrEqual(row.subtotalKobo + row.tipKobo);

    for (const event of ["accept", "start_preparing", "mark_ready", "dispatch", "complete"]) {
      expect((await move(placed.order.id, event)).statusCode).toBe(200);
    }
    const delivered = (await get("/v1/vendor/balance", "vendor-owner-amaka")).json<VendorBalance>();
    expect(delivered.availableKobo).toBe(before.availableKobo + row.subtotalKobo + row.tipKobo);
    expect(delivered.pendingKobo).toBe(before.pendingKobo - row.subtotalKobo - row.tipKobo);

    const key = randomUUID();
    const first = await post("/v1/admin/payout-batches", { idempotencyKey: key }, "admin-nneka");
    expect(first.statusCode).toBe(201);
    const batch = first.json<PayoutBatchResponse>().batch;
    expect(batch.status).toBe("draft");
    expect(batch.lines.find((l) => l.vendorId === "vendor-amaka")).toMatchObject({ amountKobo: delivered.availableKobo, status: "draft" });

    const replay = await post("/v1/admin/payout-batches", { idempotencyKey: key }, "admin-nneka");
    expect(replay.statusCode).toBe(200);
    expect(replay.json<PayoutBatchResponse>().batch.id).toBe(batch.id);
    const next = await post("/v1/admin/payout-batches", { idempotencyKey: randomUUID() }, "admin-nneka");
    expect(next.json<PayoutBatchResponse>().batch.lines).toEqual([]); // nothing is batched twice
    expect((await get("/v1/vendor/balance", "vendor-owner-amaka")).json<VendorBalance>().availableKobo).toBe(0);

    const lines = (await get("/v1/vendor/payouts", "vendor-owner-amaka")).json<PayoutLinesResponse>();
    expect(lines.items.map((l) => l.batchId)).toEqual([batch.id]);
    expect((await get("/v1/admin/payout-batches", "admin-nneka")).json<PayoutBatchesResponse>().items).toHaveLength(2);
    expect((await post("/v1/admin/payout-batches", { idempotencyKey: randomUUID() }, "vendor-owner-amaka")).statusCode).toBe(403);

    const execute = await post(`/v1/admin/payout-batches/${batch.id}/execute`, {}, "admin-nneka");
    expect(execute.statusCode).toBe(403);
    expect(execute.json<ApiError>().error).toMatchObject({
      code: "feature_disabled",
      message: "Payout execution is not available until the settlement model is approved",
    });
  });
});
