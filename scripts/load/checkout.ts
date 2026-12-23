// Q-2 load test: N customers race quote + checkout for one Meal Drop with limited portions, then pay
// with duplicated completions (simulator) and duplicated signed Paystack webhooks.
// Asserts: no 5xx, no oversell, idempotent checkout, exactly-once payment (ledger/outbox via psql when DATABASE_URL is set).
//
// Run against an API in simulator mode on real Postgres, with TRUST_PROXY=1 so each customer gets its own
// rate-limit bucket via X-Forwarded-For, and PAYSTACK_SECRET_KEY=<any test value> to exercise the webhook:
//   API_URL=http://127.0.0.1:4000 CUSTOMERS=60 WEBHOOK_SECRET=<same value> DATABASE_URL=postgres://... node scripts/load/checkout.ts
// Never point this at production: it signs in synthetic customers and creates orders.
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const API = (process.env.API_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const CUSTOMERS = Number(process.env.CUSTOMERS ?? 40);
const DROP_ID = process.env.MEAL_DROP_ID ?? "drop-amaka-sunday";
const QUANTITY = Number(process.env.QUANTITY ?? 1);
const FULFILLMENT = process.env.FULFILLMENT ?? "pickup";
const AREA_ID = process.env.AREA_ID;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const DATABASE_URL = process.env.DATABASE_URL;

type Json = Record<string, unknown>;
type Res = { status: number; body: Json; ms: number };

const failures: string[] = [];
const latencies: Record<string, number[]> = {};
const statusCounts: Record<string, number> = {};
const fail = (msg: string) => failures.push(msg);

async function call(name: string, method: string, path: string, opts: { token?: string; ip?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}): Promise<Res> {
  const started = performance.now();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(opts.body !== undefined || opts.raw !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.ip ? { "x-forwarded-for": opts.ip } : {}),
      ...opts.headers,
    },
    body: opts.raw ?? (opts.body === undefined ? null : JSON.stringify(opts.body)),
  });
  const ms = performance.now() - started;
  const text = await res.text();
  let body: Json = {};
  try {
    body = text ? (JSON.parse(text) as Json) : {};
  } catch {
    body = { text };
  }
  (latencies[name] ??= []).push(ms);
  statusCounts[`${name} ${res.status}`] = (statusCounts[`${name} ${res.status}`] ?? 0) + 1;
  if (res.status >= 500) fail(`${name}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return { status: res.status, body, ms };
}

const p = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0) : 0;
};

async function getDrop() {
  const res = await call("drop", "GET", `/v1/catalog/meal-drops/${DROP_ID}`);
  const drop = res.body.mealDrop as { vendorId: string; totalPortions: number; reservedPortions: number; items: { offerId: string }[] } | undefined;
  if (!drop) throw new Error(`Meal Drop ${DROP_ID} not found (HTTP ${res.status})`);
  return drop;
}

// 1. Setup
const before = await getDrop();
const remaining = before.totalPortions - before.reservedPortions;
const offerId = before.items[0]?.offerId;
if (!offerId) throw new Error("Meal Drop has no items");
const run = String(randomInt(1000, 9999));
console.log(`drop ${DROP_ID}: ${before.reservedPortions}/${before.totalPortions} reserved, ${remaining} left; ${CUSTOMERS} customers x ${QUANTITY}`);

// 2. Sign in every customer (dev OTP codes), each from its own client IP.
const customers = await Promise.all(
  Array.from({ length: CUSTOMERS }, async (_, i) => {
    const phone = `+2347${run}${String(i).padStart(5, "0")}`;
    const ip = `10.${Number(run) % 250}.${Math.floor(i / 250)}.${(i % 250) + 1}`;
    const otp = await call("otp_request", "POST", "/v1/auth/otp/request", { ip, body: { phone } });
    const code = otp.body.devCode;
    if (typeof code !== "string") throw new Error(`no devCode (HTTP ${otp.status}); run the API with AUTH_DEV_CODES=1 NODE_ENV=development`);
    const verify = await call("otp_verify", "POST", "/v1/auth/otp/verify", { ip, body: { phone, code, name: `Load ${i}` } });
    const token = verify.body.sessionToken;
    if (typeof token !== "string") throw new Error(`sign-in failed for customer ${i}: HTTP ${verify.status}`);
    return { i, ip, token };
  }),
);

// 3. The race: everyone quotes and checks out at once; each checkout is sent twice with the same idempotency key.
const input = {
  vendorId: before.vendorId,
  orderingMode: "meal_drop",
  mealDropId: DROP_ID,
  fulfillmentMode: FULFILLMENT,
  ...(AREA_ID ? { areaId: AREA_ID } : {}),
  items: [{ offerId, quantity: QUANTITY }],
};
const started = performance.now();
const results = await Promise.all(
  customers.map(async (c) => {
    const quote = await call("quote", "POST", "/v1/checkout/quote", { token: c.token, ip: c.ip, body: input });
    const idempotencyKey = randomUUID();
    const body = { ...input, idempotencyKey };
    const [a, b] = await Promise.all([
      call("checkout", "POST", "/v1/orders/checkout", { token: c.token, ip: c.ip, body }),
      call("checkout", "POST", "/v1/orders/checkout", { token: c.token, ip: c.ip, body }),
    ]);
    const ok = [a, b].filter((r) => r.status === 200 || r.status === 201);
    const ids = new Set(ok.map((r) => (r.body.order as Json | undefined)?.id));
    if (ids.size > 1) fail(`customer ${c.i}: same idempotency key produced ${ids.size} orders`);
    const winner = ok[0];
    if (!winner) {
      for (const r of [a, b]) if (r.status !== 409) fail(`customer ${c.i}: checkout HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
      return { c, quoteOk: quote.status === 200, order: undefined };
    }
    // Contract: same idempotencyKey + same user -> same order, even when the retry races the original.
    const refused = [a, b].find((r) => r.status !== 200 && r.status !== 201);
    if (refused) fail(`customer ${c.i}: duplicate checkout (same key) got HTTP ${refused.status} ${JSON.stringify(refused.body).slice(0, 120)} while the other created the order`);
    const order = winner.body.order as Json;
    const payment = winner.body.payment as Json;
    return { c, quoteOk: quote.status === 200, order: { id: String(order.id), reference: String(payment.reference) } };
  }),
);
const raceMs = performance.now() - started;
const placed = results.filter((r) => r.order);
console.log(`race: ${placed.length} orders placed, ${results.length - placed.length} refused, ${raceMs.toFixed(0)} ms`);

