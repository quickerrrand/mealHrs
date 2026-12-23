import { fail, ok, type AppRepositories, type Issue, type PaymentStatusResponse, type Quote, type QuoteInput } from "@mealhrs/contracts";
import { asOrderId, ngn, type AreaId, type CartItem, type DishId, type MealDropId, type OfferId, type Order, type OrderId, type VendorId } from "@mealhrs/domain";
import { addresses, areas, dishes, mealDrops, offers, orders, posts, profile, vendors } from "./data";
import { vendorDashboard } from "./vendor-dashboard";
import { adminDashboard } from "./admin-dashboard";
import { operatorAdminMocks, operatorVendorMocks } from "./operator";
import { customerMocks } from "./customer"; // Phase 4 customer (web end-user agent)
import { postMocks, weeklyPlanMocks } from "./content";

const notFound = (label: string) => fail({ code: "not_found", message: `${label} was not found.`, retryable: false });

const findVendor = (vendorId: VendorId) => vendors.find((vendor) => vendor.id === vendorId);
const findDish = (dishId: DishId) => dishes.find((dish) => dish.id === dishId);
const findOffer = (offerId: OfferId) => offers.find((offer) => offer.id === offerId);
const toFeedItem = (post: (typeof posts)[number]) => {
  const vendor = findVendor(post.vendorId);
  if (!vendor) return null;
  const offer = post.linkedOfferId ? findOffer(post.linkedOfferId) : undefined;
  const dish = offer ? findDish(offer.dishId) : undefined;
  return {
    post,
    vendor,
    ...(offer ? { offer } : {}),
    ...(dish ? { dish } : {}),
  };
};

// Mock mode never fakes a saved mutation: vendor/admin writes need the HTTP API.
const previewOnly = (what: string) => `${what}: not available in this frontend preview (no API connected). Nothing was saved.`;

/* ----------------------- Preview commerce (mock mode only) ----------------------- */
// Deterministic in-memory stand-ins for the server quote, checkout and payment simulator.
// They exist so local development and tests run without the API; nothing here is a real order or payment.

const PREVIEW_SERVICE_FEE_KOBO = 25_000;
const PREVIEW_DELIVERY_FEE_KOBO = 120_000;
const previewOrders = new Map<string, Order>();
const previewPayments = new Map<string, PaymentStatusResponse>();
const previewCheckouts = new Map<string, { order: Order; reference: string }>();
let previewSequence = 0;

