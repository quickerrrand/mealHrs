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
  PostRepository,
  WeeklyPlanRepository,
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
import { z } from "zod";
// Phase 4 operator (web operator agent) response schemas.
import {
  adminSupportCaseSchema,
  myVendorApplicationResponseSchema,
  notificationsResponseSchema,
  operatingHoursSchema,
  payoutBatchesResponseSchema,
  payoutBatchResponseSchema,
  payoutLinesResponseSchema,
  supportCaseSchema,
  vendorApplicationListResponseSchema,
  vendorApplicationSchema,
  vendorBalanceSchema,
  vendorCatalogResponseSchema,
  vendorDishSchema,
  vendorMealDropSchema,
  vendorReviewsResponseSchema,
  vendorStorefrontSettingsSchema,
  vendorZoneSchema,
} from "@mealhrs/contracts";
// EG-11 legacy read schemas and Phase 4 customer schemas (web end-user agent).
import {
  areaSummarySchema,
  customerAddressSchema,
  customerProfileSchema,
  deliveryEligibilitySchema,
  feedItemSchema,
  feedPageSchema,
  mealDropDetailSchema,
  mealDropSchema,
  mealListingSchema,
  menuOfferSchema,
  orderReadSchema,
  publicReviewSchema,
  searchResultsSchema,
  vendorMenuSchema,
  vendorSchema,
  type CustomerRepository,
} from "@mealhrs/contracts";
// Stored posts and weekly meal plans (0030).
import {
  postSocialSchema,
  vendorPostResponseSchema,
  vendorPostsResponseSchema,
  weeklyMealPlanSchema,
  weeklyPlanRequestResponseSchema,
  weeklyPlanRequestsResponseSchema,
  weeklyPlanResponseSchema,
  weeklyPlansResponseSchema,
} from "@mealhrs/contracts";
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

