import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { asAreaId, asDishId, asVendorId, ngn, type WeeklyMealPlan, type WeeklyPlanRequest } from "@mealhrs/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerContextProvider } from "@/lib/customer-context";

const actions = vi.hoisted(() => ({
  requestWeeklyPlanAction: vi.fn(),
  cancelWeeklyPlanRequestAction: vi.fn(),
  saveWeeklyPlanAction: vi.fn(),
  decideWeeklyPlanRequestAction: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { MyWeeklyPlanRequests, WeeklyPlanDetail } from "./customer-weekly-plans";
import { groupDays, VendorWeeklyPlans } from "./vendor-weekly-plans";

const plan: WeeklyMealPlan = {
  id: "plan-1",
  vendorId: asVendorId("vendor-1"),
  name: "Home lunch week",
  description: "Five fresh lunches",
  imageUrl: "/assets/hero-jollof.png",
  weeklyPrice: ngn(12000),
  status: "published",
  capacity: 20,
  enrollmentCutoffHours: 48,
  fulfillmentModes: ["delivery", "pickup"],
  days: [{ dayOfWeek: 1, items: [{ dishId: asDishId("dish-1"), portions: 2 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }],
};
const request: WeeklyPlanRequest = {
  id: "wreq-1",
  planId: plan.id,
  vendorId: plan.vendorId,
  customerId: "customer-1",
  customerName: "Teni A.",
  startWeek: "2030-01-07",
  status: "requested",
  fulfillmentMode: "pickup",
  weeklyPrice: plan.weeklyPrice,
  createdAt: "2029-12-30T10:00:00.000Z",
  planSnapshot: plan,
};
const areas = [{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }];
const renderDetail = (viewer: "signed_out" | "customer" | "other") =>
  render(
    <CustomerContextProvider initialAreas={areas}>
      <WeeklyPlanDetail plan={plan} dishes={{ "dish-1": "Jollof Rice" }} viewer={viewer} />
    </CustomerContextProvider>,
  );

beforeEach(() => Object.values(actions).forEach((fn) => fn.mockReset()));

describe("customer weekly plan request", () => {
  it("shows the exact meals, labels payment as not available, and sends only a request", async () => {
    actions.requestWeeklyPlanAction.mockResolvedValue({ ok: true, data: request });
    renderDetail("customer");
    expect(screen.getByText(/2× Jollof Rice/)).toBeInTheDocument();
    expect(screen.getByText(/Payment: Not available yet/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Starting Monday"), { target: { value: "2030-01-07" } });
    fireEvent.change(screen.getByLabelText("Delivery address"), { target: { value: "12 Community Road, Ikotun" } });
    fireEvent.click(screen.getByRole("button", { name: "Request weekly plan" }));
    await waitFor(() =>
      expect(actions.requestWeeklyPlanAction).toHaveBeenCalledWith("plan-1", { startWeek: "2030-01-07", fulfillmentMode: "delivery", areaId: "area-ikotun", deliveryAddress: "12 Community Road, Ikotun" }),
    );
    expect(await screen.findByText(/The kitchen will accept or decline it/)).toBeInTheDocument();
  });

  it("keeps the form and shows the server message on failure", async () => {
    actions.requestWeeklyPlanAction.mockResolvedValue({ ok: false, message: "This kitchen does not deliver weekly plans to that area." });
    renderDetail("customer");
    fireEvent.change(screen.getByLabelText("Fulfilment"), { target: { value: "pickup" } });
    fireEvent.change(screen.getByLabelText("Starting Monday"), { target: { value: "2030-01-07" } });
    fireEvent.click(screen.getByRole("button", { name: "Request weekly plan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("does not deliver");
    expect(actions.requestWeeklyPlanAction).toHaveBeenCalledWith("plan-1", { startWeek: "2030-01-07", fulfillmentMode: "pickup" });
    expect(screen.getByLabelText("Starting Monday")).toHaveValue("2030-01-07");
  });

  it("asks signed-out visitors to sign in and other roles cannot request", () => {
    const { unmount } = renderDetail("signed_out");
    expect(screen.getByRole("link", { name: "Sign in to request" })).toHaveAttribute("href", "/auth?next=%2Fweekly-plans%2Fplan-1");
    unmount();
    renderDetail("other");
    expect(screen.getByText(/Only customer accounts/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request weekly plan" })).not.toBeInTheDocument();
  });

  it("cancels a request only after the server confirms", async () => {
    actions.cancelWeeklyPlanRequestAction.mockResolvedValueOnce({ ok: false, message: "Try again." }).mockResolvedValueOnce({ ok: true, data: { ...request, status: "cancelled" } });
    render(<MyWeeklyPlanRequests initialRequests={[request]} />);
    expect(screen.getByText("Waiting for the kitchen")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
    expect(screen.getByText("Waiting for the kitchen")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(await screen.findByText("Cancelled")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel request" })).not.toBeInTheDocument();
  });
});

describe("vendor weekly plans", () => {
  const dishes = [{ id: "dish-1", name: "Jollof Rice" }, { id: "dish-2", name: "Egusi" }];

  it("groups rows per weekday and rejects mismatched windows", () => {
    const row = { dayOfWeek: 1, dishId: "dish-1", portions: 2, fulfillmentStart: "12:00", fulfillmentEnd: "14:00" };
    expect(groupDays([row, { ...row, dishId: "dish-2", portions: 1 }])).toEqual([
      { dayOfWeek: 1, fulfillmentStart: "12:00", fulfillmentEnd: "14:00", items: [{ dishId: "dish-1", portions: 2 }, { dishId: "dish-2", portions: 1 }] },
    ]);
    expect(groupDays([row, { ...row, dishId: "dish-2", fulfillmentEnd: "15:00" }])).toMatch(/same fulfilment window/);
  });

  it("edits a plan, sending kobo and keeping status and both dishes", async () => {
    const existing: WeeklyMealPlan = { ...plan, status: "paused", days: [{ ...plan.days[0]!, items: [{ dishId: asDishId("dish-1"), portions: 2 }, { dishId: asDishId("dish-2"), portions: 1 }] }] };
    actions.saveWeeklyPlanAction.mockResolvedValue({ ok: true, data: existing });
    render(<VendorWeeklyPlans initialPlans={[existing]} initialRequests={[]} dishes={dishes} />);
    fireEvent.click(screen.getByRole("button", { name: `Edit ${plan.name}` }));
    expect(screen.getByLabelText("Weekly price (₦)")).toHaveValue(12000);
    expect(screen.getByLabelText("Visibility")).toHaveValue("paused");
    fireEvent.click(screen.getByRole("button", { name: "Save weekly plan" }));
    await waitFor(() => expect(actions.saveWeeklyPlanAction).toHaveBeenCalled());
    const [planId, body] = actions.saveWeeklyPlanAction.mock.calls[0] as [string, Record<string, unknown>];
    expect(planId).toBe("plan-1");
    expect(body).toMatchObject({ weeklyPriceKobo: 1_200_000, status: "paused", days: [{ items: [{ dishId: "dish-1" }, { dishId: "dish-2" }] }] });
    expect(body).not.toHaveProperty("weeklyPriceNaira");
    expect(await screen.findByText("Weekly plan saved.")).toBeInTheDocument();
  });

  it("shows the API refusal instead of a saved state (mock mode never fakes success)", async () => {
    actions.saveWeeklyPlanAction.mockResolvedValue({ ok: false, message: "Saving a weekly plan: not available in this frontend preview (no API connected). Nothing was saved." });
    render(<VendorWeeklyPlans initialPlans={[]} initialRequests={[]} dishes={dishes} />);
    fireEvent.change(screen.getByLabelText("Plan name"), { target: { value: "Lunch week" } });
    fireEvent.change(screen.getByLabelText("Weekly price (₦)"), { target: { value: "9000" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Lunches" } });
    fireEvent.click(screen.getByRole("button", { name: "Save weekly plan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was saved");
    expect(screen.getByText("No weekly plans yet.")).toBeInTheDocument();
  });

  it("accepts a request and labels payment as not available", async () => {
    actions.decideWeeklyPlanRequestAction.mockResolvedValue({ ok: true, data: { ...request, status: "accepted" } });
    render(<VendorWeeklyPlans initialPlans={[plan]} initialRequests={[request]} dishes={dishes} />);
    expect(screen.getByText(/Payment: Not available yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(actions.decideWeeklyPlanRequestAction).toHaveBeenCalledWith("wreq-1", "accept"));
    expect(await screen.findByText("Accepted by the kitchen")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
  });
});
