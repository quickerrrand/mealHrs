import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewView } from "./review-view";
import { deliveredOrder } from "@/features/orders/test-fixtures";

describe("ReviewView", () => {
  it("never publishes while the review API is unavailable, even with a complete form", () => {
    render(<ReviewView order={deliveredOrder} />);
    const submit = screen.getByRole("button", { name: "Publish review" });
    for (const dimension of ["food quality", "portion and value", "fulfillment reliability"]) {
      fireEvent.click(screen.getByRole("button", { name: `5 stars for ${dimension}` }));
    }
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Excellent food and reliable delivery." } });
    expect(submit).toBeDisabled();
    expect(screen.getAllByText(/Not available yet/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Verified customer/)).not.toBeInTheDocument();
  });
});
