import { vendorCatalogResponseSchema, vendorApplicationSchema, adminSupportCaseSchema, notificationSchema } from "@mealhrs/contracts";
import { describe, expect, it } from "vitest";
import { previewApplications, previewCatalog, previewNotifications, previewSupportCases } from "./operator";
import { mockRepositories } from "./repositories";

describe("operator preview mocks", () => {
  it("fixtures match the API contract schemas", () => {
    expect(vendorCatalogResponseSchema.safeParse(previewCatalog).success).toBe(true);
    for (const item of previewApplications) expect(vendorApplicationSchema.safeParse(item).success).toBe(true);
    for (const item of previewSupportCases) expect(adminSupportCaseSchema.safeParse(item).success).toBe(true);
    for (const item of previewNotifications) expect(notificationSchema.safeParse(item).success).toBe(true);
  });

  it("never fakes a saved write and only exposes last4 of bank accounts", async () => {
    const cancel = await mockRepositories.vendor.updateMealDrop("drop-sunday-jollof", { status: "cancelled" });
    expect(cancel).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(cancel.ok ? "" : cancel.error.message).toMatch(/Nothing was saved/);
    const resolve = await mockRepositories.admin.resolveSupportCase("case-preview-1", {
      resolution: "refund_full",
      note: "Leaking container",
      idempotencyKey: "4b9b1b0e-8f0e-4d7c-9a51-0c4cf0f0a001",
    });
    expect(resolve.ok).toBe(false);
    expect(JSON.stringify(previewApplications)).not.toMatch(/\d{10}/);
  });

  it("payouts answer feature_disabled like the API with FEATURE_PAYOUTS off", async () => {
    const balance = await mockRepositories.vendor.getBalance();
    const batches = await mockRepositories.admin.listPayoutBatches();
    expect(balance).toMatchObject({ ok: false, error: { apiCode: "feature_disabled" } });
    expect(batches).toMatchObject({ ok: false, error: { apiCode: "feature_disabled" } });
  });
});
