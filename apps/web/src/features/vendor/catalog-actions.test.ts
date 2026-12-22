import { beforeEach, describe, expect, it, vi } from "vitest";

const repos = vi.hoisted(() => ({
  vendor: { updateMealDrop: vi.fn(), createDish: vi.fn(), submitApplication: vi.fn() },
  admin: { resolveSupportCase: vi.fn(), createPayoutBatch: vi.fn() },
}));
const requireRole = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());

vi.mock("@/lib/repositories", () => ({ repositories: repos, usesHttpApi: true }));
vi.mock("@/lib/session", () => ({ requireRole }));
vi.mock("next/cache", () => ({ refresh }));

const { createDishAction, submitVendorApplicationAction, updateMealDropAction } = await import("./catalog-actions");
const { createPayoutBatchAction, resolveSupportCaseAction } = await import("../admin/actions");

beforeEach(() => vi.clearAllMocks());

describe("vendor catalog server actions", () => {
  it("checks the vendor role, calls the repository and refreshes on success", async () => {
    repos.vendor.updateMealDrop.mockResolvedValue({ ok: true, data: { mealDrop: { id: "drop-1" }, refundedOrders: 2 } });
    const result = await updateMealDropAction("drop-1", { status: "cancelled" });
    expect(requireRole).toHaveBeenCalledWith("vendor");
    expect(repos.vendor.updateMealDrop).toHaveBeenCalledWith("drop-1", { status: "cancelled" });
    expect(result).toMatchObject({ ok: true, data: { refundedOrders: 2 } });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid input with field issues and never calls the API", async () => {
    const result = await createDishAction({ name: "x", priceKobo: -5 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("validation_failed");
      expect(result.issues?.some((issue) => issue.startsWith("name:"))).toBe(true);
    }
    expect(repos.vendor.createDish).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("returns API failures as-is (message, issues, code) without refreshing", async () => {
    repos.vendor.submitApplication.mockResolvedValue({
      ok: false,
      error: { code: "conflict", message: "Your application is already under review.", retryable: false, apiCode: "conflict", issues: [{ code: "unavailable", message: "x" }] },
    });
    const result = await submitVendorApplicationAction({
      kitchenName: "Egbe Soup",
      category: "Soups",
      publicArea: "Egbe",
      state: "Lagos",
      areaIds: ["area-egbe"],
      kitchenAddress: "12 Community Road",
      bankName: "Bank",
      accountNumber: "0123456789",
      accountName: "Ada Obi",
    });
    expect(requireRole).toHaveBeenCalledWith();
    expect(result).toEqual({ ok: false, message: "Your application is already under review.", issues: ["x"], code: "conflict" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refuses a 9-digit account number before calling the API", async () => {
    const result = await submitVendorApplicationAction({ accountNumber: "012345678" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toContain("accountNumber: Enter the 10-digit NUBAN account number.");
    expect(repos.vendor.submitApplication).not.toHaveBeenCalled();
  });
});

describe("admin operator server actions", () => {
  it("requires an amount only for partial refunds and an idempotency uuid", async () => {
    const bad = await resolveSupportCaseAction("case-1", { resolution: "refund_full", amountKobo: 100, note: "Refund", idempotencyKey: "not-a-uuid" });
    expect(bad.ok).toBe(false);
    expect(repos.admin.resolveSupportCase).not.toHaveBeenCalled();

    repos.admin.resolveSupportCase.mockResolvedValue({ ok: true, data: { id: "case-1", status: "resolved" } });
    const input = { resolution: "refund_partial" as const, amountKobo: 150050, note: "Leaking", idempotencyKey: "4b9b1b0e-8f0e-4d7c-9a51-0c4cf0f0a001" };
    const good = await resolveSupportCaseAction("case-1", input);
    expect(requireRole).toHaveBeenCalledWith("admin");
    expect(repos.admin.resolveSupportCase).toHaveBeenCalledWith("case-1", input);
    expect(good.ok).toBe(true);
  });

  it("passes feature_disabled through for payout batches", async () => {
    repos.admin.createPayoutBatch.mockResolvedValue({ ok: false, error: { code: "invalid", message: "Payouts are not available yet.", retryable: false, apiCode: "feature_disabled" } });
    const result = await createPayoutBatchAction({ idempotencyKey: "4b9b1b0e-8f0e-4d7c-9a51-0c4cf0f0a001" });
    expect(result).toEqual({ ok: false, message: "Payouts are not available yet.", code: "feature_disabled" });
  });
});
