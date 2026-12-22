import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AdminDashboardSnapshot } from "@mealhrs/domain";
import { describe, expect, it, vi } from "vitest";
import { adminDashboard } from "@mealhrs/mocks";
import { AdminActivityProvider } from "@/lib/admin-activity-context";
import { AdminOverviewView } from "./overview/admin-overview-view";
import {
  CustomerReviewView,
  DisputesView,
  ModerationView,
  OrderReviewView,
  VendorReviewView,
} from "./operations/admin-operations";
import {
  AdminAnalyticsView,
  AdminAuditView,
  AdminDeliveryView,
  AdminFinanceView,
  AdminRolesView,
  AdminSettingsView,
} from "./governance/admin-governance";
import { AdminAccessView } from "./access/admin-access-view";

const openStatus = { checkoutFrozen: false, reason: null, updatedAt: "2026-12-22T09:00:00.000Z" };

function renderWithAdmin(ui: React.ReactElement, snapshot: AdminDashboardSnapshot = adminDashboard) {
  return render(
    <AdminActivityProvider adminName="Ada Admin" snapshot={snapshot} platformStatus={openStatus}>
      {ui}
    </AdminActivityProvider>,
  );
}

const refundOk = () =>
  vi.fn().mockResolvedValue({ ok: true, data: { id: "refund-1", status: "pending", amountKobo: 450000 } });

