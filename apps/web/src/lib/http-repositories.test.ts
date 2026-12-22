import { describe, expect, it, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { createHttpRepositories } from "./http-repositories";
import { asAreaId, asOfferId, asOrderId, asVendorId } from "@mealhrs/domain";
import { vendors } from "@mealhrs/mocks";

const amaka = vendors[0]!;

describe("createHttpRepositories: Typed HTTP Repository Adapter", () => {
  let server: http.Server;
  let serverUrl: string;
  const requests: { url: string; method: string }[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      requests.push({ url: req.url ?? "", method: req.method ?? "GET" });

      if (req.url?.startsWith("/v1/discovery/feed")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ items: [], nextCursor: "2" }));
        return;
      }

      if (req.url?.startsWith("/v1/discovery/search")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ dishes: [], vendors: [], posts: [] }));
        return;
      }

      if (req.url === "/v1/discovery/saved-posts") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([]));
        return;
      }

      if (req.url === "/v1/discovery/followed-vendors") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([]));
        return;
      }

      if (req.url === "/v1/catalog/meals") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([]));
        return;
      }

      if (req.url === "/v1/catalog/vendors/amakas-kitchen") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(amaka));
        return;
      }

      if (req.url === "/v1/catalog/vendors/drifted") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "vendor-amaka", slug: "amakas-kitchen", name: "Amaka's Kitchen" }));
        return;
      }

      if (req.url === "/v1/catalog/vendors/not-found") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Vendor not found" }));
        return;
      }

      if (req.url?.startsWith("/v1/delivery/eligibility")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "eligible", vendorId: "vendor-amaka", areaId: "area-ikotun", deliveryFee: { amount: 800, currency: "NGN" }, estimate: "35–50 min" }));
        return;
      }

      if (req.url === "/v1/admin/dashboard") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ access: { name: "Nneka Okafor", role: "super_admin" } }));
        return;
      }

      if (req.url === "/v1/server-error") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Internal server error" }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (typeof addr === "object" && addr) {
          serverUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("discovery.getFeed: passes mode, areaId, and cursor parameters", async () => {
    const repos = createHttpRepositories(serverUrl);
    const result = await repos.discovery.getFeed({
      mode: "explore_nigeria",
      areaId: asAreaId("area-ikotun"),
      cursor: "1",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.nextCursor).toBe("2");
    }

    const lastReq = requests[requests.length - 1];
    expect(lastReq?.url).toContain("mode=explore_nigeria");
    expect(lastReq?.url).toContain("areaId=area-ikotun");
    expect(lastReq?.url).toContain("cursor=1");
  });

  it("discovery.search: properly encodes search query and areaId", async () => {
    const repos = createHttpRepositories(serverUrl);
    const result = await repos.discovery.search({
      query: "party jollof & dodo",
      areaId: asAreaId("area-ikotun"),
    });

    expect(result.ok).toBe(true);
    const lastReq = requests[requests.length - 1];
    expect(lastReq?.url).toContain("party+jollof+%26+dodo");
    expect(lastReq?.url).toContain("areaId=area-ikotun");
  });

  it("catalog.getVendorBySlug: returns ok on success and fail with not_found on 404", async () => {
    const repos = createHttpRepositories(serverUrl);

    const successResult = await repos.catalog.getVendorBySlug("amakas-kitchen");
    expect(successResult.ok).toBe(true);
    if (successResult.ok) {
      expect(successResult.data.name).toBe("Amaka's Kitchen");
    }

    const notFoundResult = await repos.catalog.getVendorBySlug("not-found");
    expect(notFoundResult.ok).toBe(false);
    if (!notFoundResult.ok) {
      expect(notFoundResult.error.code).toBe("not_found");
      expect(notFoundResult.error.retryable).toBe(false);
    }
  });

  it("EG-11: rejects a legacy read whose shape drifted from the contract", async () => {
    const repos = createHttpRepositories(serverUrl);
    const result = await repos.catalog.getVendorBySlug("drifted");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "invalid", message: "Unexpected response shape from /v1/catalog/vendors/drifted" });
  });

  it("delivery.checkEligibility: checks delivery eligibility parameters", async () => {
    const repos = createHttpRepositories(serverUrl);
    const result = await repos.delivery.checkEligibility({
      vendorId: asVendorId("vendor-amaka"),
      areaId: asAreaId("area-ikotun"),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("eligible");
    }
  });

  it("admin.getDashboard: fetches Super Admin overview snapshot", async () => {
    const repos = createHttpRepositories(serverUrl);
    const result = await repos.admin.getDashboard();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.access.name).toBe("Nneka Okafor");
    }
  });

  it("handles network failures gracefully with retryable network error", async () => {
    // Points to an unopened port
    const repos = createHttpRepositories("http://127.0.0.1:59999");
    const result = await repos.discovery.getFeed({
      mode: "explore_nigeria",
      areaId: asAreaId("area-ikotun"),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("network");
      expect(result.error.retryable).toBe(true);
    }
  });
});

