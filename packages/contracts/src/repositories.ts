import type {
  AreaId,
  CustomerAddress,
  CustomerProfile,
  DeliveryEligibility,
  Dish,
  DishId,
  FeedMode,
  MealDrop,
  MealDropId,
  MenuOffer,
  OfferId,
  Order,
  OrderId,
  SocialPost,
  Vendor,
  VendorId,
  VendorDashboardSnapshot,
  AdminDashboardSnapshot,
  WeeklyMealPlan,
  WeeklyPlanRequest,
} from "@mealhrs/domain";
import type { Result } from "./result";
import type { AdminRefundInput, KillswitchInput, RefundResponse, VendorOrderTransitionInput } from "./api";
import type {
  AuthUser,
  CheckoutInput,
  CheckoutResponse,
  OtpRequestInput,
  OtpRequestResponse,
  OtpVerifyInput,
  OtpVerifyResponse,
  PaymentStatusResponse,
  PlatformStatus,
  Quote,
  QuoteInput,
  SimulatorCompleteInput,
} from "./api";

export type Page<T> = Readonly<{
  items: readonly T[];
  nextCursor: string | null;
}>;

export type FeedItem = Readonly<{
  post: SocialPost;
  vendor: Vendor;
  dish?: Dish;
  offer?: MenuOffer;
}>;

export type MealListing = Readonly<{
  dish: Dish;
  offer: MenuOffer;
  vendor: Vendor;
}>;

export interface DiscoveryRepository {
  getFeed(input: Readonly<{ mode: FeedMode; areaId: AreaId; cursor?: string }>): Promise<Result<Page<FeedItem>>>;
  search(input: Readonly<{ query: string; areaId: AreaId }>): Promise<Result<Readonly<{
    dishes: readonly MealListing[];
    vendors: readonly Vendor[];
    posts: readonly SocialPost[];
  }>>>;
  getSavedPosts(): Promise<Result<readonly FeedItem[]>>;
  getFollowedVendors(): Promise<Result<readonly Vendor[]>>;
}

export interface CatalogRepository {
  listMeals(): Promise<Result<readonly MealListing[]>>;
  getVendorBySlug(slug: string): Promise<Result<Vendor>>;
  getVendorMenu(vendorId: VendorId): Promise<Result<readonly Readonly<{ dish: Dish; offer: MenuOffer }>[]>>;
  getVendorMealDrops(vendorId: VendorId): Promise<Result<readonly MealDrop[]>>;
  getDish(dishId: DishId): Promise<Result<Readonly<{ dish: Dish; offer: MenuOffer; vendor: Vendor }>>>;
  getOffer(offerId: OfferId): Promise<Result<MenuOffer>>;
  getMealDrop(mealDropId: MealDropId): Promise<Result<Readonly<{ mealDrop: MealDrop; vendor: Vendor; dishes: readonly Dish[] }>>>;
}

export interface DeliveryRepository {
  getAreas(): Promise<Result<readonly Readonly<{ id: AreaId; name: string; state: string }>[]>>;
  checkEligibility(input: Readonly<{ vendorId: VendorId; areaId: AreaId }>): Promise<Result<DeliveryEligibility>>;
}

export interface CommerceRepository {
  getOrders(): Promise<Result<readonly Order[]>>;
  getOrder(orderId: OrderId): Promise<Result<Order>>;
  /** Server-priced quote; checkout is allowed only when `issues` is empty. */
  quote(input: QuoteInput): Promise<Result<Quote>>;
  checkout(input: CheckoutInput): Promise<Result<CheckoutResponse>>;
  getPaymentStatus(reference: string): Promise<Result<PaymentStatusResponse>>;
  /** Simulator only (never in production): runs the same transition as the payment webhook. */
  completeSimulatedPayment(reference: string, input: SimulatorCompleteInput): Promise<Result<null>>;
  getPlatformStatus(): Promise<Result<PlatformStatus>>;
}

export interface AuthRepository {
  requestOtp(input: OtpRequestInput): Promise<Result<OtpRequestResponse>>;
  verifyOtp(input: OtpVerifyInput): Promise<Result<OtpVerifyResponse>>;
  /** `null` when the session is missing or expired. */
  getMe(): Promise<Result<AuthUser | null>>;
  logout(): Promise<Result<null>>;
}

export interface AccountRepository {
  getProfile(): Promise<Result<CustomerProfile | null>>;
  getAddresses(): Promise<Result<readonly CustomerAddress[]>>;
}

export interface VendorRepository {
  getDashboard(): Promise<Result<VendorDashboardSnapshot>>;
  /** POST /v1/vendor/orders/:id/transition. Illegal transitions fail with code "conflict" and the API's message. */
  transitionOrder(orderId: OrderId, input: VendorOrderTransitionInput): Promise<Result<Readonly<{ order: Order }>>>;
}