describe("Admin workspace", () => {
  it("Overview: greets the signed-in admin and searches the server snapshot", () => {
    renderWithAdmin(<AdminOverviewView snapshot={adminDashboard} />);
    expect(screen.getByRole("heading", { name: "Welcome, Ada" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Universal admin search"), { target: { value: "Amaka" } });
    expect(screen.getByText("Kitchen: Amaka's Kitchen")).toBeInTheDocument();
  });

  it("Access: shows the session admin, says MFA is not available, and makes no 2FA/IP/persona claims", () => {
    renderWithAdmin(<AdminAccessView />);
    expect(screen.getByText(/signed in as/i)).toHaveTextContent("Ada Admin");
    expect(screen.getByText(/Multi-factor authentication is not available yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/2FA/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/IP:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/persona/i)).not.toBeInTheDocument();
  });

  it("Vendors: approval is labelled a local preview and bank numbers are masked", () => {
    renderWithAdmin(<VendorReviewView vendors={adminDashboard.vendors} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve preview" }));
    expect(screen.getByRole("status")).toHaveTextContent(/updated locally/i);

    fireEvent.click(screen.getAllByRole("button", { name: /Inspect compliance/i })[0]!);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("•••• 6789");
    expect(dialog).not.toHaveTextContent("0123456789");
  });

  it("Customers: Customer 360 shows real addresses without invented fallbacks", () => {
    renderWithAdmin(<CustomerReviewView customers={adminDashboard.customers} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Customer 360/i })[0]!);
    expect(screen.getByText("12 Community Road, Ikotun, Lagos")).toBeInTheDocument();
  });

  it("Orders: refunds go through a confirm dialog with one idempotency key, and the manifest has no invented address", async () => {
    const onRefund = refundOk();
    const paid = { ...adminDashboard.orders[0]!, order: { ...adminDashboard.orders[0]!.order, paymentStatus: "paid" as const } };
    renderWithAdmin(<OrderReviewView orders={[paid]} onRefund={onRefund} />, { ...adminDashboard, orders: [paid] });

    fireEvent.click(screen.getByRole("button", { name: /Order manifest/i }));
    expect(screen.queryByText("Delivery Address")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Refund order/i }));

    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));
    expect(await screen.findByText(/at least 3 characters/i)).toBeInTheDocument();
    expect(onRefund).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Kitchen never prepared the order" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));
    await waitFor(() => expect(onRefund).toHaveBeenCalledTimes(1));
    const [orderId, input] = onRefund.mock.calls[0]!;
    expect(orderId).toBe(paid.order.id);
    expect(input).toMatchObject({ reason: "Kitchen never prepared the order" });
    expect(input.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(input).not.toHaveProperty("amountKobo");
    expect(await screen.findByRole("status")).toHaveTextContent(/Refund pending/);
  });

  it("Disputes: Resolve preview stays local; a failed partial refund shows the API message and keeps the key", async () => {
    const onRefund = vi.fn().mockResolvedValue({ ok: false, message: "Refund exceeds the amount paid." });
    renderWithAdmin(<DisputesView disputes={adminDashboard.disputes} onRefund={onRefund} />);

    fireEvent.click(screen.getByRole("button", { name: /Inspect claim & evidence/i }));
    fireEvent.click(screen.getByLabelText(/Partial refund/));
    fireEvent.click(screen.getByRole("button", { name: /Continue to refund/i }));
    fireEvent.change(screen.getByLabelText("Amount (₦)"), { target: { value: "2000" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Leaking soup container" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));
    await waitFor(() => expect(onRefund).toHaveBeenCalledTimes(1));
    expect(onRefund.mock.calls[0]![1]).toMatchObject({ amountKobo: 200000 });
    expect(await screen.findByRole("alert")).toHaveTextContent("Refund exceeds the amount paid.");

    fireEvent.click(screen.getByRole("button", { name: "Confirm refund" }));
    await waitFor(() => expect(onRefund).toHaveBeenCalledTimes(2));
    expect(onRefund.mock.calls[1]![1].idempotencyKey).toBe(onRefund.mock.calls[0]![1].idempotencyKey);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Resolve preview" }));
    expect(screen.getByRole("status")).toHaveTextContent(/resolved locally; no refund was issued/i);
  });

  it("Moderation: lists items", () => {
    renderWithAdmin(<ModerationView items={adminDashboard.moderation} />);
    expect(screen.getByText("Jollof Rice & Chicken")).toBeInTheDocument();
  });

  it("Coverage: auto-discovers hubs from snapshot vendors and opens the add-hub dialog", () => {
    renderWithAdmin(<AdminDeliveryView zones={adminDashboard.deliveryZones} />);
    expect(screen.getByText("Surulere")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add city \/ neighborhood hub/i }));
    expect(screen.getByRole("dialog", { name: "Add Regional Hub to Directory" })).toBeInTheDocument();
  });

  it("Finance: payouts are disabled, accounts masked, and null metrics shown as not available", () => {
    const finance = { ...adminDashboard.finance, platformRevenue: null, commissionRatePercent: undefined } as unknown as AdminDashboardSnapshot["finance"];
    renderWithAdmin(<AdminFinanceView finance={finance} />);
    expect(screen.getByText(/no settlement, refund, or payout transfer is connected/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Payout batch: not available yet/i })).toBeDisabled();
    expect(screen.getAllByText("Not available yet").length).toBeGreaterThan(0);
    expect(screen.getByText("•••• 6789")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("0123456789");
  });

  it("Analytics: shows server figures and no invented time ranges", () => {
    renderWithAdmin(<AdminAnalyticsView analytics={{ ...adminDashboard.analytics, avgPrepMinutes: undefined }} />);
    expect(screen.getByText("Average Kitchen Prep Time").closest("article")).toHaveTextContent("Not available yet");
    expect(screen.queryByRole("button", { name: "Last 30 Days" })).not.toBeInTheDocument();
  });

  it("Roles & Audit: local actions are recorded as preview entries", () => {
    renderWithAdmin(
      <>
        <AdminRolesView roles={adminDashboard.roles} />
        <AdminAuditView entries={adminDashboard.auditLog} />
      </>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /Deactivate|Activate/ })[0]!);
    expect(screen.getAllByText("Preview — not saved").length).toBeGreaterThan(0);
  });

  it("Settings: the checkout freeze calls the API action and reflects the returned status", async () => {
    const onSetFreeze = vi.fn().mockResolvedValue({
      ok: true,
      data: { checkoutFrozen: true, reason: "Payment provider outage", updatedAt: "2026-12-22T10:00:00.000Z" },
    });
    renderWithAdmin(<AdminSettingsView settings={adminDashboard.settings} onSetFreeze={onSetFreeze} />);
    expect(screen.getByLabelText("Support email")).toBeInTheDocument();
    expect(screen.getByLabelText("Customer service-fee label")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Freeze checkout/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "Payment provider outage" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Freeze checkout" }));
    await waitFor(() => expect(onSetFreeze).toHaveBeenCalledWith({ enabled: true, reason: "Payment provider outage" }));
    expect(await screen.findByText("Checkout is now paused for all customers.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Lift checkout freeze/ })).toBeInTheDocument();
  });
});
