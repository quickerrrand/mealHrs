import {
  fail,
  ok,
  type AdminRepository,
  type AdminSupportCase,
  type Notification,
  type PublicReview,
  type VendorApplication,
  type VendorCatalogResponse,
  type VendorRepository,
} from "@mealhrs/contracts";
import { areas, dishes, mealDrops, offers } from "./data";

/*
 * Phase 4 operator (vendor + admin) preview fixtures. Reads return clearly fictional data; every write fails
 * with a "nothing was saved" message, and payouts answer feature_disabled like the API with FEATURE_PAYOUTS off.
 */

const previewOnly = (what: string) =>
  fail({ code: "unavailable", message: `${what}: not available in this frontend preview (no API connected). Nothing was saved.`, retryable: false });
const payoutsOff = () =>
  fail({ code: "invalid", message: "Payouts are not available yet.", retryable: false, apiCode: "feature_disabled" });

const PREVIEW_VENDOR = "vendor-amaka";

export const previewCatalog: VendorCatalogResponse = {
  dishes: dishes
    .filter((dish) => dish.vendorId === PREVIEW_VENDOR)
    .map((dish) => ({
      id: dish.id,
      name: dish.name,
      description: dish.description,
      category: dish.category,
      priceKobo: (offers.find((offer) => offer.dishId === dish.id)?.price.amount ?? 0) * 100,
      imageUrl: dish.imageUrl,
      allergens: [...dish.allergens],
      optionGroups: dish.optionGroups.map((group) => ({
        id: group.id,
        name: group.name,
        required: group.required,
        maxSelect: group.selection === "single" ? 1 : group.choices.length,
        options: group.choices.map((choice) => ({ id: choice.id, name: choice.name, priceDeltaKobo: choice.priceDelta.amount * 100 })),
      })),
      isAvailable: true,
      restricted: false,
    })),
  mealDrops: mealDrops
    .filter((drop) => drop.vendorId === PREVIEW_VENDOR)
    .map((drop) => ({
      id: drop.id,
      dishId: drop.items[0]?.dishId ?? "",
      title: drop.name,
      batchDate: drop.fulfillmentDate,
      cutoffAt: new Date(drop.cutoffAt).toISOString(),
      portionsMax: drop.capacity,
      portionsReserved: drop.capacity - drop.remainingCapacity,
      maxPerOrder: drop.items[0]?.quantityLimit ?? 1,
      status: "open" as const,
    })),
  zones: areas.slice(0, 2).map((area) => ({
    areaId: area.id,
    name: area.name,
    state: area.state,
    enabled: true,
    deliveryFeeKobo: 120_000,
    minimumOrderKobo: 300_000,
    estimate: "35–50 min",
    immediateEnabled: true,
    scheduledEnabled: true,
  })),
  storefront: {
    name: "Amaka's Kitchen",
    slug: "amakas-kitchen",
    description: "Home-style Nigerian meals cooked in small batches.",
    whatsAppPhone: null,
    pickupAddress: null,
    pickupWindowNote: null,
    fulfillmentModes: ["delivery", "pickup"],
    acceptsOrders: true,
  },
  hours: { days: [], specialClosureNote: null },
};

export const previewNotifications: readonly Notification[] = [
  {
    id: "preview-notification-1",
    kind: "order_paid",
    title: "New paid order MH-20481",
    body: "Preview notification: 1× Jollof Rice & Chicken for delivery to Ikotun.",
    orderId: "order-mh-20481",
    readAt: null,
    createdAt: "2026-11-07T11:02:00.000Z",
  },
  {
    id: "preview-notification-2",
    kind: "refund_processed",
    title: "Refund processed for MH-19733",
    body: "Preview notification: the customer was refunded in full.",
    orderId: "order-mh-19733",
    readAt: "2026-11-06T16:00:00.000Z",
    createdAt: "2026-11-06T15:40:00.000Z",
  },
];

const application = (overrides: Partial<VendorApplication> & Pick<VendorApplication, "id" | "vendorId" | "kitchenName">): VendorApplication => ({
  applicant: { id: `user-${overrides.id}`, name: "Preview applicant" },
  category: "Nigerian home meals",
  publicArea: "Egbe, Lagos",
  state: "Lagos",
  areaIds: ["area-egbe"],
  status: "submitted",
  reviewNote: null,
  cacNumber: null,
  hygieneCertNumber: "LSEH-PREVIEW-001",
  hygieneCertVerified: false,
  bankName: "Preview Bank",
  accountNumberLast4: "4321",
  accountName: "Preview Applicant",
  submittedAt: "2026-11-05T09:00:00.000Z",
  reviewedAt: null,
  ...overrides,
});

