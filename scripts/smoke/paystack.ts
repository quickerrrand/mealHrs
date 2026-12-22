// Paystack sandbox smoke test (OPS-6): initialize a ₦100 test transaction, then verify it.
// Usage: PAYSTACK_SECRET_KEY=sk_test_... node scripts/smoke/paystack.ts
// Refuses live keys; exits 0 with a SKIP line when no test key is set. Nothing is charged.
import { randomUUID } from "node:crypto";

const key = process.env.PAYSTACK_SECRET_KEY ?? "";
if (!key.startsWith("sk_test_")) {
  console.log(key ? "SKIP paystack: PAYSTACK_SECRET_KEY is not a test key (sk_test_…); refusing to call with a live key." : "SKIP paystack: PAYSTACK_SECRET_KEY not set.");
  process.exit(0);
}

type PaystackResponse = { status: boolean; message: string; data?: Record<string, unknown> };

async function call(path: string, init?: RequestInit): Promise<PaystackResponse> {
  const res = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
  });
  const body = (await res.json()) as PaystackResponse;
  if (!res.ok || !body.status) throw new Error(`${path} -> HTTP ${res.status}: ${body.message}`);
  return body;
}

const reference = `smoke-${randomUUID()}`;
const init = await call("/transaction/initialize", {
  method: "POST",
  body: JSON.stringify({ email: "smoke-test@example.com", amount: 10000, currency: "NGN", reference }),
});
if (typeof init.data?.authorization_url !== "string") throw new Error("initialize returned no authorization_url");
console.log(`ok initialize: ${reference}`);

const verify = await call(`/transaction/verify/${encodeURIComponent(reference)}`);
if (verify.data?.reference !== reference) throw new Error("verify returned a different reference");
// An unpaid test transaction reports "abandoned" (or "ongoing"); it must never read "success".
if (verify.data?.status === "success") throw new Error("unpaid transaction verified as success");
console.log(`ok verify: status=${String(verify.data?.status)} amount=${String(verify.data?.amount)}`);
console.log("PASS paystack");
