import type {
  AppRepositories,
  DiscoveryRepository,
  CatalogRepository,
  DeliveryRepository,
  CommerceRepository,
  AccountRepository,
  VendorRepository,
  AdminRepository,
  WeeklyPlanRepository,
  Result,
  CheckoutResponse,
} from "@mealhrs/contracts";
import { ok, fail } from "@mealhrs/contracts";
import type { WeeklyPlanRequest } from "@mealhrs/domain";

export function createHttpRepositories(baseUrl: string = process.env.API_URL || "http://127.0.0.1:4000"): AppRepositories {
  const normalizedBase = baseUrl.replace(/\/+$/, "");

  async function fetchApi<T>(path: string, init?: RequestInit): Promise<Result<T>> {
    try {
      const url = `${normalizedBase}${path.startsWith("/") ? "" : "/"}${path}`;
      // Server Components call this adapter on behalf of the current browser
      // request. Forward only the session cookie, never unrelated browser state.
      let sessionCookie: string | undefined;
      if (typeof window === "undefined") {
        try {
          const { cookies } = await import("next/headers");
          const session = (await cookies()).get("mealhrs_session");
          if (session) sessionCookie = `mealhrs_session=${encodeURIComponent(session.value)}`;
        } catch {
          // Repository tests and background jobs have no Next request context.
        }
      }
      const res = await fetch(url, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(sessionCookie ? { Cookie: sessionCookie } : {}),
          ...(init?.headers ?? {}),
        },
        cache: "no-store",
      });

      if (!res.ok) {
        if (res.status === 401) return fail({ code: "unauthorized", message: "Sign in required.", retryable: false });
        if (res.status === 404) {
          return fail({
            code: "not_found",
            message: `Resource not found at ${path}`,
            retryable: false,
          });
        }
        return fail({
          code: "invalid",
          message: `API request failed with status ${res.status}: ${res.statusText}`,
          retryable: res.status >= 500,
        });
      }

      const data = (await res.json()) as T;
      return ok(data);
    } catch (err) {
      return fail({
        code: "network",
        message: err instanceof Error ? err.message : "Network error contacting API",
        retryable: true,
      });
    }
  }

  const discovery: DiscoveryRepository = {
    async getFeed({ mode, areaId, cursor }) {
      const params = new URLSearchParams();
      if (mode) params.set("mode", mode);
      if (areaId) params.set("areaId", areaId);
      if (cursor) params.set("cursor", cursor);
      return fetchApi(`/v1/discovery/feed?${params.toString()}`);
    },

    async search({ query, areaId }) {
      const params = new URLSearchParams();
      params.set("query", query);
      if (areaId) params.set("areaId", areaId);
      return fetchApi(`/v1/discovery/search?${params.toString()}`);
    },

    async getSavedPosts() {
      return fetchApi(`/v1/discovery/saved-posts`);
    },

    async getFollowedVendors() {
      return fetchApi(`/v1/discovery/followed-vendors`);
    },
  };

  const weeklyPlans: WeeklyPlanRepository = {
    listByVendor: (vendorId) => fetchApi(`/v1/vendors/${encodeURIComponent(vendorId)}/weekly-plans`),
    get: (planId) => fetchApi(`/v1/weekly-plans/${encodeURIComponent(planId)}`),
    async listMine() {
      const result = await fetchApi<{ items: readonly WeeklyPlanRequest[] }>("/v1/account/weekly-plan-requests");
      return result.ok ? ok(result.data.items) : result;
    },
  };

  const catalog: CatalogRepository = {
    async listMeals() {
      return fetchApi(`/v1/catalog/meals`);
    },

    async getVendorBySlug(slug) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(slug)}`);
    },

    async getVendorMenu(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/menu`);
    },

    async getVendorMealDrops(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/meal-drops`);
    },

    async getDish(dishId) {
      return fetchApi(`/v1/catalog/dishes/${encodeURIComponent(dishId)}`);
    },

    async getOffer(offerId) {
      return fetchApi(`/v1/catalog/offers/${encodeURIComponent(offerId)}`);
    },

    async getMealDrop(mealDropId) {
      return fetchApi(`/v1/catalog/meal-drops/${encodeURIComponent(mealDropId)}`);
    },
  };

  const delivery: DeliveryRepository = {
    async getAreas() {
      return fetchApi(`/v1/delivery/areas`);
    },

    async checkEligibility({ vendorId, areaId }) {
      const params = new URLSearchParams({ vendorId, areaId });
      return fetchApi(`/v1/delivery/eligibility?${params.toString()}`);
    },
  };

  const commerce: CommerceRepository = {
    async getCart() {
      return fetchApi(`/v1/cart`);
    },

    async getOrders() {
      return fetchApi(`/v1/orders`);
    },

    async getOrder(orderId) {
      return fetchApi(`/v1/orders/${encodeURIComponent(orderId)}`);
    },

    async checkout(input) {
      return fetchApi<CheckoutResponse>(`/v1/orders/checkout`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },

    async verifyPayment(reference) {
      return fetchApi(`/v1/payments/paystack/verify/${encodeURIComponent(reference)}`);
    },
  };

  const account: AccountRepository = {
    async getProfile() {
      return fetchApi(`/v1/account/profile`);
    },

    async getAddresses() {
      return fetchApi(`/v1/account/addresses`);
    },
  };

  const vendor: VendorRepository = {
    async getDashboard() {
      return fetchApi(`/v1/vendor/dashboard`);
    },
  };

  const admin: AdminRepository = {
    async getDashboard() {
      return fetchApi(`/v1/admin/dashboard`);
    },
  };

  return {
    discovery,
    weeklyPlans,
    catalog,
    delivery,
    commerce,
    account,
    vendor,
    admin,
  };
}