// 4. Oversell check.
const afterCheckout = await getDrop();
const reservedByRun = placed.length * QUANTITY;
if (reservedByRun > remaining) fail(`oversell: ${reservedByRun} portions placed with only ${remaining} left`);
if (afterCheckout.reservedPortions > afterCheckout.totalPortions) fail(`oversell: reserved ${afterCheckout.reservedPortions} > max ${afterCheckout.totalPortions}`);
if (afterCheckout.reservedPortions !== before.reservedPortions + reservedByRun) {
  fail(`reservation drift: reserved went ${before.reservedPortions} -> ${afterCheckout.reservedPortions}, expected +${reservedByRun}`);
}
if (remaining >= QUANTITY && placed.length === 0) fail("no order succeeded although portions were left");

// 5. Pay every order with duplicated, concurrent completions and (optionally) duplicated signed webhooks.
await Promise.all(
  placed.map(async ({ c, order }) => {
    if (!order) return;
    const statusRes = await call("order", "GET", `/v1/orders/${order.id}`, { token: c.token, ip: c.ip });
    const total = (statusRes.body.total as { amount?: number } | undefined)?.amount;
    const sends: Promise<Res>[] = [1, 2].map(() =>
      call("sim_complete", "POST", `/v1/payments/simulator/${encodeURIComponent(order.reference)}/complete`, { token: c.token, ip: c.ip, body: { outcome: "success" } }),
    );
    if (WEBHOOK_SECRET && typeof total === "number") {
      const raw = JSON.stringify({ event: "charge.success", data: { id: 900000 + c.i, reference: order.reference, status: "success", amount: Math.round(total * 100), currency: "NGN" } });
      const signature = createHmac("sha512", WEBHOOK_SECRET).update(raw).digest("hex");
      for (let k = 0; k < 2; k++) sends.push(call("webhook", "POST", "/v1/payments/paystack/webhook", { raw, headers: { "x-paystack-signature": signature } }));
    }
    await Promise.all(sends);
    const final = await call("pay_status", "GET", `/v1/payments/${encodeURIComponent(order.reference)}/status`, { token: c.token, ip: c.ip });
    if (final.body.paymentStatus !== "paid") fail(`order ${order.id}: paymentStatus ${String(final.body.paymentStatus)} after payment`);
  }),
);

