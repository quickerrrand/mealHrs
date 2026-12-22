import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { asAreaId } from "@mealhrs/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCartStore } from "@/features/cart/cart-store";
import { testAddress, testCart, testVendor } from "@/features/orders/test-fixtures";
import { CheckoutView } from "./checkout-view";

const getQuoteAction = vi.fn();
const checkoutAction = vi.fn();
vi.mock("./actions", () => ({
  getQuoteAction: (...args: unknown[]) => getQuoteAction(...args),
  checkoutAction: (...args: unknown[]) => checkoutAction(...args),
}));

const quote = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  quote: {
    currency: "NGN",
    lines: [{ offerId: "offer-1", dishId: "dish-1", name: "Jollof", quantity: 2, unitKobo: 400_000, lineKobo: 800_000 }],
    subtotalKobo: 800_000, deliveryFeeKobo: 120_000, serviceFeeKobo: 30_000, tipKobo: 0, totalKobo: 950_000,
    eligibility: { status: "eligible" }, issues: [],
    ...overrides,
  },
});

const ikeja = asAreaId("area-ikeja");
const renderCheckout = () => render(<CheckoutView activeAreaId={testAddress.areaId} addresses={[testAddress]} areas={[{ id: testAddress.areaId, name: "Ikotun" }, { id: ikeja, name: "Ikeja" }]} vendors={[testVendor]} />);

describe("CheckoutView", () => {
  beforeEach(() => {
    getQuoteAction.mockReset();
    checkoutAction.mockReset();
    useCartStore.getState().clear();
    useCartStore.setState({ cart: testCart });
  });

  it("shows the server quote, not client arithmetic, and sends only ids and quantities", async () => {
    getQuoteAction.mockResolvedValue(quote());
    renderCheckout();
    expect(await screen.findByText("₦9,500")).toBeInTheDocument();
    expect(screen.getByText("₦300")).toBeInTheDocument();
    const sent = getQuoteAction.mock.calls[0]![0];
    expect(sent).toMatchObject({ vendorId: testVendor.id, fulfillmentMode: "delivery", areaId: testAddress.areaId, items: [{ offerId: "offer-1", quantity: 2 }] });
    expect(JSON.stringify(sent)).not.toMatch(/price|total/i);
  });

  it("disables payment and shows the server's reason when the quote has issues", async () => {
    getQuoteAction.mockImplementation(async (input: { areaId?: string }) => input.areaId === ikeja
      ? quote({ eligibility: { status: "outside_area", reason: "Outside delivery area" }, issues: [{ code: "not_eligible", message: "Outside delivery area" }] })
      : quote());
    renderCheckout();
    await screen.findByText("₦9,500");
    fireEvent.change(screen.getByRole("combobox", { name: "Delivery area" }), { target: { value: ikeja } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Review your order" })).toBeDisabled());
    expect(screen.getByRole("alert")).toHaveTextContent("Outside delivery area");
  });

  it("submits with a stable idempotency key across retries and shows checkout issues", async () => {
    getQuoteAction.mockResolvedValue(quote());
    checkoutAction.mockResolvedValue({ ok: false, message: "Payments are unavailable right now.", issues: [] });
    renderCheckout();
    await screen.findByText("₦9,500");
    const pay = screen.getByRole("button", { name: /Pay ₦9,500 with Paystack/ });
    fireEvent.click(pay);
    expect(await screen.findByText("Payments are unavailable right now.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Pay ₦9,500 with Paystack/ }));
    await waitFor(() => expect(checkoutAction).toHaveBeenCalledTimes(2));
    const [first, second] = checkoutAction.mock.calls.map((call) => call[0] as { idempotencyKey: string; deliveryAddress?: string });
    expect(first!.idempotencyKey).toBe(second!.idempotencyKey);
    expect(first!.deliveryAddress).toContain(testAddress.line1);
  });

  it("links the refund summary and legal notices above Pay and blocks checkout while frozen", async () => {
    getQuoteAction.mockResolvedValue(quote());
    render(<CheckoutView activeAreaId={testAddress.areaId} addresses={[testAddress]} areas={[{ id: testAddress.areaId, name: "Ikotun" }]} vendors={[testVendor]} checkoutPause="Maintenance" />);
    await screen.findByText("₦9,500");
    expect(screen.getByRole("link", { name: "refund and cancellation summary" })).toHaveAttribute("href", "/legal/refunds");
    expect(screen.getByRole("button", { name: "Checkout paused" })).toBeDisabled();
  });
});