export interface AdminRepository {
  getDashboard(): Promise<Result<AdminDashboardSnapshot>>;
  /** POST /v1/admin/killswitch; the actor comes from the session. Read the state with commerce.getPlatformStatus(). */
  setKillswitch(input: KillswitchInput): Promise<Result<PlatformStatus>>;
  /** POST /v1/admin/orders/:id/refund; idempotent on input.idempotencyKey. */
  refundOrder(orderId: OrderId, input: AdminRefundInput): Promise<Result<RefundResponse>>;
}

/** Weekly meal plans. Requests are not payments or orders; payment is not available yet. */
export interface WeeklyPlanRepository {
  /** GET /v1/catalog/vendors/:vendorId/weekly-plans (public, published only). */
  listByVendor(vendorId: VendorId): Promise<Result<readonly WeeklyMealPlan[]>>;
  /** GET /v1/catalog/weekly-plans/:id (public, published only). */
  get(planId: string): Promise<Result<WeeklyMealPlan>>;
  /** GET /v1/account/weekly-plan-requests: the signed-in customer's own requests. */
  listMine(): Promise<Result<readonly WeeklyPlanRequest[]>>;
  /** POST /v1/weekly-plans/:id/requests (customer); idempotent per plan and week. */
  request(planId: string, input: import("./api").WeeklyPlanRequestInput): Promise<Result<WeeklyPlanRequest>>;
  /** DELETE /v1/account/weekly-plan-requests/:id (owner only). */
  cancelRequest(requestId: string): Promise<Result<WeeklyPlanRequest>>;
  /** GET /v1/vendor/weekly-plans: every plan of the signed-in kitchen. */
  listVendorPlans(): Promise<Result<readonly WeeklyMealPlan[]>>;
  createPlan(input: import("./api").WeeklyPlanInput): Promise<Result<WeeklyMealPlan>>;
  updatePlan(planId: string, input: import("./api").WeeklyPlanPatch): Promise<Result<WeeklyMealPlan>>;
  /** GET /v1/vendor/weekly-plan-requests (no customer addresses). */
  listVendorRequests(): Promise<Result<readonly WeeklyPlanRequest[]>>;
  decideRequest(requestId: string, input: import("./api").WeeklyPlanDecisionInput): Promise<Result<WeeklyPlanRequest>>;
}

/** Stored vendor posts and their likes, comments and reactions. */
export interface PostRepository {
  /** GET /v1/vendor/posts: the signed-in kitchen's own posts. */
  listVendorPosts(): Promise<Result<readonly import("./read-schemas").VendorPostRecord[]>>;
  createPost(input: import("./api").VendorPostInput): Promise<Result<import("./read-schemas").VendorPostRecord>>;
  updatePost(postId: string, input: import("./api").VendorPostPatch): Promise<Result<import("./read-schemas").VendorPostRecord>>;
  deletePost(postId: string): Promise<Result<null>>;
  /** GET /v1/discovery/posts/:id/social (public; `liked`/`mine` reflect the signed-in viewer). */
  getSocial(postId: string): Promise<Result<import("./api").PostSocial>>;
  setLiked(postId: string, liked: boolean): Promise<Result<import("./api").PostSocial>>;
  addComment(postId: string, input: import("./api").PostCommentInput): Promise<Result<import("./api").PostSocial>>;
  /** Only the comment's author may delete it. */
  deleteComment(postId: string, commentId: string): Promise<Result<import("./api").PostSocial>>;
  /** null removes the viewer's reaction. */
  setCommentReaction(postId: string, commentId: string, reaction: "like" | "love" | null): Promise<Result<import("./api").PostSocial>>;
  /** POST /v1/admin/posts/:id/hide (admin, audited). */
  hidePost(postId: string, input: import("./api").ModerationReasonInput): Promise<Result<null>>;
}

export interface AppRepositories {
  discovery: DiscoveryRepository;
  catalog: CatalogRepository;
  delivery: DeliveryRepository;
  commerce: CommerceRepository;
  auth: AuthRepository;
  account: AccountRepository;
  vendor: VendorRepository;
  admin: AdminRepository;
  weeklyPlans: WeeklyPlanRepository;
  posts: PostRepository;
}

/* ========================================================================== */
/* Phase 4 operator (vendor + admin): owned by the web operator agent.        */
/* Declaration merging adds methods to VendorRepository / AdminRepository.    */
/* ========================================================================== */

