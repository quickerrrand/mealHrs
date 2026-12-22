import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { asAreaId, asDishId, asVendorId, ngn, type WeeklyMealPlan } from "@mealhrs/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerContextProvider } from "@/lib/customer-context";
import { mockRepositories } from "@mealhrs/mocks";
import { WeeklyPlanDetail } from "./customer-weekly-plans";
import { VendorWeeklyPlans } from "./vendor-weekly-plans";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());
const plan: WeeklyMealPlan = { id: "plan-1", vendorId: asVendorId("vendor-1"), name: "Home lunch week", description: "Five fresh lunches", imageUrl: "/assets/hero-jollof.png", weeklyPrice: ngn(12000), status: "published", capacity: 20, enrollmentCutoffHours: 48, fulfillmentModes: ["delivery", "pickup"], days: [{ dayOfWeek: 1, items: [{ dishId: asDishId("dish-1"), portions: 2 }], fulfillmentStart: "12:00", fulfillmentEnd: "14:00" }] };

describe("weekly meal plan request", () => {
  it("shows exact meals and saves only a pending request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ item: { id: "request-1", status: "pending_payment" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<CustomerContextProvider initialSessionUser={{ id: "customer-1", name: "Teni", email: "teni@example.com", role: "customer", status: "active" }} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><WeeklyPlanDetail plan={plan} dishes={{ "dish-1": "Jollof Rice" }} liveApi/></CustomerContextProvider>);
    expect(screen.getByText(/2× Jollof Rice/)).toBeInTheDocument();
    expect(screen.getByText(/does not reserve a place/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Starting Monday"), { target: { value: "2030-01-07" } });
    fireEvent.change(screen.getByLabelText("Delivery address"), { target: { value: "12 Community Road, Ikotun" } });
    fireEvent.click(screen.getByRole("button", { name: "Request weekly plan" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/weekly-plans/plan-1/requests", expect.objectContaining({ method: "POST" })));
    expect(await screen.findByText(/Request saved as pending payment/)).toBeInTheDocument();
  });
  it("keeps preview requests off the API", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    render(<CustomerContextProvider initialSessionUser={{ id: "customer-1", name: "Teni", email: "teni@example.com", role: "customer", status: "active" }} initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}><WeeklyPlanDetail plan={plan} dishes={{ "dish-1": "Jollof Rice" }} liveApi={false}/></CustomerContextProvider>);
    fireEvent.change(screen.getByLabelText("Starting Monday"), { target: { value: "2030-01-07" } });
    fireEvent.change(screen.getByLabelText("Delivery address"), { target: { value: "12 Community Road, Ikotun" } });
    fireEvent.click(screen.getByRole("button", { name: "Request weekly plan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("plan preview");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("vendor weekly plan editing", () => {
  it("preserves paused status, price and multiple dishes on the same day", async () => {
    const dashboard = await mockRepositories.vendor.getDashboard();
    if (!dashboard.ok || dashboard.data.menu.length < 2) throw new Error("Expected menu fixtures");
    const menu = dashboard.data.menu;
    const existing: WeeklyMealPlan = { ...plan, vendorId: dashboard.data.vendor.id, status: "paused", days: [{ ...plan.days[0]!, items: [{ dishId: menu[0]!.dish.id, portions: 2 }, { dishId: menu[1]!.dish.id, portions: 1 }] }] };
    render(<VendorWeeklyPlans initialPlans={[existing]} menu={menu} liveApi={false}/>);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Weekly price (₦)")).toHaveValue(12000);
    expect(screen.getByLabelText("Visibility")).toHaveValue("paused");
    fireEvent.click(screen.getByRole("button", { name: "Save weekly plan" }));
    expect(await screen.findByRole("status")).toHaveTextContent("frontend preview only");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
