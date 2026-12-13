import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ProtectedRoute from "../components/ProtectedRoute";
import { useAuth } from "../contexts/AuthContext";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));

const auth = (over: { token?: string | null; role?: string | null; loading?: boolean }) =>
  vi.mocked(useAuth).mockReturnValue({
    token: over.token === undefined ? "t" : over.token,
    user: over.role ? { role: over.role } : null,
    loading: over.loading ?? false,
  } as never);

const renderAt = (adminOnly: boolean) =>
  render(
    <MemoryRouter initialEntries={["/secret"]}>
      <Routes>
        <Route
          path="/secret"
          element={
            <ProtectedRoute adminOnly={adminOnly}>
              <p>Secret page</p>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe("ProtectedRoute", () => {
  it("sends a visitor without a token to login", () => {
    auth({ token: null });
    renderAt(false);
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });

  it("lets any signed-in user through a plain route", () => {
    auth({ role: "member" });
    renderAt(false);
    expect(screen.getByText("Secret page")).toBeInTheDocument();
  });

  describe("adminOnly", () => {
    it("lets an admin through", () => {
      auth({ role: "admin" });
      renderAt(true);
      expect(screen.getByText("Secret page")).toBeInTheDocument();
    });

    it.each(["member", "editor"])("shows not found to a %s and never mounts the page", (role) => {
      auth({ role });
      renderAt(true);
      expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
      expect(screen.queryByText("Secret page")).not.toBeInTheDocument();
    });

    it("waits for the current user before deciding", () => {
      auth({ loading: true });
      renderAt(true);
      expect(screen.queryByText("Secret page")).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Page not found" })).not.toBeInTheDocument();
    });
  });
});
