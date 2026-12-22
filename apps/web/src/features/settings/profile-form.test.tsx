import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileForm } from "./profile-form";

const updateProfileAction = vi.fn();
vi.mock("@/features/account/actions", () => ({ updateProfileAction: (...args: unknown[]) => updateProfileAction(...args) }));

describe("ProfileForm", () => {
  beforeEach(() => updateProfileAction.mockReset());

  it("saves name and clears an emptied email, confirming only after the API returns the profile", async () => {
    updateProfileAction.mockResolvedValue({ ok: true, data: { id: "u1", name: "Ada Obi", email: null, phone: "+2348031234567", defaultAddressId: null } });
    render(<ProfileForm initialName="Ada" initialEmail="ada@example.com" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Ada Obi " } });
    fireEvent.change(screen.getByLabelText(/^Email \(optional\)/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText("Profile saved.")).toBeInTheDocument();
    expect(updateProfileAction).toHaveBeenCalledWith({ name: "Ada Obi", email: null });
  });

  it("shows an API conflict instead of success", async () => {
    updateProfileAction.mockResolvedValue({ ok: false, message: "This email is already used by another account." });
    render(<ProfileForm initialName="Ada" initialEmail={null} previewMode />);
    fireEvent.change(screen.getByLabelText(/^Email \(optional\)/), { target: { value: "taken@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already used by another account");
    expect(screen.queryByText("Profile saved.")).not.toBeInTheDocument();
  });
});
