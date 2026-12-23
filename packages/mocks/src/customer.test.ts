import { describe, expect, it } from "vitest";
import {
  customerAddressSchema,
  customerProfileSchema,
  deliveryEligibilitySchema,
  feedPageSchema,
  mealDropDetailSchema,
  mealListingSchema,
  menuOfferSchema,
  orderReadSchema,
  searchResultsSchema,
  vendorMenuSchema,
  vendorReviewsResponseSchema,
  vendorSchema,
  notificationSchema,
  supportCaseSchema,
} from "@mealhrs/contracts";
import { asAreaId, asMealDropId, asOfferId, asOrderId, asVendorId } from "@mealhrs/domain";
import { mockRepositories } from "./repositories";

const data = <T>(result: { ok: true; data: T } | { ok: false }) => {
  if (!result.ok) throw new Error("expected ok");
  return result.data;
};

describe("customer mock adapter", () => {
  it("never fakes a saved customer write", async () => {
    const { customer } = mockRepositories;
    const writes = await Promise.all([
      customer.submitReview(asOrderId("order-mh-19733"), { rating: 5, comment: "Lovely" }),
      customer.createSupportCase({ category: "other", message: "Something went wrong here" }),
      customer.updateProfile({ name: "Ada" }),
      customer.createAddress({ label: "Home", line1: "12 Community Road", areaId: "area-ikotun", areaName: "Ikotun" }),
      customer.setDefaultAddress("address-home"),
      customer.deleteAddress("address-home"),
      customer.setPostSaved("post-1", true),
      customer.setVendorFollowed(asVendorId("vendor-amaka"), true),
      customer.markNotificationRead("n-1"),
    ]);
    for (const result of writes) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toMatch(/Nothing was saved/);
    }
  });

  it("returns reviews, cases and notifications in their API shapes", async () => {
    const { customer } = mockRepositories;
    vendorReviewsResponseSchema.parse(data(await customer.getVendorReviews(asVendorId("vendor-amaka"))));
    for (const item of data(await customer.listSupportCases())) supportCaseSchema.parse(item);
    for (const item of data(await customer.getNotifications())) notificationSchema.parse(item);
    expect((await customer.getVendorReviews(asVendorId("missing"))).ok).toBe(false);
  });
});

describe("EG-11 read schemas accept the domain fixtures", () => {
  it("parses every legacy read the web adapter validates", async () => {
    const r = mockRepositories;
    const area = asAreaId("area-ikotun");
    feedPageSchema.parse(data(await r.discovery.getFeed({ mode: "explore_nigeria", areaId: area })));
    searchResultsSchema.parse(data(await r.discovery.search({ query: "jollof", areaId: area })));
    for (const item of data(await r.discovery.getFollowedVendors())) vendorSchema.parse(item);
    for (const item of data(await r.catalog.listMeals())) mealListingSchema.parse(item);
    vendorMenuSchema.parse(data(await r.catalog.getVendorMenu(asVendorId("vendor-amaka"))));
    menuOfferSchema.parse(data(await r.catalog.getOffer(asOfferId("offer-jollof-now"))));
    mealDropDetailSchema.parse(data(await r.catalog.getMealDrop(asMealDropId("drop-sunday-jollof"))));
    deliveryEligibilitySchema.parse(data(await r.delivery.checkEligibility({ vendorId: asVendorId("vendor-amaka"), areaId: area })));
    for (const order of data(await r.commerce.getOrders())) orderReadSchema.parse(order);
    customerProfileSchema.parse(data(await r.account.getProfile()));
    for (const address of data(await r.account.getAddresses())) customerAddressSchema.parse(address);
  });

  it("rejects drifted shapes instead of passing them through", () => {
    expect(vendorSchema.safeParse({ id: "vendor-amaka", slug: "amakas-kitchen", name: "Amaka's Kitchen" }).success).toBe(false);
    expect(mealDropDetailSchema.safeParse({ mealDrop: { id: "d", name: "Drop", scheduledDate: "2026-12-01" }, vendor: null, dishes: [] }).success).toBe(false);
  });
});