export const previewApplications: readonly VendorApplication[] = [
  application({ id: "application-preview-1", vendorId: "vendor-preview-egbe", kitchenName: "Egbe Soup Corner" }),
  application({
    id: "application-preview-2",
    vendorId: "vendor-preview-ikeja",
    kitchenName: "Ikeja Small Chops",
    status: "changes_requested",
    reviewNote: "Upload a clearer hygiene certificate.",
    hygieneCertNumber: null,
    reviewedAt: "2026-11-06T10:00:00.000Z",
  }),
];

export const previewReviews: readonly PublicReview[] = [
  { id: "review-preview-1", authorName: "Teni A.", rating: 5, comment: "Preview review: the jollof was smoky and hot.", createdAt: "2026-11-06T19:00:00.000Z" },
  { id: "review-preview-2", authorName: "Kunle O.", rating: 2, comment: "Preview review: arrived later than the estimate.", createdAt: "2026-11-05T20:30:00.000Z" },
];

export const previewSupportCases: readonly AdminSupportCase[] = [
  {
    id: "case-preview-1",
    orderId: "order-mh-20481",
    orderReference: "MH-20481",
    category: "order_issue",
    message: "Preview case: the soup container leaked during delivery.",
    status: "open",
    resolution: null,
    resolutionNote: null,
    refundId: null,
    createdAt: "2026-11-07T13:10:00.000Z",
    resolvedAt: null,
    customerName: "Teni Adebayo",
  },
  {
    id: "case-preview-2",
    orderId: null,
    orderReference: null,
    category: "account",
    message: "Preview case: I cannot update my phone number.",
    status: "resolved",
    resolution: "no_refund",
    resolutionNote: "Explained how to contact support.",
    refundId: null,
    createdAt: "2026-11-04T08:00:00.000Z",
    resolvedAt: "2026-11-04T09:00:00.000Z",
    customerName: "Chidera Okafor",
  },
];

type OperatorVendorMethods = Omit<VendorRepository, "getDashboard" | "transitionOrder">;
type OperatorAdminMethods = Omit<AdminRepository, "getDashboard" | "setKillswitch" | "refundOrder">;

export const operatorVendorMocks: OperatorVendorMethods = {
  async getCatalog() {
    return ok(previewCatalog);
  },
  createDish: async () => previewOnly("Adding dishes"),
  updateDish: async () => previewOnly("Dish updates"),
  archiveDish: async () => previewOnly("Archiving dishes"),
  createMealDrop: async () => previewOnly("Meal Drops"),
  updateMealDrop: async () => previewOnly("Meal Drop updates"),
  replaceZones: async () => previewOnly("Delivery zones"),
  updateStorefront: async () => previewOnly("Storefront settings"),
  setHours: async () => previewOnly("Opening hours"),
  submitApplication: async () => previewOnly("Kitchen applications"),
  async getMyApplication() {
    return ok(null);
  },
  getBalance: async () => payoutsOff(),
  getPayouts: async () => payoutsOff(),
  async getNotifications() {
    return ok(previewNotifications);
  },
  markNotificationRead: async () => previewOnly("Marking notifications read"),
};

export const operatorAdminMocks: OperatorAdminMethods = {
  async listVendorApplications() {
    return ok(previewApplications);
  },
  reviewVendorApplication: async () => previewOnly("Application reviews"),
  async listVendorReviews(vendorId) {
    const items = vendorId === PREVIEW_VENDOR ? previewReviews : [];
    const average = items.length ? items.reduce((sum, review) => sum + review.rating, 0) / items.length : null;
    return ok({ items: [...items], average, count: items.length });
  },
  hideReview: async () => previewOnly("Hiding reviews"),
  async listSupportCases() {
    return ok(previewSupportCases);
  },
  resolveSupportCase: async () => previewOnly("Resolving support cases"),
  setUserStatus: async () => previewOnly("Account restrictions"),
  listPayoutBatches: async () => payoutsOff(),
  createPayoutBatch: async () => payoutsOff(),
};
