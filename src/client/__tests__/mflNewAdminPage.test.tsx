import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MflNewAdminPage from "../components/MflNew/MflNewAdminPage";

vi.mock("../components/MflNew/MflNewAdminPanel", () => ({
  default: () => <h2>Ingest</h2>,
}));

describe("MflNewAdminPage", () => {
  it("shows the ingest panel with a link back to the standings", () => {
    render(
      <MemoryRouter>
        <MflNewAdminPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "MFL admin" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ingest" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to standings" })).toHaveAttribute(
      "href",
      "/mfl-new",
    );
  });
});
