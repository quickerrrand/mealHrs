import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { Order } from "@mealhrs/domain";
import type { Quote } from "@mealhrs/contracts";

/**
 * Q-1: the whole money flow through the real UI of a production web build against the real API (simulator
 * payments, dev OTP codes), on a freshly seeded database. Server truth is checked through the API
 * with each actor's own session token at every step, not just from page text.
 */

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4000";
// Seeded accounts (apps/api/src/db/seed.ts): reserved, non-dialable +23480000000NN numbers.
const VENDOR_PHONE = "08000000005"; // Amaka Eze, vendor-amaka
const ADMIN_PHONE = "08000000004"; // Nneka Okafor, admin
// A fresh reserved number per run (100–999 never collides with the seeded 001–006).
const CUSTOMER_PHONE = `08000000${String(100 + (Date.now() % 900)).padStart(3, "0")}`;
const CUSTOMER_NAME = "Q1 Fullstack Customer";
const STREET = "12 Test Close, off Ikotun Road";

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

async function api<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  expect(response.ok, `${init.method ?? "GET"} ${path} → ${response.status} ${text}`).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

/** The API session token the web server stored in its httpOnly cookie. */
async function sessionToken(context: BrowserContext): Promise<string> {
  const cookie = (await context.cookies()).find((c) => c.name === "mh_session");
  expect(cookie, "mh_session cookie after sign-in").toBeTruthy();
  return decodeURIComponent(cookie!.value);
}

/** Phone OTP through the real auth screen; the dev code is shown only by a non-production API (AUTH_DEV_CODES=1). */
async function signIn(page: Page, phone: string, next: string, createName?: string) {
  await page.goto(`/auth?next=${encodeURIComponent(next)}`);
  if (createName) {
    // Retried: a click that lands before hydration is lost.
    await expect(async () => {
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible({ timeout: 1_000 });
    }).toPass();
  }
  // getByRole skips the hidden copy React streams in before swapping it into place.
  await page.getByRole("textbox", { name: "Phone number" }).fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  const devCode = page.getByText(/Development code: \d{6}/);
  await expect(devCode).toBeVisible();
  const code = /(\d{6})/.exec((await devCode.textContent()) ?? "")![1]!;
  if (createName) await page.getByRole("textbox", { name: "Your name" }).fill(createName);
  await page.getByRole("textbox", { name: "6-digit code" }).fill(code);
  await page.getByRole("button", { name: createName ? "Create account" : "Sign in", exact: true }).last().click();
  await expect(page).toHaveURL((url) => url.pathname === next);
}

async function newActor(browser: Browser) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL! });
  return { context, page: await context.newPage() };
}

