// Termii smoke test (OPS-6): checks the API key against the balance endpoint. Sends no SMS.
// Usage: TERMII_API_KEY=... node scripts/smoke/termii.ts
const key = process.env.TERMII_API_KEY ?? "";
if (!key) {
  console.log("SKIP termii: TERMII_API_KEY not set.");
  process.exit(0);
}

const res = await fetch(`https://api.ng.termii.com/api/get-balance?api_key=${encodeURIComponent(key)}`);
const body = (await res.json().catch(() => ({}))) as { balance?: number; currency?: string; message?: string };
if (!res.ok || typeof body.balance !== "number") {
  console.error(`FAIL termii: HTTP ${res.status} ${body.message ?? ""}`);
  process.exit(1);
}
console.log(`ok balance: ${body.balance} ${body.currency ?? ""}`);
if (body.balance <= 0) console.warn("WARN termii: balance is zero; OTP SMS will fail.");
console.log("PASS termii");
