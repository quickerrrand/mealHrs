import { fireEvent, render, screen } from "@testing-library/react";
import type { SupportCase } from "@mealhrs/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliveredOrder } from "@/features/orders/test-fixtures";
import { DisputeView } from "./dispute-view";
import { SupportView } from "./support-view";

const createSupportCaseAction = vi.fn();
vi.mock("./actions", () => ({ createSupportCaseAction: (...args: unknown[]) => createSupportCaseAction(...args) }));

const resolvedCase: SupportCase = {
  id: "case-1", orderId: deliveredOrder.id, orderReference: deliveredOrder.reference, category: "order_issue",
  message: "One drink was missing.", status: "resolved", resolution: "refund_partial", resolutionNote: "Refunded the drink.",
  refundId: "refund-1", createdAt: "2026-11-20T09:00:00.000Z", resolvedAt: "2026-11-20T15:00:00.000Z",
};

describe("DisputeView", () => {
  beforeEach(() => createSupportCaseAction.mockReset());

  it("validates before sending", () => {
    render(<DisputeView orders={[deliveredOrder]} />);
    fireEvent.click(screen.getByRole("button", { name: "Submit support case" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose what the issue is about.");
    expect(createSupportCaseAction).not.toHaveBeenCalled();
  });

  it("sends the linked order and confirms only after the API creates the case", async () => {
    createSupportCaseAction.mockResolvedValue({ ok: true, data: { ...resolvedCase, status: "open", resolution: null } });
    render(<DisputeView orders={[deliveredOrder]} initialOrderId={deliveredOrder.id} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "One drink was missing from the bag." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit support case" }));
    expect(await screen.findByText("Support case submitted.")).toBeInTheDocument();
    expect(createSupportCaseAction).toHaveBeenCalledWith({ category: "order_issue", message: "One drink was missing from the bag.", orderId: deliveredOrder.id });
  });

  it("ignores an order id that is not the customer's and surfaces API errors", async () => {
    createSupportCaseAction.mockResolvedValue({ ok: false, message: "Order not found." });
    render(<DisputeView orders={[deliveredOrder]} initialOrderId="someone-elses-order" />);
    fireEvent.change(screen.getByRole("combobox", { name: "What is it about?" }), { target: { value: "payment" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I was charged twice for this." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit support case" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Order not found.");
    expect(createSupportCaseAction).toHaveBeenCalledWith({ category: "payment", message: "I was charged twice for this." });
    expect(screen.queryByText("Support case submitted.")).not.toBeInTheDocument();
  });
});

describe("SupportView", () => {
  it("lists the customer's cases with their resolution", () => {
    render(<SupportView cases={[resolvedCase]} />);
    expect(screen.getByRole("list", { name: "Your support cases" })).toHaveTextContent(`Order ${deliveredOrder.reference}`);
    expect(screen.getByText(/Partial refund — Refunded the drink\./)).toBeInTheDocument();
  });

  it("asks signed-out visitors to sign in and reports a failed list", () => {
    const { unmount } = render(<SupportView cases={null} />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth?next=/support");
    unmount();
    render(<SupportView cases="error" />);
    expect(screen.getByText(/couldn.t load your support cases/)).toBeInTheDocument();
  });
});