export function quotePreview(input: QuoteInput, now: Date = new Date()): Quote {
  const issues: Issue[] = [];
  const lines: Quote["lines"][number][] = [];
  const drop = input.mealDropId ? mealDrops.find((candidate) => candidate.id === input.mealDropId) : undefined;
  for (const item of input.items) {
    const offer = findOffer(item.offerId);
    const dish = offer ? findDish(offer.dishId) : undefined;
    if (!offer || !dish) {
      issues.push({ code: "unavailable", offerId: item.offerId, message: "This item is no longer on the menu." });
      continue;
    }
    if (offer.vendorId !== input.vendorId) {
      issues.push({ code: "wrong_vendor", offerId: offer.id, message: `${dish.name} is from a different kitchen.` });
      continue;
    }
    if (offer.availability.status === "unavailable") {
      issues.push({ code: "unavailable", offerId: offer.id, message: `${dish.name}: ${offer.availability.reason}` });
    }
    if (input.orderingMode === "meal_drop") {
      const dropItem = drop?.items.find((candidate) => candidate.offerId === offer.id);
      if (!drop || !dropItem) issues.push({ code: "unavailable", offerId: offer.id, message: `${dish.name} is not part of this Meal Drop.` });
      else if (Date.parse(drop.cutoffAt) <= now.getTime() || drop.status === "cutoff_passed") issues.push({ code: "cutoff_passed", offerId: offer.id, message: "Ordering for this Meal Drop has closed." });
      else if (item.quantity > dropItem.quantityLimit) issues.push({ code: "quantity_limit", offerId: offer.id, message: `You can pre-order up to ${dropItem.quantityLimit} of ${dish.name}.` });
    }
    const choices = dish.optionGroups.flatMap((group) => group.choices);
    const optionsNaira = (item.optionIds ?? []).reduce((sum, optionId) => sum + (choices.find((choice) => choice.id === optionId)?.priceDelta.amount ?? 0), 0);
    const unitKobo = (offer.price.amount + optionsNaira) * 100;
    lines.push({ offerId: offer.id, dishId: dish.id, name: dish.name, quantity: item.quantity, unitKobo, lineKobo: unitKobo * item.quantity });
  }
  let eligibility: Quote["eligibility"] = { status: "eligible" };
  if (input.fulfillmentMode === "delivery") {
    if (input.areaId === "area-ikeja") eligibility = { status: "outside_area", reason: "This kitchen does not deliver to Ikeja yet." };
    else if (input.vendorId === "vendor-butter-crumb") eligibility = { status: "mode_unavailable", reason: "This kitchen offers pickup only." };
  }
  if (eligibility.status !== "eligible") issues.push({ code: "not_eligible", message: eligibility.reason ?? "Delivery is not available." });
  const subtotalKobo = lines.reduce((sum, line) => sum + line.lineKobo, 0);
  const deliveryFeeKobo = input.fulfillmentMode === "delivery" ? PREVIEW_DELIVERY_FEE_KOBO : 0;
  const tipKobo = input.tipKobo ?? 0;
  return {
    currency: "NGN",
    lines,
    subtotalKobo,
    deliveryFeeKobo,
    serviceFeeKobo: PREVIEW_SERVICE_FEE_KOBO,
    tipKobo,
    totalKobo: subtotalKobo + deliveryFeeKobo + PREVIEW_SERVICE_FEE_KOBO + tipKobo,
    eligibility,
    issues,
  };
}

const findPreviewOrder = (orderId: string) => previewOrders.get(orderId) ?? orders.find((candidate) => candidate.id === orderId);

