import { fail, ok, type CustomerRepository, type Notification, type PublicReview, type SupportCase } from "@mealhrs/contracts";
import { vendors } from "./data";

/*
 * Phase 4 customer preview fixtures (web end-user agent). Reads return clearly fictional data;
 * every write fails with a "nothing was saved" message so the preview never fakes a saved action.
 */

const previewOnly = (what: string) =>
  fail({ code: "unavailable", message: `${what}: not available in this frontend preview (no API connected). Nothing was saved.`, retryable: false });

export const previewCustomerReviews: PublicReview[] = [
  { id: "preview-review-1", authorName: "Chinedu O.", rating: 5, comment: "Preview review: tender meat, smoky jollof and it arrived hot.", createdAt: "2026-11-14T14:30:00.000Z" },
  { id: "preview-review-2", authorName: "Amina B.", rating: 4, comment: "Preview review: great packaging and generous plantain.", createdAt: "2026-11-10T12:15:00.000Z" },
];

export const previewCustomerCases: readonly SupportCase[] = [
  {
    id: "preview-case-1",
    orderId: "order-mh-19733",
    orderReference: "MH-19733",
    category: "order_issue",
    message: "Preview case: one drink was missing from the order.",
    status: "resolved",
    resolution: "no_refund",
    resolutionNote: "Preview resolution: the kitchen sent the drink with the next order.",
    refundId: null,
    createdAt: "2026-11-20T09:00:00.000Z",
    resolvedAt: "2026-11-20T15:00:00.000Z",
  },
];

export const previewCustomerNotifications: readonly Notification[] = [
  {
    id: "preview-customer-notification-1",
    kind: "order_update",
    title: "Preview: Amaka's Kitchen is preparing MH-20481",
    body: "Preview notification: your order is being prepared.",
    orderId: "order-mh-20481",
    readAt: null,
    createdAt: "2026-12-01T12:05:00.000Z",
  },
];

export const customerMocks: CustomerRepository = {
  async getVendorReviews(vendorId) {
    const vendor = vendors.find((candidate) => candidate.id === vendorId);
    if (!vendor) return fail({ code: "not_found", message: "Kitchen was not found.", retryable: false });
    return ok(vendor.rating === null ? { items: [], average: null, count: 0 } : { items: previewCustomerReviews, average: vendor.rating, count: vendor.reviewCount });
  },
  submitReview: async () => previewOnly("Publishing a review"),
  async listSupportCases() {
    return ok(previewCustomerCases);
  },
  createSupportCase: async () => previewOnly("Submitting a support case"),
  updateProfile: async () => previewOnly("Saving your profile"),
  createAddress: async () => previewOnly("Saving an address"),
  setDefaultAddress: async () => previewOnly("Changing your default address"),
  deleteAddress: async () => previewOnly("Removing an address"),
  setPostSaved: async () => previewOnly("Saving posts"),
  setVendorFollowed: async () => previewOnly("Following kitchens"),
  async getNotifications() {
    return ok(previewCustomerNotifications);
  },
  markNotificationRead: async () => previewOnly("Marking notifications read"),
};