describe("createHttpRepositories: session, errors and validated commerce endpoints", () => {
  let server: http.Server;
  let serverUrl: string;
  const seen: { url: string; method: string; authorization?: string; forwardedFor?: string; body: string }[] = [];
  const validCheckout = { order: { id: "order-1" }, payment: { provider: "paystack", authorizationUrl: "https://checkout.paystack.com/abc", reference: "MH-1" } };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        seen.push({ url: req.url ?? "", method: req.method ?? "", body, ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}), ...(typeof req.headers["x-forwarded-for"] === "string" ? { forwardedFor: req.headers["x-forwarded-for"] } : {}) });
        const json = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
        if (req.url === "/v1/orders/checkout" && body.includes("conflict-key")) return json(409, { error: { code: "checkout_issues", message: "Issues", issues: [{ code: "sold_out", offerId: "offer-1", message: "Sold out" }] } });
        if (req.url === "/v1/orders/checkout") return json(201, validCheckout);
        if (req.url === "/v1/payments/MH-1/status") return json(200, { reference: "MH-1", orderId: "order-1", paymentStatus: "pending", orderStatus: "pending_vendor" });
        if (req.url === "/v1/payments/bad/status") return json(200, { paymentStatus: "success" });
        if (req.url === "/v1/auth/me") return json(401, { error: { code: "unauthenticated", message: "Sign in" } });
        if (req.url === "/v1/auth/logout") { res.writeHead(204); res.end(); return; }
        json(404, { error: { code: "not_found", message: "Missing" } });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (typeof addr === "object" && addr) serverUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    }));
  });
  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

  const checkoutInput = (idempotencyKey: string) => ({
    vendorId: asVendorId("vendor-amaka"),
    orderingMode: "immediate" as const,
    fulfillmentMode: "pickup" as const,
    items: [{ offerId: asOfferId("offer-1"), quantity: 1 }],
    idempotencyKey,
  });

  it("forwards the session token as Bearer and the visitor IP on every call", async () => {
    const repos = createHttpRepositories(serverUrl, async () => "token-abc", async () => "203.0.113.7");
    const result = await repos.commerce.checkout(checkoutInput("6f1c8a52-1d7e-4f0a-9d3c-0f3c2a8b9e11"));
    expect(result.ok && result.data.payment.reference).toBe("MH-1");
    const last = seen[seen.length - 1]!;
    expect(last).toMatchObject({ url: "/v1/orders/checkout", method: "POST", authorization: "Bearer token-abc", forwardedFor: "203.0.113.7" });
    expect(last.body).not.toMatch(/totalNgn|customerName|customerEmail/);
  });

  it("omits Authorization and X-Forwarded-For when there is no session or IP", async () => {
    const repos = createHttpRepositories(serverUrl, async () => undefined, async () => undefined);
    await repos.commerce.getPaymentStatus("MH-1");
    const last = seen[seen.length - 1]!;
    expect(last.authorization).toBeUndefined();
    expect(last.forwardedFor).toBeUndefined();
  });

  it("maps ApiError bodies, including checkout issues", async () => {
    const repos = createHttpRepositories(serverUrl, async () => undefined, async () => undefined);
    const result = await repos.commerce.checkout(checkoutInput("conflict-key"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatchObject({ code: "conflict", apiCode: "checkout_issues" });
      expect(result.error.issues?.[0]?.code).toBe("sold_out");
    }
  });

  it("rejects responses that do not match the contract schema", async () => {
    const repos = createHttpRepositories(serverUrl, async () => undefined, async () => undefined);
    expect((await repos.commerce.getPaymentStatus("MH-1")).ok).toBe(true);
    expect((await repos.commerce.getPaymentStatus("bad")).ok).toBe(false);
  });

  it("treats 401 from /auth/me as signed out and handles 204 logout", async () => {
    const repos = createHttpRepositories(serverUrl, async () => "expired", async () => undefined);
    const me = await repos.auth.getMe();
    expect(me.ok && me.data).toBeNull();
    expect((await repos.auth.logout()).ok).toBe(true);
  });
});

