import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { VendorApplication } from "@mealhrs/contracts";
import { previewApplications, previewCatalog, previewNotifications } from "@mealhrs/mocks";
import { describe, expect, it, vi } from "vitest";
import { NotificationList } from "@/components/notifications";
import { VendorApplicationForm, VendorApplicationStatus } from "../onboarding/application-views";
import { VendorPayoutsView } from "../payouts/vendor-payouts-view";
import { toEditorGroups, toInputGroups } from "./catalog-format";
import { CatalogDropsView } from "./catalog-drops-view";
import { CatalogMenuView } from "./catalog-menu-view";
import { CatalogStorefrontView, CatalogZonesView } from "./catalog-settings-views";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const dish = previewCatalog.dishes[0]!;
const drop = { ...previewCatalog.mealDrops[0]!, status: "open" as const, portionsReserved: 3 };
const noop = vi.fn();

describe("catalog format helpers", () => {
  it("round-trips API option groups through the editor shape", () => {
    const groups = toEditorGroups(dish.optionGroups);
    expect(groups.map((g) => g.id)).toEqual(["protein", "extras"]);
    expect(toInputGroups(groups)).toEqual([
      { name: "Choose your protein", required: true, maxSelect: 1, options: [{ name: "Grilled chicken", priceDeltaKobo: 0 }, { name: "Smoked turkey", priceDeltaKobo: 50000 }, { name: "Grilled fish", priceDeltaKobo: 30000 }] },
      { name: "Add something extra", required: false, maxSelect: 2, options: [{ name: "Fried plantain", priceDeltaKobo: 50000 }, { name: "Extra rice", priceDeltaKobo: 100000 }] },
    ]);
  });
});

