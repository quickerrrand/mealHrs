import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { asAreaId } from "@mealhrs/domain";
import { CustomerContextProvider } from "@/lib/customer-context";
import { AuthScreen } from "./auth-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe("auth screen document structure", () => {
  it("keeps the account title as the first and only heading", () => {
    render(
      <CustomerContextProvider initialAreas={[{ id: asAreaId("area-ikotun"), name: "Ikotun", state: "Lagos" }]}>
        <AuthScreen />
      </CustomerContextProvider>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole("main")).not.toBeInTheDocument();
  });

  it("submits credentials and shows the API error without claiming sign-in", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ message: "Invalid credentials" }), { status: 401 }));
    render(<CustomerContextProvider initialAreas={[]}><AuthScreen /></CustomerContextProvider>);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "teni@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password1234" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Invalid credentials"));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/login", expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "teni@example.com", password: "password1234" }) }));
    fetchMock.mockRestore();
  });

  it("requires a name and submits registration fields", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ message: "Email already in use" }), { status: 409 }));
    render(<CustomerContextProvider initialAreas={[]}><AuthScreen /></CustomerContextProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Create account", pressed: false }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Teni Ade" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "teni@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password1234" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Email already in use"));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/register", expect.objectContaining({ body: JSON.stringify({ name: "Teni Ade", email: "teni@example.com", password: "password1234" }) }));
    fetchMock.mockRestore();
  });
});
