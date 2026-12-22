import type {
  AppRepositories,
  DiscoveryRepository,
  CatalogRepository,
  DeliveryRepository,
  CommerceRepository,
  AuthRepository,
  AccountRepository,
  VendorRepository,
  AdminRepository,
  Result,
  RepositoryError,
} from "@mealhrs/contracts";
import {
  apiErrorSchema,
  checkoutResponseSchema,
  meResponseSchema,
  ok,
  fail,
  otpRequestResponseSchema,
  otpVerifyResponseSchema,
  paymentStatusResponseSchema,
  platformStatusSchema,
  quoteSchema,
  refundResponseSchema,
} from "@mealhrs/contracts";
import type { z } from "zod";
import { SESSION_COOKIE } from "./session-cookie";

/** Reads the httpOnly session cookie when running inside a Next request; undefined elsewhere (tests, scripts). */
async function readSessionToken(): Promise<string | undefined> {
  try {
    const { cookies } = await import("next/headers");
    return (await cookies()).get(SESSION_COOKIE)?.value;
  } catch {
    return undefined;
  }
}

/** The browser's IP from the incoming request, so the API rate-limits per visitor (it runs with TRUST_PROXY=1). */
async function readClientIp(): Promise<string | undefined> {
  try {
    const { headers } = await import("next/headers");
    const incoming = await headers();
    const forwarded = incoming.get("x-forwarded-for")?.split(",")[0]?.trim();
    return forwarded || incoming.get("x-real-ip")?.trim() || undefined;
  } catch {
    return undefined;
  }
}

const errorCodeFor = (status: number): RepositoryError["code"] =>
  status === 404 ? "not_found" : status === 409 ? "conflict" : status === 503 ? "unavailable" : status >= 500 ? "unknown" : "invalid";

type FetchOptions<T> = RequestInit & { schema?: z.ZodType<T>; token?: string };

export function createHttpRepositories(
  baseUrl: string = process.env.API_URL || "http://127.0.0.1:4000",
  getSessionToken: () => Promise<string | undefined> = readSessionToken,
  getClientIp: () => Promise<string | undefined> = readClientIp,
): AppRepositories {
  const normalizedBase = baseUrl.replace(/\/+$/, "");

  async function fetchApi<T>(path: string, init?: FetchOptions<T>): Promise<Result<T>> {
    const { schema, token: explicitToken, ...requestInit } = init ?? {};
    try {
      const url = `${normalizedBase}${path.startsWith("/") ? "" : "/"}${path}`;
      const [token, clientIp] = await Promise.all([explicitToken ?? getSessionToken(), getClientIp()]);
      const res = await fetch(url, {
        ...requestInit,
        headers: {
          ...(requestInit.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(clientIp ? { "X-Forwarded-For": clientIp } : {}),
          ...(requestInit.headers ?? {}),
        },
        cache: "no-store",
      });

      if (!res.ok) {
        const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
        const apiError = parsed.success ? parsed.data.error : null;
        const apiCode = apiError?.code ?? (res.status === 401 ? "unauthenticated" : undefined);
        return fail({
          code: errorCodeFor(res.status),
          message: apiError?.message ?? (res.status === 404 ? `Resource not found at ${path}` : `API request failed with status ${res.status}`),
          retryable: res.status >= 500 || res.status === 429,
          ...(apiCode ? { apiCode } : {}),
          ...(apiError?.issues ? { issues: apiError.issues } : {}),
        });
      }

      const body: unknown = res.status === 204 ? null : await res.json();
      if (!schema) return ok(body as T); // shortcut: legacy read endpoints are not schema-validated yet (M-5); add schemas as they stabilise.
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return fail({ code: "invalid", message: `Unexpected response shape from ${path}`, retryable: false });
      }
      return ok(parsed.data);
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
    async getOrders() {
      return fetchApi(`/v1/orders`);
    },

    async getOrder(orderId) {
      return fetchApi(`/v1/orders/${encodeURIComponent(orderId)}`);
    },

    async quote(input) {
      return fetchApi(`/v1/checkout/quote`, { method: "POST", body: JSON.stringify(input), schema: quoteSchema });
    },

    async checkout(input) {
      return fetchApi(`/v1/orders/checkout`, { method: "POST", body: JSON.stringify(input), schema: checkoutResponseSchema });
    },

    async getPaymentStatus(reference) {
      return fetchApi(`/v1/payments/${encodeURIComponent(reference)}/status`, { schema: paymentStatusResponseSchema });
    },

    async completeSimulatedPayment(reference, input) {
      const result = await fetchApi<unknown>(`/v1/payments/simulator/${encodeURIComponent(reference)}/complete`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      return result.ok ? ok(null) : result;
    },

    async getPlatformStatus() {
      return fetchApi(`/v1/platform/status`, { schema: platformStatusSchema });
    },
  };

  const auth: AuthRepository = {
    async requestOtp(input) {
      return fetchApi(`/v1/auth/otp/request`, { method: "POST", body: JSON.stringify(input), schema: otpRequestResponseSchema });
    },

    async verifyOtp(input) {
      return fetchApi(`/v1/auth/otp/verify`, { method: "POST", body: JSON.stringify(input), schema: otpVerifyResponseSchema });
    },

    async getMe() {
      const result = await fetchApi(`/v1/auth/me`, { schema: meResponseSchema });
      if (result.ok) return ok(result.data.user);
      return result.error.apiCode === "unauthenticated" ? ok(null) : result;
    },

    async logout() {
      const result = await fetchApi<unknown>(`/v1/auth/logout`, { method: "POST" });
      return result.ok ? ok(null) : result;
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

    async transitionOrder(orderId, input) {
      return fetchApi(`/v1/vendor/orders/${encodeURIComponent(orderId)}/transition`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
  };

  const admin: AdminRepository = {
    async getDashboard() {
      return fetchApi(`/v1/admin/dashboard`);
    },

    async setKillswitch(input) {
      return fetchApi(`/v1/admin/killswitch`, { method: "POST", body: JSON.stringify(input), schema: platformStatusSchema });
    },

    async refundOrder(orderId, input) {
      return fetchApi(`/v1/admin/orders/${encodeURIComponent(orderId)}/refund`, {
        method: "POST",
        body: JSON.stringify(input),
        schema: refundResponseSchema,
      });
    },
  };

  return {
    discovery,
    catalog,
    delivery,
    commerce,
    auth,
    account,
    vendor,
    admin,
  };
}