describe("Vendor menu on the catalog API", () => {
  it("creates a dish in kobo with undeclared allergens as null, and shows no preview wording", async () => {
    const onCreate = vi.fn().mockResolvedValue({ ok: true, data: { ...dish, name: "Catfish pepper soup" } });
    render(<CatalogMenuView dishes={previewCatalog.dishes} onCreate={onCreate} onUpdate={noop} onArchive={noop} />);
    expect(document.body).not.toHaveTextContent(/preview|updated locally/i);
    fireEvent.click(screen.getByRole("button", { name: "Add dish" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Dish name"), { target: { value: "Catfish pepper soup" } });
    fireEvent.change(within(dialog).getByLabelText("Category"), { target: { value: "Soups" } });
    fireEvent.change(within(dialog).getByLabelText("Price (₦)"), { target: { value: "4200.5" } });
    fireEvent.change(within(dialog).getByLabelText(/Photo URL/), { target: { value: "https://images.example.com/a.jpg" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save dish" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ name: "Catfish pepper soup", category: "Soups", priceKobo: 420050, allergens: null, optionGroups: [], isAvailable: true });
    expect(await screen.findByRole("status")).toHaveTextContent("Catfish pepper soup was saved.");
  });

  it("shows the API error and field issues when a save fails", async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: false, message: "Some fields need attention.", issues: ["imageUrl: host not allowed"] });
    render(<CatalogMenuView dishes={previewCatalog.dishes} onCreate={noop} onUpdate={onUpdate} onArchive={noop} />);
    fireEvent.click(screen.getByRole("button", { name: `Pause ${dish.name}` }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("imageUrl: host not allowed");
    expect(onUpdate).toHaveBeenCalledWith(dish.id, { isAvailable: false });
  });
});

describe("Vendor Meal Drops on the catalog API", () => {
  it("cancels a drop only through a confirm dialog that explains refunds", async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: true, data: { mealDrop: { ...drop, status: "cancelled" }, refundedOrders: 3 } });
    render(<CatalogDropsView mealDrops={[drop]} dishes={previewCatalog.dishes} onCreate={noop} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole("button", { name: `Cancel ${drop.title}` }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/will be refunded in full/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep drop" }));
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: `Cancel ${drop.title}` }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel drop and refund customers" }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(drop.id, { status: "cancelled" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Refunds were started for 3 paid orders.");
  });

  it("keeps the dialog open with the API message when cancelling fails", async () => {
    const onUpdate = vi.fn().mockResolvedValue({ ok: false, message: "Meal Drop updates: not available in this frontend preview (no API connected). Nothing was saved." });
    render(<CatalogDropsView mealDrops={[drop]} dishes={previewCatalog.dishes} onCreate={noop} onUpdate={onUpdate} />);
    fireEvent.click(screen.getByRole("button", { name: `Cancel ${drop.title}` }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel drop and refund customers" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Nothing was saved");
    expect(screen.queryByText(/was cancelled/)).not.toBeInTheDocument();
  });
});

describe("Vendor zones, storefront and hours", () => {
  it("saves zones in kobo without display-only fields", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true, data: { zones: previewCatalog.zones } });
    render(<CatalogZonesView zones={previewCatalog.zones} areas={[{ id: "area-ikeja", name: "Ikeja", state: "Lagos" }]} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Ikotun delivery fee (₦)"), { target: { value: "1500" } });
    fireEvent.change(screen.getByLabelText("Add an area"), { target: { value: "area-ikeja" } });
    fireEvent.click(screen.getByRole("button", { name: "Add zone" }));
    fireEvent.click(screen.getByRole("button", { name: "Save delivery zones" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const zones = onSave.mock.calls[0]![0].zones;
    expect(zones).toHaveLength(3);
    expect(zones[0]).toEqual(expect.objectContaining({ areaId: "area-ikotun", deliveryFeeKobo: 150000 }));
    expect(zones[0]).not.toHaveProperty("name");
    expect(zones[2]).toMatchObject({ areaId: "area-ikeja", enabled: true });
    expect(await screen.findByRole("status")).toHaveTextContent("Delivery zones saved.");
  });

  it("saves storefront settings and weekly hours", async () => {
    const onSaveStorefront = vi.fn().mockResolvedValue({ ok: true, data: previewCatalog.storefront });
    const onSaveHours = vi.fn().mockResolvedValue({ ok: true, data: previewCatalog.hours });
    render(<CatalogStorefrontView storefront={previewCatalog.storefront} hours={previewCatalog.hours} onSaveStorefront={onSaveStorefront} onSaveHours={onSaveHours} />);
    fireEvent.click(screen.getByLabelText("Accepting orders"));
    fireEvent.click(screen.getByRole("button", { name: "Save storefront" }));
    await waitFor(() => expect(onSaveStorefront).toHaveBeenCalledTimes(1));
    expect(onSaveStorefront.mock.calls[0]![0]).toMatchObject({ acceptsOrders: false, fulfillmentModes: ["delivery", "pickup"], whatsAppPhone: null });

    fireEvent.click(screen.getAllByLabelText("Closed")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    await waitFor(() => expect(onSaveHours).toHaveBeenCalledTimes(1));
    const { days, specialClosureNote } = onSaveHours.mock.calls[0]![0];
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ day: 0, closed: true });
    expect(specialClosureNote).toBeNull();
  });
});

describe("Kitchen application", () => {
  it("requires a 10-digit account number before submitting", async () => {
    const onSubmit = vi.fn().mockResolvedValue({ ok: true, data: previewApplications[0]! });
    render(<VendorApplicationForm areas={[{ id: "area-egbe", name: "Egbe", state: "Lagos" }]} previous={null} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Kitchen name"), { target: { value: "Egbe Soup Corner" } });
    fireEvent.click(screen.getByLabelText("Egbe, Lagos"));
    fireEvent.change(screen.getByLabelText(/Account number/), { target: { value: "01234abc56" } });
    expect(screen.getByLabelText(/Account number/)).toHaveValue("0123456");
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText("Enter the 10-digit NUBAN account number.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Account number/), { target: { value: "0123456789" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ kitchenName: "Egbe Soup Corner", areaIds: ["area-egbe"], accountNumber: "0123456789", cacNumber: null });
  });

  it("status shows only the last 4 digits and the reviewer note", () => {
    const application: VendorApplication = { ...previewApplications[1]! };
    render(<VendorApplicationStatus application={application} />);
    expect(document.body).toHaveTextContent("•••• 4321");
    expect(document.body).toHaveTextContent("Upload a clearer hygiene certificate.");
    expect(screen.getByRole("link", { name: "Update application" })).toHaveAttribute("href", "/apply");
  });
});

describe("Vendor notifications and payouts", () => {
  it("marks a notification read only after the API confirms", async () => {
    const onMarkRead = vi.fn().mockResolvedValueOnce({ ok: false, message: "Notification not found." }).mockResolvedValueOnce({ ok: true, data: null });
    render(<NotificationList items={previewNotifications} onMarkRead={onMarkRead} />);
    const button = screen.getByRole("button", { name: 'Mark "New paid order MH-20481" as read' });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("Notification not found.");
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Mark .* as read/ })).not.toBeInTheDocument());
    expect(onMarkRead).toHaveBeenCalledWith("preview-notification-1");
  });

  it("payouts render Not available yet when the feature is off", () => {
    render(<VendorPayoutsView data={null} />);
    expect(screen.getByRole("heading", { name: "Not available yet" })).toBeInTheDocument();
  });
});
