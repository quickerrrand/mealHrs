import { beforeEach, describe, expect, it, vi } from "vitest";
import { fail, ok } from "@mealhrs/contracts";

const customer = vi.hoisted(() => ({
  submitReview: vi.fn(), createSupportCase: vi.fn(), updateProfile: vi.fn(), createAddress: vi.fn(),
  setDefaultAddress: vi.fn(), deleteAddress: vi.fn(), setPostSaved: vi.fn(), setVendorFollowed: vi.fn(), markNotificationRead: vi.fn(),
}));
const discovery = vi.hoisted(() => ({ getSavedPosts: vi.fn(), getFollowedVendors: vi.fn() }));
const session = vi.hoisted(() => ({ requireRole: vi.fn(), getSessionUser: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn());

vi.mock("@/lib/repositories", () => ({ repositories: { customer, discovery }, usesHttpApi: true }));
vi.mock("@/lib/session", () => session);
vi.mock("next/cache", () => ({ refresh }));

const { submitReviewAction } = await import("@/features/reviews/actions");
const { createSupportCaseAction } = await import("@/features/support/actions");
const { updateProfileAction, createAddressAction, deleteAddressAction } = await import("@/features/account/actions");
const { getSocialStateAction, setVendorFollowedAction } = await import("@/features/saved/actions");
const { markNotificationReadAction } = await import("@/features/notifications/actions");

const user = { id: "u1", role: "customer", vendorId: null, name: "Ada", phone: "+2348031234567" };

describe("customer server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.requireRole.mockResolvedValue(user);
    session.getSessionUser.mockResolvedValue(user);
  });

  it("validates review input before calling the API and refreshes after success", async () => {
    expect(await submitReviewAction("order-1", { rating: 6, comment: "" })).toMatchObject({ ok: false });
    expect(customer.submitReview).not.toHaveBeenCalled();
    customer.submitReview.mockResolvedValue(ok({ id: "r1", authorName: "Ada", rating: 5, comment: "", createdAt: "2026-12-01T10:00:00.000Z" }));
    expect(await submitReviewAction("order-1", { rating: 5, comment: "" })).toMatchObject({ ok: true });
    expect(customer.submitReview).toHaveBeenCalledWith("order-1", { rating: 5, comment: "" });
    expect(refresh).toHaveBeenCalled();
  });

  it("passes API user errors through and hides outages behind a retry message", async () => {
    customer.submitReview.mockResolvedValue(fail({ code: "conflict", message: "You have already reviewed this order.", retryable: false, apiCode: "conflict" }));
    expect(await submitReviewAction("order-1", { rating: 4, comment: "ok" })).toEqual({ ok: false, message: "You have already reviewed this order." });
    customer.createSupportCase.mockResolvedValue(fail({ code: "unknown", message: "API request failed with status 500", retryable: true, apiCode: "internal" }));
    const outage = await createSupportCaseAction({ category: "other", message: "Something is wrong here" });
    expect(outage).toEqual({ ok: false, message: "We couldn't submit your case. Nothing was sent; try again in a moment." });
    customer.updateProfile.mockResolvedValue(fail({ code: "invalid", message: "Sign in", retryable: false, apiCode: "unauthenticated" }));
    expect(await updateProfileAction({ name: "Ada Obi" })).toEqual({ ok: false, message: "Your session has ended. Sign in again to continue." });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the preview refusal from the mock adapter rather than pretending to save", async () => {
    customer.createAddress.mockResolvedValue(fail({ code: "unavailable", message: "Saving an address: not available in this frontend preview (no API connected). Nothing was saved.", retryable: false }));
    const result = await createAddressAction({ label: "Home", line1: "12 Community Road", areaId: "area-ikotun", areaName: "Ikotun" });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/Nothing was saved/) });
  });

  it("requires a signed-in user for every write", async () => {
    session.requireRole.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(deleteAddressAction("a1")).rejects.toThrow("NEXT_REDIRECT");
    await expect(markNotificationReadAction("n1")).rejects.toThrow("NEXT_REDIRECT");
    expect(customer.deleteAddress).not.toHaveBeenCalled();
    session.getSessionUser.mockResolvedValue(null);
    expect(await setVendorFollowedAction("vendor-amaka", true)).toEqual({ ok: false, message: "Sign in to save posts and follow kitchens." });
    expect(await getSocialStateAction()).toEqual({ ok: true, data: { savedPostIds: [], followedVendorIds: [] } });
    expect(customer.setVendorFollowed).not.toHaveBeenCalled();
  });

  it("loads saved post and follow ids for a signed-in user", async () => {
    discovery.getSavedPosts.mockResolvedValue(ok([{ post: { id: "post-vendor-amaka" } }]));
    discovery.getFollowedVendors.mockResolvedValue(ok([{ id: "vendor-amaka" }]));
    expect(await getSocialStateAction()).toEqual({ ok: true, data: { savedPostIds: ["post-vendor-amaka"], followedVendorIds: ["vendor-amaka"] } });
    customer.setVendorFollowed.mockResolvedValue(ok(null));
    expect(await setVendorFollowedAction("vendor-amaka", false)).toEqual({ ok: true, data: null });
    expect(customer.setVendorFollowed).toHaveBeenCalledWith("vendor-amaka", false);
  });
});