// Phase 4 operator (web operator agent): envelopes the contracts package does not name.
const operatorSchemas = {
  mealDropUpdate: z.object({ mealDrop: vendorMealDropSchema, refundedOrders: z.number().int().nonnegative() }),
  zones: z.object({ zones: z.array(vendorZoneSchema) }),
  application: z.object({ application: vendorApplicationSchema }),
  adminCases: z.object({ items: z.array(adminSupportCaseSchema) }),
  resolvedCase: z.object({ case: supportCaseSchema }),
  userStatus: z.object({ id: z.string(), status: z.enum(["active", "restricted"]) }),
};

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
      if (!schema) return ok(body as T); // shortcut: only the vendor/admin dashboard snapshots and 204 writes skip validation (EG-11); add schemas when those reads are replaced.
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
      return fetchApi(`/v1/discovery/feed?${params.toString()}`, { schema: feedPageSchema });
    },

    async search({ query, areaId }) {
      const params = new URLSearchParams();
      params.set("query", query);
      if (areaId) params.set("areaId", areaId);
      return fetchApi(`/v1/discovery/search?${params.toString()}`, { schema: searchResultsSchema });
    },

    async getSavedPosts() {
      return fetchApi(`/v1/discovery/saved-posts`, { schema: z.array(feedItemSchema) });
    },

    async getFollowedVendors() {
      return fetchApi(`/v1/discovery/followed-vendors`, { schema: z.array(vendorSchema) });
    },
  };

  const catalog: CatalogRepository = {
    async listMeals() {
      return fetchApi(`/v1/catalog/meals`, { schema: z.array(mealListingSchema) });
    },

    async getVendorBySlug(slug) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(slug)}`, { schema: vendorSchema });
    },

    async getVendorMenu(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/menu`, { schema: vendorMenuSchema });
    },

    async getVendorMealDrops(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/meal-drops`, { schema: z.array(mealDropSchema) });
    },

    async getDish(dishId) {
      return fetchApi(`/v1/catalog/dishes/${encodeURIComponent(dishId)}`, { schema: mealListingSchema });
    },

    async getOffer(offerId) {
      return fetchApi(`/v1/catalog/offers/${encodeURIComponent(offerId)}`, { schema: menuOfferSchema });
    },

    async getMealDrop(mealDropId) {
      return fetchApi(`/v1/catalog/meal-drops/${encodeURIComponent(mealDropId)}`, { schema: mealDropDetailSchema });
    },
  };

  const delivery: DeliveryRepository = {
    async getAreas() {
      return fetchApi(`/v1/delivery/areas`, { schema: z.array(areaSummarySchema) });
    },

    async checkEligibility({ vendorId, areaId }) {
      const params = new URLSearchParams({ vendorId, areaId });
      return fetchApi(`/v1/delivery/eligibility?${params.toString()}`, { schema: deliveryEligibilitySchema });
    },
  };

  const commerce: CommerceRepository = {
    async getOrders() {
      return fetchApi(`/v1/orders`, { schema: z.array(orderReadSchema) });
    },

    async getOrder(orderId) {
      return fetchApi(`/v1/orders/${encodeURIComponent(orderId)}`, { schema: orderReadSchema });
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
      return fetchApi(`/v1/account/profile`, { schema: customerProfileSchema });
    },

    async getAddresses() {
      return fetchApi(`/v1/account/addresses`, { schema: z.array(customerAddressSchema) });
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

    // Phase 4 operator (web operator agent): vendor catalog, onboarding, payouts, notifications.
    async getCatalog() {
      return fetchApi(`/v1/vendor/catalog`, { schema: vendorCatalogResponseSchema });
    },
    async createDish(input) {
      return fetchApi(`/v1/vendor/dishes`, { method: "POST", body: JSON.stringify(input), schema: vendorDishSchema });
    },
    async updateDish(dishId, input) {
      return fetchApi(`/v1/vendor/dishes/${encodeURIComponent(dishId)}`, { method: "PATCH", body: JSON.stringify(input), schema: vendorDishSchema });
    },
    async archiveDish(dishId) {
      const result = await fetchApi<unknown>(`/v1/vendor/dishes/${encodeURIComponent(dishId)}`, { method: "DELETE" });
      return result.ok ? ok(null) : result;
    },
    async createMealDrop(input) {
      return fetchApi(`/v1/vendor/meal-drops`, { method: "POST", body: JSON.stringify(input), schema: vendorMealDropSchema });
    },
    async updateMealDrop(mealDropId, input) {
      return fetchApi(`/v1/vendor/meal-drops/${encodeURIComponent(mealDropId)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
        schema: operatorSchemas.mealDropUpdate,
      });
    },
    async replaceZones(input) {
      return fetchApi(`/v1/vendor/zones`, { method: "PUT", body: JSON.stringify(input), schema: operatorSchemas.zones });
    },
    async updateStorefront(input) {
      return fetchApi(`/v1/vendor/storefront`, { method: "PATCH", body: JSON.stringify(input), schema: vendorStorefrontSettingsSchema });
    },
    async setHours(input) {
      return fetchApi(`/v1/vendor/hours`, { method: "PUT", body: JSON.stringify(input), schema: operatingHoursSchema });
    },
    async submitApplication(input) {
      const result = await fetchApi(`/v1/vendor-applications`, { method: "POST", body: JSON.stringify(input), schema: operatorSchemas.application });
      return result.ok ? ok(result.data.application) : result;
    },
    async getMyApplication() {
      const result = await fetchApi(`/v1/vendor-applications/mine`, { schema: myVendorApplicationResponseSchema });
      return result.ok ? ok(result.data.application) : result;
    },
    async getBalance() {
      return fetchApi(`/v1/vendor/balance`, { schema: vendorBalanceSchema });
    },
    async getPayouts() {
      const result = await fetchApi(`/v1/vendor/payouts`, { schema: payoutLinesResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async getNotifications() {
      const result = await fetchApi(`/v1/notifications`, { schema: notificationsResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async markNotificationRead(notificationId) {
      const result = await fetchApi<unknown>(`/v1/notifications/${encodeURIComponent(notificationId)}/read`, { method: "POST" });
      return result.ok ? ok(null) : result;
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

    // Phase 4 operator (web operator agent): applications, reviews, support cases, users, payout batches.
    async listVendorApplications() {
      const result = await fetchApi(`/v1/admin/vendor-applications`, { schema: vendorApplicationListResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async reviewVendorApplication(vendorId, input) {
      const result = await fetchApi(`/v1/admin/vendors/${encodeURIComponent(vendorId)}/review`, {
        method: "POST",
        body: JSON.stringify(input),
        schema: operatorSchemas.application,
      });
      return result.ok ? ok(result.data.application) : result;
    },
    async listVendorReviews(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/reviews`, { schema: vendorReviewsResponseSchema });
    },
    async hideReview(reviewId, input) {
      const result = await fetchApi<unknown>(`/v1/admin/reviews/${encodeURIComponent(reviewId)}/hide`, { method: "POST", body: JSON.stringify(input) });
      return result.ok ? ok(null) : result;
    },
    async listSupportCases() {
      const result = await fetchApi(`/v1/admin/support/cases`, { schema: operatorSchemas.adminCases });
      return result.ok ? ok(result.data.items) : result;
    },
    async resolveSupportCase(caseId, input) {
      const result = await fetchApi(`/v1/admin/support/cases/${encodeURIComponent(caseId)}/resolve`, {
        method: "POST",
        body: JSON.stringify(input),
        schema: operatorSchemas.resolvedCase,
      });
      return result.ok ? ok(result.data.case) : result;
    },
    async setUserStatus(userId, input) {
      return fetchApi(`/v1/admin/users/${encodeURIComponent(userId)}/status`, { method: "POST", body: JSON.stringify(input), schema: operatorSchemas.userStatus });
    },
    async listPayoutBatches() {
      const result = await fetchApi(`/v1/admin/payout-batches`, { schema: payoutBatchesResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async createPayoutBatch(input) {
      const result = await fetchApi(`/v1/admin/payout-batches`, { method: "POST", body: JSON.stringify(input), schema: payoutBatchResponseSchema });
      return result.ok ? ok(result.data.batch) : result;
    },
  };

  /* ---------------- Phase 4 customer (web end-user agent) ---------------- */
  const noContent = async (path: string, method: "PUT" | "DELETE" | "POST"): Promise<Result<null>> => {
    const result = await fetchApi<unknown>(path, { method });
    return result.ok ? ok(null) : result;
  };

  const customer: CustomerRepository = {
    async getVendorReviews(vendorId) {
      return fetchApi(`/v1/catalog/vendors/${encodeURIComponent(vendorId)}/reviews`, { schema: vendorReviewsResponseSchema });
    },
    async submitReview(orderId, input) {
      const result = await fetchApi(`/v1/orders/${encodeURIComponent(orderId)}/review`, {
        method: "POST",
        body: JSON.stringify(input),
        schema: z.object({ review: publicReviewSchema }),
      });
      return result.ok ? ok(result.data.review) : result;
    },
    async listSupportCases() {
      const result = await fetchApi(`/v1/support/cases`, { schema: z.object({ items: z.array(supportCaseSchema) }) });
      return result.ok ? ok(result.data.items) : result;
    },
    async createSupportCase(input) {
      const result = await fetchApi(`/v1/support/cases`, { method: "POST", body: JSON.stringify(input), schema: z.object({ case: supportCaseSchema }) });
      return result.ok ? ok(result.data.case) : result;
    },
    async updateProfile(input) {
      return fetchApi(`/v1/account/profile`, { method: "PATCH", body: JSON.stringify(input), schema: customerProfileSchema });
    },
    async createAddress(input) {
      return fetchApi(`/v1/account/addresses`, { method: "POST", body: JSON.stringify(input), schema: customerAddressSchema });
    },
    async setDefaultAddress(addressId) {
      return fetchApi(`/v1/account/addresses/${encodeURIComponent(addressId)}`, {
        method: "PATCH",
        body: JSON.stringify({ isDefault: true }),
        schema: customerAddressSchema,
      });
    },
    async deleteAddress(addressId) {
      return noContent(`/v1/account/addresses/${encodeURIComponent(addressId)}`, "DELETE");
    },
    async setPostSaved(postId, saved) {
      return noContent(`/v1/discovery/saved-posts/${encodeURIComponent(postId)}`, saved ? "PUT" : "DELETE");
    },
    async setVendorFollowed(vendorId, following) {
      return noContent(`/v1/discovery/follows/${encodeURIComponent(vendorId)}`, following ? "PUT" : "DELETE");
    },
    async getNotifications() {
      const result = await fetchApi(`/v1/notifications`, { schema: notificationsResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async markNotificationRead(notificationId) {
      return noContent(`/v1/notifications/${encodeURIComponent(notificationId)}/read`, "POST");
    },
  };

  /* ---------------- Stored posts and weekly meal plans (0030) ---------------- */
  const id = encodeURIComponent;
  const json = (method: "POST" | "PATCH" | "PUT", body: unknown) => ({ method, body: JSON.stringify(body) });

  const weeklyPlans: WeeklyPlanRepository = {
    listByVendor: (vendorId) => fetchApi(`/v1/catalog/vendors/${id(vendorId)}/weekly-plans`, { schema: z.array(weeklyMealPlanSchema) }),
    get: (planId) => fetchApi(`/v1/catalog/weekly-plans/${id(planId)}`, { schema: weeklyMealPlanSchema }),
    async listMine() {
      const result = await fetchApi(`/v1/account/weekly-plan-requests`, { schema: weeklyPlanRequestsResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async request(planId, input) {
      const result = await fetchApi(`/v1/weekly-plans/${id(planId)}/requests`, { ...json("POST", input), schema: weeklyPlanRequestResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    async cancelRequest(requestId) {
      const result = await fetchApi(`/v1/account/weekly-plan-requests/${id(requestId)}`, { method: "DELETE", schema: weeklyPlanRequestResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    async listVendorPlans() {
      const result = await fetchApi(`/v1/vendor/weekly-plans`, { schema: weeklyPlansResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async createPlan(input) {
      const result = await fetchApi(`/v1/vendor/weekly-plans`, { ...json("POST", input), schema: weeklyPlanResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    async updatePlan(planId, input) {
      const result = await fetchApi(`/v1/vendor/weekly-plans/${id(planId)}`, { ...json("PATCH", input), schema: weeklyPlanResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    async listVendorRequests() {
      const result = await fetchApi(`/v1/vendor/weekly-plan-requests`, { schema: weeklyPlanRequestsResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async decideRequest(requestId, input) {
      const result = await fetchApi(`/v1/vendor/weekly-plan-requests/${id(requestId)}/decision`, { ...json("POST", input), schema: weeklyPlanRequestResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
  };

  const social = (postId: string) => `/v1/discovery/posts/${id(postId)}`;
  const posts: PostRepository = {
    async listVendorPosts() {
      const result = await fetchApi(`/v1/vendor/posts`, { schema: vendorPostsResponseSchema });
      return result.ok ? ok(result.data.items) : result;
    },
    async createPost(input) {
      const result = await fetchApi(`/v1/vendor/posts`, { ...json("POST", input), schema: vendorPostResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    async updatePost(postId, input) {
      const result = await fetchApi(`/v1/vendor/posts/${id(postId)}`, { ...json("PATCH", input), schema: vendorPostResponseSchema });
      return result.ok ? ok(result.data.item) : result;
    },
    deletePost: (postId) => noContent(`/v1/vendor/posts/${id(postId)}`, "DELETE"),
    getSocial: (postId) => fetchApi(`${social(postId)}/social`, { schema: postSocialSchema }),
    setLiked: (postId, liked) => fetchApi(`${social(postId)}/like`, { method: liked ? "PUT" : "DELETE", schema: postSocialSchema }),
    addComment: (postId, input) => fetchApi(`${social(postId)}/comments`, { ...json("POST", input), schema: postSocialSchema }),
    deleteComment: (postId, commentId) => fetchApi(`${social(postId)}/comments/${id(commentId)}`, { method: "DELETE", schema: postSocialSchema }),
    setCommentReaction: (postId, commentId, reaction) =>
      fetchApi(`${social(postId)}/comments/${id(commentId)}/reaction`, reaction ? { ...json("PUT", { reaction }), schema: postSocialSchema } : { method: "DELETE", schema: postSocialSchema }),
    async hidePost(postId, input) {
      const result = await fetchApi<unknown>(`/v1/admin/posts/${id(postId)}/hide`, json("POST", input));
      return result.ok ? ok(null) : result;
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
    customer, // Phase 4 customer (web end-user agent)
    weeklyPlans,
    posts,
  };
}
