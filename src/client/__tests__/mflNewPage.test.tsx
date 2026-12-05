import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MflNewPage from "../components/MflNew/MflNewPage";
import { useMflNewStandings } from "../hooks/useMflNewStandings";
import type { MflNewStandings } from "../types";

vi.mock("../hooks/useMflNewStandings");
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ token: null, user: null }),
}));

function standings(over: Partial<MflNewStandings> = {}): MflNewStandings {
  return {
    league: "bigpicdiscord",
    snapshot: {
      id: 1,
      capturedAt: "2026-11-25T12:00:00.000Z",
      vultureUpdatedOn: "2026-12-03",
      source: "live",
    },
    rows: [],
    ...over,
  };
}

function renderPage(data: MflNewStandings | null) {
  vi.mocked(useMflNewStandings).mockReturnValue({
    data,
    loading: false,
    error: null,
    refetch: vi.fn(),
  });
  return render(
    <MemoryRouter>
      <MflNewPage />
    </MemoryRouter>,
  );
}

describe("MflNewPage", () => {
  it("shows the empty state when snapshot is null", () => {
    renderPage(standings({ snapshot: null }));
    expect(
      screen.getByText("No Vulture snapshot captured yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("renders one row per member in rank order with tied ranks shown twice", () => {
    renderPage(
      standings({
        rows: [
          { rank: 1, playerId: 1, displayName: "Rooney", officialTotal: 1500 },
          { rank: 2, playerId: 2, displayName: "Ada", officialTotal: 90 },
          { rank: 2, playerId: 3, displayName: "Bo", officialTotal: 90 },
        ],
      }),
    );
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    const cells = rows.map((r) =>
      within(r)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    );
    expect(cells).toEqual([
      ["1", "Rooney", (1500).toLocaleString()],
      ["2", "Ada", "90"],
      ["2", "Bo", "90"],
    ]);
  });

  it('shows "Vulture update Dec 3" when vultureUpdatedOn is 2026-12-03', () => {
    renderPage(standings());
    expect(screen.getByText("Vulture update Dec 3")).toBeInTheDocument();
  });

  it('falls back to "Captured Nov 25" when vultureUpdatedOn is null', () => {
    renderPage(
      standings({
        snapshot: {
          id: 1,
          capturedAt: "2026-11-25T12:00:00.000Z",
          vultureUpdatedOn: null,
          source: "wayback",
        },
      }),
    );
    expect(screen.getByText("Captured Nov 25")).toBeInTheDocument();
  });

  it("shows the hook's error message", () => {
    vi.mocked(useMflNewStandings).mockReturnValue({
      data: null,
      loading: false,
      error: "Failed to load standings",
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter>
        <MflNewPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Failed to load standings")).toBeInTheDocument();
  });

  it("keeps the previous rows visible while a refetch is loading", () => {
    vi.mocked(useMflNewStandings).mockReturnValue({
      data: standings({
        rows: [
          { rank: 1, playerId: 1, displayName: "Rooney", officialTotal: 1500 },
        ],
      }),
      loading: true,
      error: null,
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter>
        <MflNewPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Rooney")).toBeInTheDocument();
  });
});
