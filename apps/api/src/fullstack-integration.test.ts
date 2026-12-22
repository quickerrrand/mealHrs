import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import type { FastifyInstance } from "fastify";
import crypto from "node:crypto";
import { getDb, sessionsTable } from "./db";

// Adapter function identical to apps/web/src/lib/http-repositories.ts
function createHttpRepositories(baseUrl: string, cookie?: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");

  async function fetchApi<T>(path: string, init?: RequestInit) {
    const url = `${normalizedBase}${path.startsWith("/") ? "" : "/"}${path}`;
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...(init?.headers ?? {}),
      },
    });

    if (!res.ok) {
      return { ok: false as const, error: { code: "not_found", message: `HTTP ${res.status}` } };
    }
    const data = (await res.json()) as T;
    return { ok: true as const, data };
  }

  return {
    discovery: {
      getFeed: ({ mode, areaId }: { mode: string; areaId: string }) =>
        fetchApi<any>(`/v1/discovery/feed?mode=${mode}&areaId=${areaId}`),
      search: ({ query, areaId }: { query: string; areaId: string }) =>
        fetchApi<any>(`/v1/discovery/search?query=${encodeURIComponent(query)}&areaId=${encodeURIComponent(areaId)}`),
      getSavedPosts: () => fetchApi<any>(`/v1/discovery/saved-posts`),
      getFollowedVendors: () => fetchApi<any>(`/v1/discovery/followed-vendors`),
    },
    catalog: {
      listMeals: () => fetchApi<any>(`/v1/catalog/meals`),
      getVendorBySlug: (slug: string) => fetchApi<any>(`/v1/catalog/vendors/${encodeURIComponent(slug)}`),
      getVendorMenu: (vendorId: string) => fetchApi<any>(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/menu`),
      getVendorMealDrops: (vendorId: string) => fetchApi<any>(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/meal-drops`),
    },
    delivery: {
      getAreas: () => fetchApi<any>(`/v1/delivery/areas`),
      checkEligibility: ({ vendorId, areaId }: { vendorId: string; areaId: string }) =>
        fetchApi<any>(`/v1/delivery/eligibility?vendorId=${encodeURIComponent(vendorId)}&areaId=${encodeURIComponent(areaId)}`),
    },
    commerce: {
      getCart: () => fetchApi<any>(`/v1/cart`),
      getOrders: () => fetchApi<any>(`/v1/orders`),
    },
    account: {
      getProfile: () => fetchApi<any>(`/v1/account/profile`),
      getAddresses: () => fetchApi<any>(`/v1/account/addresses`),
    },
    vendor: {
      getDashboard: () => fetchApi<any>(`/v1/vendor/dashboard`),
    },
    admin: {
      getDashboard: () => fetchApi<any>(`/v1/admin/dashboard`),
    },
  };
}

describe("Full-Stack End-to-End Live Integration Verification", () => {
  let app: FastifyInstance;
  let serverUrl: string;
  let customerCookie: string;
  let adminCookie: string;
  let priorPaystackSecret: string | undefined;

  beforeAll(async () => {
    await seedDatabase();
    priorPaystackSecret = process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_SECRET_KEY;
    const issue = async (userId: string) => {
      const token = crypto.randomBytes(32).toString("hex");
      await getDb().insert(sessionsTable).values({ tokenHash: crypto.createHash("sha256").update(token).digest("hex"), userId, expiresAt: new Date(Date.now() + 60_000) });
      return `mealhrs_session=${token}`;
    };
    customerCookie = await issue("customer-teni");
    adminCookie = await issue("admin-nneka");
    app = buildServer();
    // Listen on an ephemeral random OS port (0)
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    if (typeof address === "object" && address) {
      serverUrl = `http://127.0.0.1:${address.port}`;
    }
  });

  afterAll(async () => {
    await app.close();
    if (priorPaystackSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = priorPaystackSecret;
  });

  it("End-to-End: Web client queries Discovery feed via HTTP and retrieves DB-seeded kitchen reels", async () => {
    const repos = createHttpRepositories(serverUrl);
    const feed = await repos.discovery.getFeed({ mode: "for_you", areaId: "area-ikotun" });

    expect(feed.ok).toBe(true);
    if (feed.ok) {
      expect(feed.data.items.length).toBeGreaterThanOrEqual(1);
      const amaka = feed.data.items.find((item: { vendor: { slug: string } }) => item.vendor.slug === "amakas-kitchen");
      expect(amaka?.vendor.name).toBe("Amaka's Kitchen");
      expect(amaka?.dish.name).toContain("Jollof");
    }
  });

  it("End-to-End: Web client checks delivery eligibility across state borders via live API", async () => {
    const repos = createHttpRepositories(serverUrl);

    // Ikotun zone is enabled for Amaka's Kitchen
    const eligibleRes = await repos.delivery.checkEligibility({
      vendorId: "vendor-amaka",
      areaId: "area-ikotun",
    });
    expect(eligibleRes.ok).toBe(true);
    if (eligibleRes.ok) {
      expect(eligibleRes.data.status).toBe("eligible");
      expect(eligibleRes.data.deliveryFee.amount).toBe(800);
    }

    // Ikeja zone is outside area for Amaka's Kitchen
    const outsideRes = await repos.delivery.checkEligibility({
      vendorId: "vendor-amaka",
      areaId: "area-ikeja",
    });
    expect(outsideRes.ok).toBe(true);
    if (outsideRes.ok) {
      expect(outsideRes.data.status).toBe("outside_area");
    }
  });

  it("End-to-End: Web client fetches Super Admin dashboard and validates nationwide hub state", async () => {
    const repos = createHttpRepositories(serverUrl, adminCookie);
    const adminRes = await repos.admin.getDashboard();

    expect(adminRes.ok).toBe(true);
    if (adminRes.ok) {
      expect(adminRes.data.access.name).toBe("Nneka Okafor");
      expect(adminRes.data.access.role).toBe("super_admin");
      expect(adminRes.data.deliveryZones.length).toBeGreaterThanOrEqual(6);
      expect(adminRes.data.vendors.length).toBeGreaterThanOrEqual(6);
      expect(adminRes.data.analytics.gmvToday.amount).toBe(94500);
    }
  });

  it("End-to-End: Web client executes checkout and verifies newly placed order in database", async () => {
    // 1. Post checkout directly to API
    const res = await fetch(`${serverUrl}/v1/orders/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customerCookie },
      body: JSON.stringify({
        clientRequestId: crypto.randomUUID(),
        vendorId: "vendor-amaka",
        fulfillmentMode: "delivery",
        areaId: "area-ikotun",
        deliveryAddress: "12 Community Road, Ikotun, Lagos",
        items: [{ dishId: "dish-jollof-chicken", quantity: 2 }],
      }),
    });

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.order.reference).toMatch(/^MH-[A-F0-9]{16}$/);

    // 2. Query orders via repository adapter
    const repos = createHttpRepositories(serverUrl, customerCookie);
    const ordersRes = await repos.commerce.getOrders();
    expect(ordersRes.ok).toBe(true);
    if (ordersRes.ok) {
      const match = ordersRes.data.find((o: any) => o.reference === data.order.reference);
      expect(match).toBeDefined();
      expect(match.vendorName).toBe("Amaka's Kitchen");
      expect(match.total.amount).toBeGreaterThan(0);
      expect(match.paymentStatus).toBe("pending");
    }
  });
});
