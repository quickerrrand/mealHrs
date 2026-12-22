import { vendorDashboard } from "@mealhrs/mocks";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VendorOrdersView } from "./vendor-orders-view";

const firstOrder = vendorDashboard.immediateOrders[0]!;

function renderOrders(onTransition?: Parameters<typeof VendorOrdersView>[0]["onTransition"]) {
  return render(
    <VendorOrdersView
      immediateOrders={vendorDashboard.immediateOrders}
      mealDropOrders={vendorDashboard.mealDropOrders}
      onTransition={onTransition}
    />,
  );
}

const firstRow = () => screen.getAllByRole("article").find((row) => row.textContent?.includes(firstOrder.reference))!;

describe("VendorOrdersView transitions", () => {
  it("mock mode advances locally and says it is a preview", async () => {
    renderOrders();
    fireEvent.click(within(firstRow()).getAllByRole("button")[0]!);
    expect(await screen.findByText(/in this frontend preview only/i)).toBeInTheDocument();
  });

  it("live mode shows the API's 409 message and leaves the order unchanged", async () => {
    const onTransition = vi.fn().mockResolvedValue({ ok: false, message: "Only paid orders can be accepted." });
    renderOrders(onTransition);
    const button = within(firstRow()).getAllByRole("button")[0]!;
    const label = button.textContent;
    fireEvent.click(button);
    await waitFor(() => expect(onTransition).toHaveBeenCalledWith(firstOrder.id, expect.any(String)));
    expect(await screen.findByText(new RegExp(`${firstOrder.reference}: Only paid orders can be accepted.`))).toBeInTheDocument();
    expect(within(firstRow()).getAllByRole("button")[0]).toHaveTextContent(label ?? "");
  });

  it("live mode applies the next stage only after the API accepts it", async () => {
    const onTransition = vi.fn().mockResolvedValue({ ok: true });
    renderOrders(onTransition);
    fireEvent.click(within(firstRow()).getAllByRole("button")[0]!);
    expect(await screen.findByText(new RegExp(`${firstOrder.reference} is now`))).toBeInTheDocument();
  });
});
