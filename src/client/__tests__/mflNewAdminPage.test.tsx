import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MflNewAdminPage from "../components/MflNew/MflNewAdminPage";
import { useAuth } from "../contexts/AuthContext";

vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../components/MflNew/MflNewAdminPanel", () => ({
  default: () => <h2>Ingest</h2>,
}));

const renderAs = (role: string | null) => {
  vi.mocked(useAuth).mockReturnValue({ token: "t", user: role ? { role } : null } as never);
  return render(
    <MemoryRouter>
      <MflNewAdminPage />
    </MemoryRouter>,
  );
};

describe("MflNewAdminPage", () => {
  it("shows the ingest panel to admins, with a link back to the standings", () => {
    renderAs("admin");
    expect(screen.getByRole("heading", { level: 1, name: "MFL admin" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ingest" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to standings" })).toHaveAttribute(
      "href",
      "/mfl-new",
    );
  });

  it("tells non-admins the page is for admins only", () => {
    renderAs("member");
    expect(screen.getByText("Admins only.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ingest" })).not.toBeInTheDocument();
  });
});
