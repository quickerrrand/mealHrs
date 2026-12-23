import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PayoutBatch } from "@mealhrs/contracts";
import { adminDashboard, previewApplications, previewReviews, previewSupportCases } from "@mealhrs/mocks";
import { describe, expect, it, vi } from "vitest";
import { AdminActivityProvider } from "@/lib/admin-activity-context";
import { CustomerReviewView } from "../operations/admin-operations";
import { EXECUTE_DISABLED_REASON, PayoutBatchesSection } from "./payout-batches";
import { ReviewModerationSection } from "./review-moderation";
import { SupportCasesView } from "./support-cases-view";
import { VendorApplicationsView } from "./vendor-applications-view";

const openStatus = { checkoutFrozen: false, reason: null, updatedAt: "2026-12-22T09:00:00.000Z" };

describe("Admin vendor applications", () => {
  it("shows bank last4 only and saves a decision with note and hygiene verification", async () => {
    const onReview = vi.fn().mockResolvedValue({ ok: true, data: { ...previewApplications[0]!, status: "approved" } });
    render(<VendorApplicationsView applications={previewApplications} onReview={onReview} />);
    expect(document.body).toHaveTextContent("•••• 4321");
    expect(screen.getAllByRole("button", { name: /^Review / })).toHaveLength(1); // only submitted applications

    fireEvent.click(screen.getByRole("button", { name: "Review Egbe Soup Corner" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save decision" }));
    expect(await within(dialog).findByText(/note of at least 3 characters/)).toBeInTheDocument();
    expect(onReview).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByLabelText(/Hygiene certificate verified/));
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Kitchen visit passed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save decision" }));
    await waitFor(() =>
      expect(onReview).toHaveBeenCalledWith("vendor-preview-egbe", { decision: "approve", note: "Kitchen visit passed", hygieneCertVerified: true }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Egbe Soup Corner: approved.");
  });

  it("surfaces the API error and its issues without claiming success", async () => {
    const onReview = vi.fn().mockResolvedValue({ ok: false, message: "Only submitted applications can be reviewed.", issues: ["note: too short"] });
    render(<VendorApplicationsView applications={previewApplications} onReview={onReview} />);
    fireEvent.click(screen.getByRole("button", { name: "Review Egbe Soup Corner" }));
    fireEvent.click(screen.getByLabelText("Reject application"));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Duplicate kitchen" } });
    fireEvent.click(screen.getByRole("button", { name: "Save decision" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Only submitted applications can be reviewed.");
    expect(alert).toHaveTextContent("note: too short");
    expect(onReview.mock.calls[0]![1]).toMatchObject({ decision: "reject" });
  });
});

describe("Admin support cases", () => {
  it("converts a partial naira refund to kobo and keeps one idempotency key per dialog open", async () => {
    const onResolve = vi.fn().mockResolvedValue({ ok: false, message: "Refund exceeds the amount paid." });
    render(<SupportCasesView cases={previewSupportCases} onResolve={onResolve} />);
    fireEvent.click(screen.getByRole("button", { name: "Resolve case from Teni Adebayo" }));
    fireEvent.click(screen.getByLabelText("Partial refund"));
    fireEvent.change(screen.getByLabelText("Refund amount (₦)"), { target: { value: "1500.50" } });
    fireEvent.change(screen.getByLabelText("Resolution note"), { target: { value: "Leaking container" } });
    fireEvent.click(screen.getByRole("button", { name: "Resolve and refund" }));
    await waitFor(() => expect(onResolve).toHaveBeenCalledTimes(1));
    const [caseId, input] = onResolve.mock.calls[0]!;
    expect(caseId).toBe("case-preview-1");
    expect(input).toMatchObject({ resolution: "refund_partial", amountKobo: 150050, note: "Leaking container" });
    expect(input.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole("alert")).toHaveTextContent("Refund exceeds the amount paid.");

    fireEvent.click(screen.getByRole("button", { name: "Resolve and refund" }));
    await waitFor(() => expect(onResolve).toHaveBeenCalledTimes(2));
    expect(onResolve.mock.calls[1]![1].idempotencyKey).toBe(input.idempotencyKey);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Resolve case from Teni Adebayo" }));
    fireEvent.change(screen.getByLabelText("Resolution note"), { target: { value: "Full refund agreed" } });
    fireEvent.click(screen.getByRole("button", { name: "Resolve and refund" }));
    await waitFor(() => expect(onResolve).toHaveBeenCalledTimes(3));
    expect(onResolve.mock.calls[2]![1]).not.toHaveProperty("amountKobo");
    expect(onResolve.mock.calls[2]![1].idempotencyKey).not.toBe(input.idempotencyKey);
  });

  it("reports a saved resolution only after the API confirms it", async () => {
    const onResolve = vi.fn().mockResolvedValue({ ok: true, data: { ...previewSupportCases[0]!, status: "resolved", refundId: "refund-1" } });
    render(<SupportCasesView cases={previewSupportCases} onResolve={onResolve} />);
    fireEvent.click(screen.getByRole("button", { name: "Resolve case from Teni Adebayo" }));
    fireEvent.change(screen.getByLabelText("Resolution note"), { target: { value: "Refunded in full" } });
    fireEvent.click(screen.getByRole("button", { name: "Resolve and refund" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/refund was sent for processing/);
  });
});

describe("Admin review moderation", () => {
  it("hides a review with a reason", async () => {
    const onHide = vi.fn().mockResolvedValue({ ok: true, data: null });
    render(
      <ReviewModerationSection
        vendors={[{ id: "vendor-amaka", name: "Amaka's Kitchen" }]}
        selectedVendorId="vendor-amaka"
        reviews={{ items: [...previewReviews], average: 3.5, count: 2 }}
        onHide={onHide}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide review by Kunle O." }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Abusive language" } });
    fireEvent.click(screen.getByRole("button", { name: "Hide review" }));
    await waitFor(() => expect(onHide).toHaveBeenCalledWith("review-preview-2", { reason: "Abusive language" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Review by Kunle O. is hidden from customers.");
    expect(screen.queryByRole("button", { name: "Hide review by Kunle O." })).not.toBeInTheDocument();
  });
});

describe("Admin customer restrict", () => {
  it("calls the API and only mirrors the status after it succeeds", async () => {
    const onSetStatus = vi.fn().mockResolvedValueOnce({ ok: false, message: "Admin accounts cannot be restricted here." }).mockResolvedValueOnce({ ok: true, data: { id: "x", status: "restricted" } });
    render(
      <AdminActivityProvider adminName="Ada Admin" snapshot={adminDashboard} platformStatus={openStatus}>
        <CustomerReviewView customers={adminDashboard.customers} onSetStatus={onSetStatus} />
      </AdminActivityProvider>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /Restrict account/ })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Restrict and sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin accounts cannot be restricted here.");
    fireEvent.click(screen.getByRole("button", { name: "Restrict and sign out" }));
    await waitFor(() => expect(onSetStatus).toHaveBeenCalledTimes(2));
    expect(onSetStatus.mock.calls[1]![1]).toMatchObject({ status: "restricted" });
    expect(await screen.findByText(/signed out everywhere/)).toBeInTheDocument();
  });
});

describe("Admin payout batches", () => {
  const batch: PayoutBatch = { id: "batch-1", status: "draft", totalKobo: 1_250_000, currency: "NGN", createdAt: "2026-12-20T10:00:00.000Z", lines: [] };

  it("is not available while payouts are switched off", () => {
    render(<PayoutBatchesSection batches={null} onCreate={vi.fn()} />);
    expect(screen.getByRole("button", { name: /not available yet/ })).toBeDisabled();
    expect(screen.getByText(/Not available yet/)).toBeInTheDocument();
  });

  it("creates drafts with a reused key on retry and keeps execution disabled", async () => {
    const onCreate = vi.fn().mockResolvedValueOnce({ ok: false, message: "Network error contacting API" }).mockResolvedValueOnce({ ok: true, data: batch });
    render(<PayoutBatchesSection batches={[batch]} onCreate={onCreate} />);
    const execute = screen.getByRole("button", { name: "Execute payout" });
    expect(execute).toBeDisabled();
    expect(execute).toHaveAttribute("title", EXECUTE_DISABLED_REASON);
    fireEvent.click(screen.getByRole("button", { name: "Create draft batch" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Network error contacting API");
    fireEvent.click(screen.getByRole("button", { name: "Create draft batch" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    expect(onCreate.mock.calls[1]![0].idempotencyKey).toBe(onCreate.mock.calls[0]![0].idempotencyKey);
    expect(await screen.findByText(/No money was moved/)).toBeInTheDocument();
  });
});
