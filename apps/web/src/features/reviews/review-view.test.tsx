import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deliveredOrder } from "@/features/orders/test-fixtures";
import { ReviewView } from "./review-view";

const submitReviewAction = vi.fn();
vi.mock("./actions", () => ({ submitReviewAction: (...args: unknown[]) => submitReviewAction(...args) }));

describe("ReviewView", () => {
  beforeEach(() => submitReviewAction.mockReset());

  it("requires a rating before sending anything", () => {
    render(<ReviewView order={deliveredOrder} />);
    fireEvent.click(screen.getByRole("button", { name: "Publish review" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a rating");
    expect(submitReviewAction).not.toHaveBeenCalled();
  });

  it("publishes the rating and trimmed comment, and confirms only after the API accepts", async () => {
    submitReviewAction.mockResolvedValue({ ok: true, data: { id: "r1", authorName: "Ada O.", rating: 4, comment: "Great", createdAt: "2026-12-01T10:00:00.000Z" } });
    render(<ReviewView order={deliveredOrder} />);
    fireEvent.click(screen.getByRole("button", { name: "4 stars" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Great  " } });
    fireEvent.click(screen.getByRole("button", { name: "Publish review" }));
    expect(await screen.findByText("Review published.")).toBeInTheDocument();
    expect(submitReviewAction).toHaveBeenCalledWith(deliveredOrder.id, { rating: 4, comment: "Great" });
  });

  it("shows the API refusal and keeps the form", async () => {
    submitReviewAction.mockResolvedValue({ ok: false, message: "You have already reviewed this order." });
    render(<ReviewView order={deliveredOrder} previewMode />);
    expect(screen.getByText(/Frontend preview/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "5 stars" }));
    fireEvent.click(screen.getByRole("button", { name: "Publish review" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You have already reviewed this order.");
    expect(screen.queryByText("Review published.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish review" })).toBeEnabled();
  });
});
