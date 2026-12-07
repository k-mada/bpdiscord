import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MflNewPage from "../components/MflNew/MflNewPage";
import { useMflNewStandings } from "../hooks/useMflNewStandings";
import type { MFLNewStandings, MFLNewStandingsRow } from "../types";

vi.mock("../hooks/useMflNewStandings");
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ token: null, user: null }),
}));

function standings(over: Partial<MFLNewStandings> = {}): MFLNewStandings {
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

const row = (
  playerId: number,
  rank: number,
  displayName: string,
  officialTotal: number,
  movement: number | null = null,
): MFLNewStandingsRow => ({
  rank,
  playerId,
  displayName,
  officialTotal,
  movement,
});

type HookResult = ReturnType<typeof useMflNewStandings>;

function renderPage(
  data: MFLNewStandings | null,
  over: Partial<HookResult> = {},
) {
  vi.mocked(useMflNewStandings).mockReturnValue({
    data,
    loading: false,
    error: null,
    refetch: vi.fn(),
    ...over,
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
          row(1, 1, "Rooney", 1500),
          row(2, 2, "Ada", 90),
          row(3, 2, "Bo", 90),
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
      ["1", "—", "Rooney", (1500).toLocaleString()],
      ["2", "—", "Ada", "90"],
      ["2", "—", "Bo", "90"],
    ]);
  });

  it("links each member to their roster page", () => {
    renderPage(standings({ rows: [row(7, 1, "Rooney", 1500)] }));
    expect(screen.getByRole("link", { name: "Rooney" })).toHaveAttribute(
      "href",
      "/mfl-new/member/7",
    );
  });

  it("renders rank change as an arrow with a spoken direction", () => {
    renderPage(
      standings({
        rows: [
          row(1, 1, "A", 40, 2),
          row(2, 2, "B", 30, -1),
          row(3, 3, "C", 20, 0),
          row(4, 4, "D", 10),
        ],
      }),
    );
    const changes = screen
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell")[1]?.textContent);
    expect(changes).toEqual(["▲2", "▼1", "—", "—"]);
    expect(screen.getByRole("img", { name: "up 2" })).toHaveTextContent("▲2");
    expect(screen.getByRole("img", { name: "down 1" })).toHaveTextContent("▼1");
    expect(
      screen.getByRole("columnheader", { name: /rank change/i }),
    ).toBeInTheDocument();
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
    renderPage(null, { error: "Failed to load standings" });
    expect(screen.getByText("Failed to load standings")).toBeInTheDocument();
  });

  it("shows the empty state when the response carried no data", () => {
    renderPage(null);
    expect(
      screen.getByText("No Vulture snapshot captured yet."),
    ).toBeInTheDocument();
  });

  it("keeps the previous rows visible while a refetch is loading", () => {
    renderPage(
      standings({
        rows: [row(1, 1, "Rooney", 1500)],
      }),
      { loading: true },
    );
    expect(screen.getByText("Rooney")).toBeInTheDocument();
  });
});
