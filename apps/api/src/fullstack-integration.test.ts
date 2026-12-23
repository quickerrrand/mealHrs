import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { buildServer } from "./server";
import { seedDatabase } from "./db/seed";
import type { FastifyInstance } from "fastify";
import type { CheckoutResponse, FeedItem, MealListing, Page } from "@mealhrs/contracts";
import type {
  AdminDashboardSnapshot,
  Cart,
  CustomerAddress,
  CustomerProfile,
  DeliveryEligibility,
  Dish,
  MealDrop,
  MenuOffer,
  Order,
  Vendor,
  VendorDashboardSnapshot,
} from "@mealhrs/domain";
import { authHeaderFor, present } from "./test-helpers";

// Adapter function identical to apps/web/src/lib/http-repositories.ts
function createHttpRepositories(baseUrl: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");

  async function fetchApi<T>(path: string, init?: RequestInit) {
    const url = `${normalizedBase}${path.startsWith("/") ? "" : "/"}${path}`;
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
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
        fetchApi<Page<FeedItem>>(`/v1/discovery/feed?mode=${mode}&areaId=${areaId}`),
      search: ({ query, areaId }: { query: string; areaId: string }) =>
        fetchApi<{ vendors: Vendor[]; dishes: { dish: Dish }[] }>(`/v1/discovery/search?query=${encodeURIComponent(query)}&areaId=${encodeURIComponent(areaId)}`),
      getSavedPosts: () => fetchApi<FeedItem[]>(`/v1/discovery/saved-posts`),
      getFollowedVendors: () => fetchApi<Vendor[]>(`/v1/discovery/followed-vendors`),
    },
    catalog: {
      listMeals: () => fetchApi<MealListing[]>(`/v1/catalog/meals`),
      getVendorBySlug: (slug: string) => fetchApi<Vendor>(`/v1/catalog/vendors/${encodeURIComponent(slug)}`),
      getVendorMenu: (vendorId: string) => fetchApi<{ dish: Dish; offer: MenuOffer }[]>(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/menu`),
      getVendorMealDrops: (vendorId: string) => fetchApi<MealDrop[]>(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/meal-drops`),
    },
    delivery: {
      getAreas: () => fetchApi<{ id: string; name: string; state: string }[]>(`/v1/delivery/areas`),
      checkEligibility: ({ vendorId, areaId }: { vendorId: string; areaId: string }) =>
        fetchApi<DeliveryEligibility>(`/v1/delivery/eligibility?vendorId=${encodeURIComponent(vendorId)}&areaId=${encodeURIComponent(areaId)}`),
    },
    commerce: {
      getCart: () => fetchApi<Cart>(`/v1/cart`),
      getOrders: () => fetchApi<Order[]>(`/v1/orders`),
    },
    account: {
      getProfile: () => fetchApi<CustomerProfile>(`/v1/account/profile`),
      getAddresses: () => fetchApi<CustomerAddress[]>(`/v1/account/addresses`),
    },
    vendor: {
      getDashboard: () => fetchApi<VendorDashboardSnapshot>(`/v1/vendor/dashboard`),
    },
    admin: {
      getDashboard: () => fetchApi<AdminDashboardSnapshot>(`/v1/admin/dashboard`),
    },
  };
}

describe("Full-Stack End-to-End Live Integration Verification", () => {
  let app: FastifyInstance;
  let serverUrl: string;

  beforeAll(async () => {
    await seedDatabase();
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
  });

  it("End-to-End: Web client queries Discovery feed via HTTP and retrieves DB-seeded kitchen reels", async () => {
    const repos = createHttpRepositories(serverUrl);
    const feed = await repos.discovery.getFeed({ mode: "for_you", areaId: "area-ikotun" });

    expect(feed.ok).toBe(true);
    if (feed.ok) {
      expect(feed.data.items.length).toBeGreaterThanOrEqual(1);
      const first = present(feed.data.items[0]);
      expect(first.vendor.name).toBe("Amaka's Kitchen");
      expect(first.vendor.slug).toBe("amakas-kitchen");
      expect(first.dish?.name).toContain("Jollof");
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
      expect(eligibleRes.data).toMatchObject({ status: "eligible", deliveryFee: { amount: 800 } });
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
    const repos = createHttpRepositories(serverUrl);
    expect((await repos.admin.getDashboard()).ok).toBe(false); // anonymous → 401

    const res = await fetch(`${serverUrl}/v1/admin/dashboard`, { headers: await authHeaderFor("admin-nneka") });
    expect(res.status).toBe(200);
    const data = (await res.json()) as AdminDashboardSnapshot;
    expect(data.access.name).toBe("Nneka Okafor");
    expect(data.access.role).toBe("super_admin");
    expect(data.deliveryZones.length).toBeGreaterThanOrEqual(6);
    expect(data.vendors.length).toBeGreaterThanOrEqual(6);
    // Computed from paid orders, never a hard-coded figure.
    expect(present(data.finance.grossOrderValue).amount).toBeGreaterThanOrEqual(16_400);
  });

  it("End-to-End: signed-in checkout over HTTP is priced by the server and listed only for its owner", async () => {
    const auth = await authHeaderFor("customer-teni");
    const res = await fetch(`${serverUrl}/v1/orders/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({
        vendorId: "vendor-amaka",
        orderingMode: "immediate",
        fulfillmentMode: "delivery",
        areaId: "area-ikotun",
        deliveryAddress: "5 Community Road, Ikotun, Lagos",
        idempotencyKey: "6f1d2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b",
        items: [{ offerId: "offer-dish-jollof-chicken", quantity: 2 }],
        totalNgn: 1, // ignored: the server prices from the DB
      }),
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as CheckoutResponse;
    expect(data.order.reference).toMatch(/^MH-[A-Z2-9]{8}$/);
    expect(data.order.paymentStatus).toBe("pending");
    // 2 × ₦4,500 + ₦800 delivery + ₦300 service fee
    expect(data.order.total.amount).toBe(10100);

    const mine = (await (await fetch(`${serverUrl}/v1/orders`, { headers: auth })).json()) as Order[];
    expect(mine.some((o) => o.reference === data.order.reference)).toBe(true);
    const other = (await (await fetch(`${serverUrl}/v1/orders`, { headers: await authHeaderFor("customer-chidera") })).json()) as Order[];
    expect(other.some((o) => o.reference === data.order.reference)).toBe(false);
    expect((await fetch(`${serverUrl}/v1/orders`)).status).toBe(401);
  });
});
