import { previewCatalog } from "@mealhrs/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpRepositories } from "@/lib/http-repositories";

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return { repos: createHttpRepositories("http://api.test", async () => "token-1"), fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe("operator HTTP adapter methods", () => {
  it("vendor.getCatalog validates the response and sends the session token", async () => {
    const { repos, fetchMock } = setup(json(200, previewCatalog), json(200, { ...previewCatalog, dishes: "nope" }));
    expect(await repos.vendor.getCatalog()).toEqual({ ok: true, data: previewCatalog });
    expect(fetchMock.mock.calls[0]![0]).toBe("http://api.test/v1/vendor/catalog");
    expect(fetchMock.mock.calls[0]![1].headers).toMatchObject({ Authorization: "Bearer token-1" });
    expect((await repos.vendor.getCatalog()).ok).toBe(false);
  });

  it("vendor.updateMealDrop PATCHes and unwraps refundedOrders", async () => {
    const mealDrop = previewCatalog.mealDrops[0]!;
    const { repos, fetchMock } = setup(json(200, { mealDrop: { ...mealDrop, status: "cancelled" }, refundedOrders: 4 }));
    const result = await repos.vendor.updateMealDrop(mealDrop.id, { status: "cancelled" });
    expect(fetchMock).toHaveBeenCalledWith(`http://api.test/v1/vendor/meal-drops/${mealDrop.id}`, expect.objectContaining({ method: "PATCH", body: '{"status":"cancelled"}' }));
    expect(result).toMatchObject({ ok: true, data: { refundedOrders: 4, mealDrop: { status: "cancelled" } } });
  });

  it("vendor.getBalance surfaces 403 feature_disabled as apiCode", async () => {
    const { repos } = setup(json(403, { error: { code: "feature_disabled", message: "Payouts are not available yet." } }));
    expect(await repos.vendor.getBalance()).toMatchObject({ ok: false, error: { apiCode: "feature_disabled", message: "Payouts are not available yet." } });
  });

  it("vendor.archiveDish and notifications read accept 204", async () => {
    const { repos, fetchMock } = setup(json(204, null), json(204, null));
    expect(await repos.vendor.archiveDish("dish-1")).toEqual({ ok: true, data: null });
    expect(fetchMock.mock.calls[0]![1].method).toBe("DELETE");
    expect(await repos.vendor.markNotificationRead("n-1")).toEqual({ ok: true, data: null });
    expect(fetchMock.mock.calls[1]![0]).toBe("http://api.test/v1/notifications/n-1/read");
  });

  it("admin.resolveSupportCase and setUserStatus post to their endpoints", async () => {
    const supportCase = { id: "case-1", orderId: "o-1", orderReference: "MH-1", category: "payment", message: "Charged twice for one order", status: "resolved", resolution: "refund_full", resolutionNote: "ok", refundId: "r-1", createdAt: "2026-12-20T10:00:00.000Z", resolvedAt: "2026-12-21T10:00:00.000Z" };
    const { repos, fetchMock } = setup(json(200, { case: supportCase }), json(200, { id: "user-1", status: "restricted" }));
    const resolved = await repos.admin.resolveSupportCase("case-1", { resolution: "refund_full", note: "ok", idempotencyKey: "4b9b1b0e-8f0e-4d7c-9a51-0c4cf0f0a001" });
    expect(fetchMock.mock.calls[0]![0]).toBe("http://api.test/v1/admin/support/cases/case-1/resolve");
    expect(resolved).toMatchObject({ ok: true, data: { refundId: "r-1" } });
    const status = await repos.admin.setUserStatus("user-1", { status: "restricted", reason: "Chargeback fraud" });
    expect(fetchMock.mock.calls[1]![0]).toBe("http://api.test/v1/admin/users/user-1/status");
    expect(status).toEqual({ ok: true, data: { id: "user-1", status: "restricted" } });
  });
});