export interface VendorRepository {
  /** GET /v1/vendor/catalog for the signed-in kitchen. */
  getCatalog(): Promise<Result<import("./api").VendorCatalogResponse>>;
  createDish(input: import("./api").VendorDishInput): Promise<Result<import("./api").VendorDish>>;
  updateDish(dishId: string, input: import("./api").VendorDishPatch): Promise<Result<import("./api").VendorDish>>;
  /** DELETE /v1/vendor/dishes/:id (soft archive). */
  archiveDish(dishId: string): Promise<Result<null>>;
  createMealDrop(input: import("./api").MealDropCreateInput): Promise<Result<import("./api").VendorMealDrop>>;
  /** status 'cancelled' is final and refunds every paid order of the drop. */
  updateMealDrop(
    mealDropId: string,
    input: import("./api").MealDropPatchInput,
  ): Promise<Result<Readonly<{ mealDrop: import("./api").VendorMealDrop; refundedOrders: number }>>>;
  replaceZones(input: import("./api").VendorZonesInput): Promise<Result<Readonly<{ zones: readonly import("./api").VendorZone[] }>>>;
  updateStorefront(input: import("./api").VendorStorefrontPatch): Promise<Result<import("./api").VendorStorefrontSettings>>;
  setHours(input: import("./api").OperatingHours): Promise<Result<import("./api").OperatingHours>>;
  /** POST /v1/vendor-applications (any signed-in user without a kitchen). */
  submitApplication(input: import("./api").VendorApplicationInput): Promise<Result<import("./api").VendorApplication>>;
  /** GET /v1/vendor-applications/mine; null when the user has not applied. */
  getMyApplication(): Promise<Result<import("./api").VendorApplication | null>>;
  /** 403 feature_disabled while FEATURE_PAYOUTS is off. */
  getBalance(): Promise<Result<import("./api").VendorBalance>>;
  getPayouts(): Promise<Result<readonly import("./api").PayoutLine[]>>;
  /** GET /v1/notifications (the signed-in user's own). */
  getNotifications(): Promise<Result<readonly import("./api").Notification[]>>;
  markNotificationRead(notificationId: string): Promise<Result<null>>;
}

export interface AdminRepository {
  listVendorApplications(): Promise<Result<readonly import("./api").VendorApplication[]>>;
  /** POST /v1/admin/vendors/:vendorId/review. */
  reviewVendorApplication(
    vendorId: string,
    input: import("./api").VendorApplicationReviewInput,
  ): Promise<Result<import("./api").VendorApplication>>;
  /** Visible reviews of one kitchen (GET /v1/catalog/vendors/:id/reviews); there is no admin-wide review list. */
  listVendorReviews(vendorId: string): Promise<Result<import("./api").VendorReviewsResponse>>;
  hideReview(reviewId: string, input: import("./api").ModerationReasonInput): Promise<Result<null>>;
  listSupportCases(): Promise<Result<readonly import("./api").AdminSupportCase[]>>;
  resolveSupportCase(caseId: string, input: import("./api").SupportResolveInput): Promise<Result<import("./api").SupportCase>>;
  setUserStatus(userId: string, input: import("./api").UserStatusInput): Promise<Result<Readonly<{ id: string; status: "active" | "restricted" }>>>;
  /** 403 feature_disabled while FEATURE_PAYOUTS is off. */
  listPayoutBatches(): Promise<Result<readonly import("./api").PayoutBatch[]>>;
  createPayoutBatch(input: import("./api").CreatePayoutBatchInput): Promise<Result<import("./api").PayoutBatch>>;
}

/* ========================================================================== */
/* Phase 4 customer: owned by the web end-user agent.                         */
/* Declaration merging adds a `customer` repository to AppRepositories.       */
/* ========================================================================== */

export interface CustomerRepository {
  /** GET /v1/catalog/vendors/:vendorId/reviews (public, hidden reviews excluded). */
  getVendorReviews(vendorId: VendorId): Promise<Result<import("./api").VendorReviewsResponse>>;
  /** POST /v1/orders/:id/review: owner only, once per delivered order. */
  submitReview(orderId: OrderId, input: import("./api").ReviewInput): Promise<Result<import("./api").PublicReview>>;
  /** GET /v1/support/cases: the signed-in user's own cases. */
  listSupportCases(): Promise<Result<readonly import("./api").SupportCase[]>>;
  createSupportCase(input: import("./api").SupportCaseInput): Promise<Result<import("./api").SupportCase>>;
  /** PATCH /v1/account/profile (name and email; the phone changes only through OTP). */
  updateProfile(input: import("./api").ProfilePatchInput): Promise<Result<CustomerProfile>>;
  createAddress(input: import("./api").AddressInput): Promise<Result<CustomerAddress>>;
  /** PATCH /v1/account/addresses/:id { isDefault: true }. */
  setDefaultAddress(addressId: string): Promise<Result<CustomerAddress>>;
  deleteAddress(addressId: string): Promise<Result<null>>;
  /** PUT (saved) or DELETE (unsaved) /v1/discovery/saved-posts/:postId; idempotent. */
  setPostSaved(postId: string, saved: boolean): Promise<Result<null>>;
  /** PUT (follow) or DELETE (unfollow) /v1/discovery/follows/:vendorId; idempotent. */
  setVendorFollowed(vendorId: VendorId, following: boolean): Promise<Result<null>>;
  /** GET /v1/notifications: the signed-in user's newest 50. */
  getNotifications(): Promise<Result<readonly import("./api").Notification[]>>;
  markNotificationRead(notificationId: string): Promise<Result<null>>;
}

export interface AppRepositories {
  customer: CustomerRepository;
}
