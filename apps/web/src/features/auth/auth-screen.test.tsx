import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthScreen } from "./auth-screen";

const requestOtpAction = vi.fn();
const verifyOtpAction = vi.fn();
vi.mock("./actions", () => ({
  requestOtpAction: (...args: unknown[]) => requestOtpAction(...args),
  verifyOtpAction: (...args: unknown[]) => verifyOtpAction(...args),
}));

describe("auth screen", () => {
  it("keeps the account title as the first and only heading and links the legal notices", () => {
    render(<AuthScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "privacy notice" })).toHaveAttribute("href", "/legal/privacy");
    expect(screen.getByRole("link", { name: "terms" })).toHaveAttribute("href", "/legal/terms");
  });

  it("requests a code, shows a dev code only when the API returned one, then verifies with the next path", async () => {
    requestOtpAction.mockResolvedValue({ ok: true, phone: "+2348031234567", devCode: "123456" });
    verifyOtpAction.mockResolvedValue({ ok: false, message: "That code is not correct or has expired." });
    render(<AuthScreen next="/checkout" />);
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "0803 123 4567" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => expect(screen.getByText(/Development code: 123456/)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/6-digit code/), { target: { value: "123456" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Sign in" }).find((button) => button.getAttribute("type") === "submit")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That code is not correct"));
    expect(verifyOtpAction).toHaveBeenCalledWith({ phone: "+2348031234567", code: "123456", next: "/checkout" });
  });

  it("never shows a dev code when the API omits it", async () => {
    requestOtpAction.mockResolvedValue({ ok: true, phone: "+2348031234567" });
    render(<AuthScreen />);
    fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "08031234567" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() => expect(screen.getByLabelText(/6-digit code/)).toBeInTheDocument());
    expect(screen.queryByText(/Development code/)).not.toBeInTheDocument();
  });
});
