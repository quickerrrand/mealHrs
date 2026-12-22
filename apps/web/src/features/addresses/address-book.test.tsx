import { fireEvent, render, screen, within } from "@testing-library/react";
import { asAddressId, asAreaId, type CustomerAddress } from "@mealhrs/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddressBook } from "./address-book";

const actions = vi.hoisted(() => ({ createAddressAction: vi.fn(), setDefaultAddressAction: vi.fn(), deleteAddressAction: vi.fn() }));
vi.mock("@/features/account/actions", () => actions);

const home: CustomerAddress = { id: asAddressId("a-home"), label: "Home", line1: "12 Community Road", areaId: asAreaId("area-ikotun"), areaName: "Ikotun", isDefault: true };
const work: CustomerAddress = { id: asAddressId("a-work"), label: "Work", line1: "18 Allen Avenue", areaId: asAreaId("area-ikeja"), areaName: "Ikeja", isDefault: false };
const areas = [{ id: "area-ikotun", name: "Ikotun" }, { id: "area-ikeja", name: "Ikeja" }];

describe("AddressBook (HTTP mode)", () => {
  beforeEach(() => Object.values(actions).forEach((fn) => fn.mockReset()));

  it("creates an address through the API and lists the saved row", async () => {
    actions.createAddressAction.mockResolvedValue({ ok: true, data: { ...work, id: "a-new", label: "Gym", isDefault: false } });
    render(<AddressBook initialAddresses={[home]} areas={areas} />);
    fireEvent.click(screen.getByRole("button", { name: "Add address" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Label"), { target: { value: "Gym" } });
    fireEvent.change(within(dialog).getByLabelText("Street address"), { target: { value: "18 Allen Avenue" } });
    fireEvent.change(within(dialog).getByLabelText("Area"), { target: { value: "area-ikeja" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save address" }));
    expect(await screen.findByText("Gym address saved.")).toBeInTheDocument();
    expect(actions.createAddressAction).toHaveBeenCalledWith({ label: "Gym", line1: "18 Allen Avenue", areaId: "area-ikeja", areaName: "Ikeja" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the form open with the API error", async () => {
    actions.createAddressAction.mockResolvedValue({ ok: false, message: "You can save up to 20 addresses." });
    render(<AddressBook initialAddresses={[home]} areas={areas} />);
    fireEvent.click(screen.getByRole("button", { name: "Add address" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save address" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("up to 20 addresses");
  });

  it("changes the default and removes only after the API confirms", async () => {
    actions.setDefaultAddressAction.mockResolvedValue({ ok: true, data: { ...work, isDefault: true } });
    actions.deleteAddressAction.mockResolvedValue({ ok: false, message: "Address not found." });
    render(<AddressBook initialAddresses={[home, work]} areas={areas} />);
    fireEvent.click(screen.getByRole("button", { name: "Set default" }));
    expect(await screen.findByText("Work is now your default address.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Home" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Confirm removing Home" })).getByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Address not found.");
    expect(screen.getByRole("heading", { name: "Home" })).toBeInTheDocument();
  });
});