describe("createHttpRepositories: Phase 4 customer endpoints", () => {
  let server: http.Server;
  let serverUrl: string;
  const seen: { url: string; method: string; body: string }[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        seen.push({ url: req.url ?? "", method: req.method ?? "", body });
        const json = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
        if (req.url === "/v1/discovery/follows/vendor-amaka" || req.url === "/v1/account/addresses/a1" || req.url === "/v1/notifications/n1/read") { res.writeHead(204); res.end(); return; }
        if (req.url === "/v1/orders/order-1/review") return json(201, { review: { id: "r1", authorName: "Ada O.", rating: 5, comment: "Great", createdAt: "2026-12-01T10:00:00.000Z" } });
        if (req.url === "/v1/orders/order-2/review") return json(409, { error: { code: "conflict", message: "You have already reviewed this order." } });
        if (req.url === "/v1/support/cases") return json(200, { items: [{ id: "c1", orderId: null, orderReference: null, category: "other", message: "Help please", status: "open", resolution: null, resolutionNote: null, refundId: null, createdAt: "2026-12-01T10:00:00.000Z", resolvedAt: null }] });
        if (req.url === "/v1/account/addresses/a2") return json(200, { id: "a2", label: "Work", line1: "18 Allen Avenue", areaId: "area-ikeja", areaName: "Ikeja", isDefault: true });
        json(404, { error: { code: "not_found", message: "Missing" } });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (typeof addr === "object" && addr) serverUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    }));
  });
  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

  const repos = () => createHttpRepositories(serverUrl, async () => "token", async () => undefined).customer;

  it("uses PUT/DELETE for follows and POST for notification reads, all 204", async () => {
    expect((await repos().setVendorFollowed(asVendorId("vendor-amaka"), true)).ok).toBe(true);
    expect((await repos().setVendorFollowed(asVendorId("vendor-amaka"), false)).ok).toBe(true);
    expect((await repos().deleteAddress("a1")).ok).toBe(true);
    expect((await repos().markNotificationRead("n1")).ok).toBe(true);
    expect(seen.slice(-4).map((r) => `${r.method} ${r.url}`)).toEqual([
      "PUT /v1/discovery/follows/vendor-amaka",
      "DELETE /v1/discovery/follows/vendor-amaka",
      "DELETE /v1/account/addresses/a1",
      "POST /v1/notifications/n1/read",
    ]);
  });

  it("unwraps review, case list and default-address envelopes with their schemas", async () => {
    const review = await repos().submitReview(asOrderId("order-1"), { rating: 5, comment: "Great" });
    expect(review.ok && review.data.authorName).toBe("Ada O.");
    expect(seen[seen.length - 1]).toMatchObject({ method: "POST", body: JSON.stringify({ rating: 5, comment: "Great" }) });
    const cases = await repos().listSupportCases();
    expect(cases.ok && cases.data[0]?.status).toBe("open");
    const address = await repos().setDefaultAddress("a2");
    expect(address.ok && address.data.isDefault).toBe(true);
    expect(seen[seen.length - 1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ isDefault: true }) });
  });

  it("keeps the API conflict message for duplicate reviews", async () => {
    const result = await repos().submitReview(asOrderId("order-2"), { rating: 4, comment: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "conflict", apiCode: "conflict", message: "You have already reviewed this order." });
  });
});