export const mockRepositories: AppRepositories = {
  discovery: {
    async getFeed({ mode, areaId, cursor }) {
      const start = cursor ? Number.parseInt(cursor, 10) : 0;
      const eligibleVendorIds = areaId === "area-ikeja" ? new Set<VendorId>() : new Set(vendors.slice(0, 2).map((vendor) => vendor.id));
      const followedVendorIds = new Set(vendors.slice(0, 2).map((vendor) => vendor.id));
      const filtered = posts.filter((post) =>
        mode === "near_me" ? eligibleVendorIds.has(post.vendorId) :
        mode === "following" ? followedVendorIds.has(post.vendorId) : true,
      );
      const items = filtered.slice(start, start + 3).flatMap((post) => {
        const item = toFeedItem(post);
        return item ? [item] : [];
      });
      const nextCursor = start + items.length < filtered.length ? String(start + items.length) : null;
      return ok({ items, nextCursor });
    },
    async search({ query, areaId }) {
      const normalized = query.trim().toLocaleLowerCase();
      const matches = (value: string) => value.toLocaleLowerCase().includes(normalized);
      const localVendorIds = areaId === "area-ikeja" ? new Set<VendorId>() : new Set(vendors.map((vendor) => vendor.id));
      return ok({
        dishes: offers.flatMap((offer) => {
          const dish = findDish(offer.dishId);
          const vendor = findVendor(offer.vendorId);
          if (!dish || !vendor || !localVendorIds.has(vendor.id) || (!matches(dish.name) && !matches(dish.category) && !matches(vendor.name))) return [];
          return [{ dish, offer, vendor }];
        }),
        vendors: vendors.filter((vendor) => localVendorIds.has(vendor.id) && (matches(vendor.name) || matches(vendor.category))),
        posts: posts.filter((post) => matches(post.caption)),
      });
    },
    async getSavedPosts() {
      return ok(posts.slice(0, 2).flatMap((post) => {
        const item = toFeedItem(post);
        return item ? [item] : [];
      }));
    },
    async getFollowedVendors() {
      return ok(vendors.slice(0, 2));
    },
  },
  catalog: {
    async listMeals() {
      return ok(offers.flatMap((offer) => {
        const dish = findDish(offer.dishId);
        const vendor = findVendor(offer.vendorId);
        return dish && vendor ? [{ dish, offer, vendor }] : [];
      }));
    },
    async getVendorBySlug(slug) {
      const vendor = vendors.find((candidate) => candidate.slug === slug);
      return vendor ? ok(vendor) : notFound("Kitchen");
    },
    async getVendorMenu(vendorId) {
      return ok(offers.flatMap((offer) => {
        if (offer.vendorId !== vendorId) return [];
        const dish = findDish(offer.dishId);
        return dish ? [{ dish, offer }] : [];
      }));
    },
    async getVendorMealDrops(vendorId) {
      return ok(mealDrops.filter((mealDrop) => mealDrop.vendorId === vendorId));
    },
    async getDish(dishId) {
      const dish = findDish(dishId);
      if (!dish) return notFound("Dish");
      const offer = offers.find((candidate) => candidate.dishId === dishId);
      const vendor = findVendor(dish.vendorId);
      return offer && vendor ? ok({ dish, offer, vendor }) : notFound("Offer");
    },
    async getOffer(offerId) {
      const offer = findOffer(offerId);
      return offer ? ok(offer) : notFound("Offer");
    },
    async getMealDrop(mealDropId: MealDropId) {
      const mealDrop = mealDrops.find((candidate) => candidate.id === mealDropId);
      if (!mealDrop) return notFound("Meal Drop");
      const vendor = findVendor(mealDrop.vendorId);
      const dropDishes = mealDrop.items.flatMap((item) => {
        const dish = findDish(item.dishId);
        return dish ? [dish] : [];
      });
      return vendor ? ok({ mealDrop, vendor, dishes: dropDishes }) : notFound("Kitchen");
    },
  },
  delivery: {
    async getAreas() {
      return ok(areas.map((area) => ({ id: area.id, name: area.name, state: area.state })));
    },
    async checkEligibility({ vendorId, areaId }: { vendorId: VendorId; areaId: AreaId }) {
      if (areaId === "area-ikeja") {
        return ok({ status: "outside_area", vendorId, areaId, reason: "This kitchen does not deliver to Ikeja yet." });
      }
      if (vendorId === "vendor-butter-crumb") {
        return ok({ status: "pickup_only", vendorId, areaId, pickupWindow: "Saturday, 9:00 AM–12:00 PM", reason: "This bakery drop is pickup only." });
      }
      return ok({ status: "eligible", vendorId, areaId, deliveryFee: { amount: 1200, currency: "NGN" }, estimate: "35–50 min" });
    },
  },
  commerce: {
    async getOrders() {
      return ok([...previewOrders.values(), ...orders]);
    },
    async getOrder(orderId: OrderId) {
      const order = findPreviewOrder(orderId);
      return order ? ok(order) : notFound("Order");
    },
    async quote(input) {
      return ok(quotePreview(input));
    },
    async checkout(input) {
      const existing = previewCheckouts.get(input.idempotencyKey);
      if (existing) {
        return ok({ order: existing.order, payment: { provider: "simulator", reference: existing.reference, authorizationUrl: `/checkout/payment-result?reference=${existing.reference}&simulated=1` } });
      }
      const quote = quotePreview(input);
      if (quote.issues.length) {
        return fail({ code: "conflict", message: "Some items need attention.", retryable: false, apiCode: "checkout_issues", issues: quote.issues });
      }
      previewSequence += 1;
      const orderId = asOrderId(`order-preview-${previewSequence}`);
      const reference = `MH-PREVIEW-${previewSequence}`;
      const items: CartItem[] = quote.lines.map((line) => {
        const dish = findDish(line.dishId);
        return { id: `${line.offerId}-${previewSequence}`, dishId: line.dishId, offerId: line.offerId, name: line.name, imageUrl: dish?.imageUrl ?? "", unitPrice: ngn(line.unitKobo / 100), quantity: line.quantity, selectedOptions: [] };
      });
      const order: Order = {
        id: orderId,
        reference,
        vendorId: input.vendorId,
        vendorName: findVendor(input.vendorId)?.name ?? "Kitchen",
        orderingMode: input.orderingMode,
        fulfillmentMode: input.fulfillmentMode,
        fulfillmentStatus: "scheduled",
        orderStatus: "pending_vendor",
        paymentStatus: "pending",
        fulfillmentWindow: "Preview window",
        subtotal: ngn(quote.subtotalKobo / 100),
        deliveryFee: ngn(quote.deliveryFeeKobo / 100),
        serviceFee: ngn(quote.serviceFeeKobo / 100),
        total: ngn(quote.totalKobo / 100),
        createdAt: new Date().toISOString(),
        items,
        events: [{ label: "Preview order created", occurredAt: "Just now", detail: "Awaiting simulated payment." }],
        pickupCode: null,
      };
      previewOrders.set(orderId, order);
      previewCheckouts.set(input.idempotencyKey, { order, reference });
      previewPayments.set(reference, { reference, orderId, paymentStatus: "pending", orderStatus: "pending_vendor" });
      return ok({ order, payment: { provider: "simulator", reference, authorizationUrl: `/checkout/payment-result?reference=${reference}&simulated=1` } });
    },
    async getPaymentStatus(reference: string) {
      const status = previewPayments.get(reference);
      return status ? ok(status) : notFound("Payment");
    },
    async completeSimulatedPayment(reference: string, { outcome }) {
      const status = previewPayments.get(reference);
      if (!status) return notFound("Payment");
      if (status.paymentStatus !== "pending") return ok(null);
      const paymentStatus = outcome === "success" ? "paid" : "failed";
      previewPayments.set(reference, { ...status, paymentStatus });
      const order = previewOrders.get(status.orderId);
      if (order) previewOrders.set(order.id, { ...order, paymentStatus });
      return ok(null);
    },
    async getPlatformStatus() {
      return ok({ checkoutFrozen: false, reason: null, updatedAt: "2026-01-01T00:00:00.000Z" });
    },
  },
  auth: {
    async requestOtp() {
      return ok({ sent: true, devCode: "000000" });
    },
    async verifyOtp({ phone, code, name }) {
      if (code !== "000000") return fail({ code: "invalid", message: "That code is not correct.", retryable: false, apiCode: "validation_failed" });
      return ok({
        user: { id: "preview-user", role: "customer", vendorId: null, name: name ?? "Preview customer", phone },
        sessionToken: "preview-session-token",
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      });
    },
    async getMe() {
      return ok({ id: "preview-user", role: "customer", vendorId: null, name: "Preview customer", phone: null });
    },
    async logout() {
      return ok(null);
    },
  },
  account: {
    async getProfile() {
      return ok(profile);
    },
    async getAddresses() {
      return ok(addresses);
    },
  },
  vendor: {
    async getDashboard() {
      return ok(vendorDashboard);
    },
    async transitionOrder() {
      return fail({ code: "unavailable", message: previewOnly("Order updates"), retryable: false });
    },
    ...operatorVendorMocks, // Phase 4 operator (web operator agent)
  },
  admin: {
    async getDashboard() {
      return ok(adminDashboard);
    },
    async setKillswitch() {
      return fail({ code: "unavailable", message: previewOnly("The checkout freeze"), retryable: false });
    },
    async refundOrder() {
      return fail({ code: "unavailable", message: previewOnly("Refunds"), retryable: false });
    },
    ...operatorAdminMocks, // Phase 4 operator (web operator agent)
  },
  customer: customerMocks, // Phase 4 customer (web end-user agent)
  weeklyPlans: weeklyPlanMocks,
  posts: postMocks,
};
