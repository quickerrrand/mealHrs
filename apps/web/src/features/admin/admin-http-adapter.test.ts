import { asOrderId } from "@mealhrs/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpRepositories } from "@/lib/http-repositories";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return { repos: createHttpRepositories("http://api.test", async () => "token-1"), fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe("vendor/admin HTTP adapter methods", () => {
  it("vendor.transitionOrder posts the event and surfaces the API's 409 message", async () => {
    const { repos, fetchMock } = setup(json(409, { error: { code: "conflict", message: "Only paid orders can be accepted." } }));
    const result = await repos.vendor.transitionOrder(asOrderId("order-1"), { event: "accept" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://api.test/v1/vendor/orders/order-1/transition",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ event: "accept" }) }),
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict", message: "Only paid orders can be accepted." } });
  });

  it("admin.refundOrder posts to the refund endpoint and validates the response", async () => {
    const input = { reason: "Order never arrived", idempotencyKey: "4b9b1b0e-8f0e-4d7c-9a51-0c4cf0f0a001" };
    const { repos, fetchMock } = setup(json(202, { refund: { id: "rf-1", status: "pending", amountKobo: 450000 } }));
    const result = await repos.admin.refundOrder(asOrderId("order-9"), input);
    expect(fetchMock.mock.calls[0]![0]).toBe("http://api.test/v1/admin/orders/order-9/refund");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual(input);
    expect(fetchMock.mock.calls[0]![1].headers).toMatchObject({ Authorization: "Bearer token-1" });
    expect(result).toEqual({ ok: true, data: { refund: { id: "rf-1", status: "pending", amountKobo: 450000 } } });
  });

  it("admin.setKillswitch rejects a malformed platform status", async () => {
    const { repos } = setup(json(200, { checkoutFrozen: "yes" }));
    const result = await repos.admin.setKillswitch({ enabled: true, reason: "Provider outage" });
    expect(result.ok).toBe(false);
  });
});
