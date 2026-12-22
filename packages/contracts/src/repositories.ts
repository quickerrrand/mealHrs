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

/** An order as its owner sees it: `pickupCode` is generated server-side and returned only to the owner. */
export type CustomerOrder = Order & Readonly<{ pickupCode?: string | null }>;

export interface CommerceRepository {
  getOrders(): Promise<Result<readonly Order[]>>;
  getOrder(orderId: OrderId): Promise<Result<CustomerOrder>>;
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

export interface AppRepositories {
  discovery: DiscoveryRepository;
  catalog: CatalogRepository;
  delivery: DeliveryRepository;
  commerce: CommerceRepository;
  auth: AuthRepository;
  account: AccountRepository;
  vendor: VendorRepository;
  admin: AdminRepository;
}