// 6. Exactly-once in the books (optional; needs psql on PATH).
if (DATABASE_URL && placed.length) {
  const ids = placed.map((r) => `'${r.order?.id.replace(/'/g, "''")}'`).join(",");
  const sql = `
    SELECT 'paid_event_not_once', count(*) FROM (SELECT o.id FROM orders o LEFT JOIN order_events e ON e.order_id = o.id AND e.type = 'payment_succeeded'
      WHERE o.id IN (${ids}) GROUP BY o.id HAVING count(e.id) <> 1) x
    UNION ALL SELECT 'ledger_txn_not_once', count(*) FROM (SELECT o.id FROM orders o LEFT JOIN ledger_entries l ON l.order_id = o.id AND l.refund_id IS NULL
      WHERE o.id IN (${ids}) GROUP BY o.id HAVING count(DISTINCT l.transaction_id) <> 1) x
    UNION ALL SELECT 'ledger_unbalanced', count(*) FROM (SELECT transaction_id FROM ledger_entries WHERE order_id IN (${ids})
      GROUP BY transaction_id HAVING sum(CASE direction WHEN 'debit' THEN amount_kobo ELSE -amount_kobo END) <> 0) x
    UNION ALL SELECT 'outbox_paid_not_once', count(*) FROM (SELECT o.id FROM orders o LEFT JOIN outbox ob ON ob.kind = 'order.paid' AND ob.payload->>'orderId' = o.id
      WHERE o.id IN (${ids}) GROUP BY o.id HAVING count(ob.id) <> 1) x
    UNION ALL SELECT 'payment_events', count(*) FROM payment_events pe JOIN orders o ON o.payment_reference = pe.reference WHERE o.id IN (${ids});`;
  const out = execFileSync("psql", [DATABASE_URL, "-At", "-F", "=", "-c", sql], { encoding: "utf8" });
  console.log(`db checks:\n${out.trim()}`);
  for (const line of out.trim().split("\n")) {
    const [name, count] = line.split("=");
    if (name !== "payment_events" && count !== "0") fail(`db: ${name} = ${count}`);
  }
}

// 7. Report
console.log("status counts:", JSON.stringify(statusCounts));
for (const [name, xs] of Object.entries(latencies)) {
  console.log(`${name.padEnd(13)} n=${String(xs.length).padStart(4)} p50=${p(xs, 0.5).toFixed(0)}ms p95=${p(xs, 0.95).toFixed(0)}ms max=${Math.max(...xs).toFixed(0)}ms`);
}
const finalDrop = await getDrop();
console.log(`drop after run: ${finalDrop.reservedPortions}/${finalDrop.totalPortions} reserved`);
if (failures.length) {
  console.error(`FAIL (${failures.length}):\n- ${failures.slice(0, 30).join("\n- ")}`);
  process.exit(1);
}
console.log("PASS");