test("customer pays, kitchen fulfils, admin refunds — all server-confirmed", async ({ browser }) => {
  const customer = await newActor(browser);
  let customerToken = "";
  let order!: Order;
  let quotedTotal = 0;
  let paymentReference = "";

  await test.step("1. a new customer creates an account with a phone OTP", async () => {
    await signIn(customer.page, CUSTOMER_PHONE, "/discover", CUSTOMER_NAME);
    customerToken = await sessionToken(customer.context);
    const { user } = await api<{ user: { role: string; phone: string; name: string } }>(customerToken, "/v1/auth/me");
    expect(user).toMatchObject({ role: "customer", phone: `+234${CUSTOMER_PHONE.slice(1)}`, name: CUSTOMER_NAME });
    expect(await api<Order[]>(customerToken, "/v1/orders")).toEqual([]);
  });

  await test.step("2. browse to a seeded kitchen, add a dish, get the server quote for delivery and check out", async () => {
    const { page } = customer;
    await page.goto("/k/amakas-kitchen");
    await page.getByRole("tab", { name: "Menu" }).click();
    await page.getByRole("tabpanel").getByRole("link", { name: /Jollof/ }).first().click();
    await expect(page).toHaveURL(/\/dishes\//);
    await page.getByRole("button", { name: "Add to order" }).click();
    await expect(page.getByRole("link", { name: "Cart with 1 item" })).toBeVisible();

    await page.goto("/cart");
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await page.getByRole("radio", { name: /Vendor delivery/ }).check();
    await page.getByRole("combobox", { name: "Delivery area" }).selectOption({ label: "Ikotun" });
    await page.getByLabel("Street address").fill(STREET);
    const payNow = page.locator(".commerce-money-row.commerce-total strong");
    await expect(payNow).toHaveText(/₦/);
    const shown = (await payNow.textContent())!;

    // The same cart priced by the API directly must give the total the page shows.
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("mealhrs-cart") ?? "null") as { state: { cart: { vendorId: string; items: { offerId: string; quantity: number }[] } } } | null);
    expect(cart?.state.cart.items).toHaveLength(1);
    const quote = await api<Quote>(customerToken, "/v1/checkout/quote", {
      method: "POST",
      body: {
        vendorId: cart!.state.cart.vendorId,
        orderingMode: "immediate",
        fulfillmentMode: "delivery",
        areaId: "area-ikotun",
        items: cart!.state.cart.items.map((item) => ({ offerId: item.offerId, quantity: item.quantity })),
      },
    });
    expect(quote.issues).toEqual([]);
    expect(quote.eligibility.status).toBe("eligible");
    expect(quote.deliveryFeeKobo).toBeGreaterThan(0);
    expect(quote.totalKobo).toBe(quote.subtotalKobo + quote.deliveryFeeKobo + quote.serviceFeeKobo + quote.tipKobo);
    expect(shown).toBe(naira(quote.totalKobo));
    quotedTotal = quote.totalKobo;

    await page.getByRole("button", { name: /^Pay ₦[\d,.]+ with Paystack$|^Continue to (simulated )?payment$/ }).click();
    await expect(page).toHaveURL(/\/checkout\/payment-result\?reference=.+&simulated=1/);
    paymentReference = new URL(page.url()).searchParams.get("reference")!;

    const orders = await api<Order[]>(customerToken, "/v1/orders");
    expect(orders).toHaveLength(1);
    order = orders[0]!;
    expect(order).toMatchObject({ vendorId: "vendor-amaka", fulfillmentMode: "delivery", paymentStatus: "pending", orderStatus: "pending_vendor" });
    expect(Math.round(order.total.amount * 100)).toBe(quotedTotal);
    expect(order.deliveryAddress).toContain(STREET);
  });

  await test.step("3. the simulated payment completes and the receipt shows the server total", async () => {
    const { page } = customer;
    await page.getByRole("button", { name: "Simulate successful payment" }).click();
    await expect(page.getByRole("heading", { name: "Payment confirmed" })).toBeVisible();
    const status = await api<{ paymentStatus: string; orderStatus: string; orderId: string }>(customerToken, `/v1/payments/${encodeURIComponent(paymentReference)}/status`);
    expect(status).toMatchObject({ orderId: order.id, paymentStatus: "paid", orderStatus: "pending_vendor" });

    await page.getByRole("link", { name: "View order confirmation" }).click();
    await expect(page.getByRole("heading", { name: "Amaka's Kitchen has your order" })).toBeVisible();
    await expect(page.getByText(naira(quotedTotal)).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Cart with 0 items" })).toBeVisible();
  });

  await test.step("4. the seeded vendor accepts, prepares, dispatches and delivers it in the vendor UI", async () => {
    const vendor = await newActor(browser);
    await signIn(vendor.page, VENDOR_PHONE, "/vendor/orders");
    const vendorToken = await sessionToken(vendor.context);
    const { page } = vendor;
    await page.getByRole("textbox", { name: "Search immediate orders" }).fill(order.reference);
    const row = page.locator("article").filter({ hasText: order.reference });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(naira(quotedTotal));
    const steps: readonly [string, Partial<Order>][] = [
      ["Accept", { orderStatus: "confirmed" }],
      ["Start preparing", { orderStatus: "preparing" }],
      ["Mark ready", { orderStatus: "ready" }],
      ["Dispatch", { fulfillmentStatus: "out_for_delivery" }],
      ["Mark delivered", { fulfillmentStatus: "delivered" }],
    ];
    for (const [action, expected] of steps) {
      await row.getByRole("button", { name: action, exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: order.reference })).toContainText("is now");
      await expect.poll(async () => api<Order>(vendorToken, `/v1/orders/${order.id}`)).toMatchObject(expected);
    }
    await vendor.context.close();
  });

  await test.step("5. the customer sees the order delivered", async () => {
    const { page } = customer;
    await page.goto(`/orders/${order.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Delivered" })).toBeVisible();
    const fresh = await api<Order>(customerToken, `/v1/orders/${order.id}`);
    expect(fresh).toMatchObject({ paymentStatus: "paid", fulfillmentStatus: "delivered" });
  });

  await test.step("6. the seeded admin issues a full refund in the admin UI and the order ends refunded", async () => {
    const admin = await newActor(browser);
    await signIn(admin.page, ADMIN_PHONE, "/admin/orders");
    const adminToken = await sessionToken(admin.context);
    const { page } = admin;
    const row = page.locator("article").filter({ hasText: `Ref: ${order.reference}` });
    await row.getByRole("button", { name: "Order manifest" }).click();
    await page.getByRole("button", { name: "Refund order…" }).click();
    await page.getByLabel("Full refund").check();
    await page.getByLabel("Reason").fill("Q1 end-to-end refund");
    await page.getByRole("button", { name: "Confirm refund" }).click();
    // services/refunds.ts + routes/admin-money.ts: the request makes the order refund_pending, then the route runs
    // the outbox at once; a simulator refund has no provider money to return, so it is `processed` in that same
    // request and a full refund leaves the order `refunded` (no worker needed).
    await expect(page.getByRole("status").filter({ hasText: "Refund" })).toHaveText(`Refund processed for Order #${order.reference} (${naira(quotedTotal)}).`);
    expect(await api<Order>(adminToken, `/v1/orders/${order.id}`)).toMatchObject({ paymentStatus: "refunded", fulfillmentStatus: "delivered" });
    await admin.context.close();

    await customer.page.goto(`/orders/${order.id}`);
    await expect(customer.page.getByText("Refunded", { exact: true }).first()).toBeVisible();
    expect(await api<Order>(customerToken, `/v1/orders/${order.id}`)).toMatchObject({ paymentStatus: "refunded", fulfillmentStatus: "delivered" });
  });

  await customer.context.close();
});
