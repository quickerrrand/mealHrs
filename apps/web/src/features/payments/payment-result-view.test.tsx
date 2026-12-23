import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaymentResultView } from "./payment-result-view";

const getPaymentStatusAction = vi.fn();
const completeSimulatedPaymentAction = vi.fn();
vi.mock("@/features/checkout/actions", () => ({
  getPaymentStatusAction: (...args: unknown[]) => getPaymentStatusAction(...args),
  completeSimulatedPaymentAction: (...args: unknown[]) => completeSimulatedPaymentAction(...args),
}));

const status = (paymentStatus: string) => ({ ok: true, status: { reference: "MH-1", orderId: "order-1", paymentStatus, orderStatus: "pending_vendor" } });

describe("PaymentResultView", () => {
  beforeEach(() => { getPaymentStatusAction.mockReset(); completeSimulatedPaymentAction.mockReset(); });

  it("shows paid only when the server says paid", async () => {
    getPaymentStatusAction.mockResolvedValue(status("paid"));
    render(<PaymentResultView reference="MH-1" />);
    expect(await screen.findByRole("heading", { name: "Payment confirmed" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View order confirmation" })).toHaveAttribute("href", "/orders/confirmation/order-1");
  });

  it("reports a failed payment honestly", async () => {
    getPaymentStatusAction.mockResolvedValue(status("failed"));
    render(<PaymentResultView reference="MH-1" />);
    expect(await screen.findByRole("heading", { name: "Payment was not completed" })).toBeInTheDocument();
  });

  it("never claims 'no charge' when the status cannot be read", async () => {
    getPaymentStatusAction.mockResolvedValue({ ok: false, notFound: false });
    render(<PaymentResultView reference="MH-1" />);
    expect(await screen.findByText("We couldn't confirm your payment yet. Don't pay again — check your order status.")).toBeInTheDocument();
    expect(screen.queryByText(/No charge was made/i)).not.toBeInTheDocument();
  });

  it("treats an unknown reference as not found, never as success", async () => {
    getPaymentStatusAction.mockResolvedValue({ ok: false, notFound: true });
    render(<PaymentResultView reference="nope" />);
    expect(await screen.findByRole("heading", { name: "We couldn't find this payment" })).toBeInTheDocument();
  });

  it("offers labelled simulator buttons only when enabled, and they go through the server", async () => {
    getPaymentStatusAction.mockResolvedValueOnce(status("pending")).mockResolvedValue(status("paid"));
    completeSimulatedPaymentAction.mockResolvedValue(true);
    const { unmount } = render(<PaymentResultView reference="MH-1" simulatorControls />);
    fireEvent.click(await screen.findByRole("button", { name: "Simulate successful payment" }));
    await waitFor(() => expect(completeSimulatedPaymentAction).toHaveBeenCalledWith("MH-1", "success"));
    expect(await screen.findByRole("heading", { name: "Payment confirmed" })).toBeInTheDocument();
    unmount();

    getPaymentStatusAction.mockResolvedValue(status("pending"));
    render(<PaymentResultView reference="MH-1" />);
    expect(await screen.findByRole("heading", { name: "Confirming your payment" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Simulate/ })).not.toBeInTheDocument();
  });
});
