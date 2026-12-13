import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MflNewPage from "../components/MflNew/MflNewPage";
import { useMflNewStandings } from "../hooks/useMflNewStandings";
import { useAuth } from "../contexts/AuthContext";
import type { MFLNewStandings, MFLNewStandingsRow } from "../types";

vi.mock("../hooks/useMflNewStandings");
vi.mock("../contexts/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../components/MflNew/MflNewAdminPanel", () => ({
  default: () => <h2>Ingest</h2>,
}));

function standings(over: Partial<MFLNewStandings> = {}): MFLNewStandings {
  return {
    league: "bigpicdiscord",
    snapshot: {
      id: 1,
      capturedAt: "2026-11-25T12:00:00.000Z",
      vultureUpdatedOn: "2026-12-03",
      scoreCutoff: "2026-11-29",
      source: "live",
    },
    boxOfficeThrough: null,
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
  split: Pick<MFLNewStandingsRow, "boxOffice" | "awards" | "thisWeek"> = {
    boxOffice: null,
    awards: null,
    thisWeek: null,
  },
): MFLNewStandingsRow => ({
  rank,
  playerId,
  displayName,
  officialTotal,
  movement,
  ...split,
});

type HookResult = ReturnType<typeof useMflNewStandings>;

function renderPage(
  data: MFLNewStandings | null,
  over: Partial<HookResult> = {},
  role: string | null = null,
) {
  vi.mocked(useAuth).mockReturnValue({ token: null, user: role ? { role } : null } as never);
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

  it("the subline shows only the score cutoff", () => {
    renderPage(standings());
    expect(screen.getByText("Scored through Nov 29")).toBeInTheDocument();
    expect(screen.queryByText(/Vulture update/)).not.toBeInTheDocument();
  });

  it("links admins to the admin page and keeps ingest off the standings", () => {
    renderPage(standings(), {}, "admin");
    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/mfl-new/admin");
    expect(screen.queryByRole("heading", { name: "Ingest" })).not.toBeInTheDocument();
  });

  it("shows no admin link to members", () => {
    renderPage(standings(), {}, "member");
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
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

  describe("box-office split", () => {
    const withBoxOffice = () =>
      standings({
        snapshot: {
          id: 1,
          capturedAt: "2026-12-04T12:00:00.000Z",
          vultureUpdatedOn: "2026-12-04",
          scoreCutoff: "2026-11-29",
          source: "live",
        },
        boxOfficeThrough: "2026-12-06",
        rows: [
          row(1, 1, "Ada", 100, null, { boxOffice: 40, awards: 60, thisWeek: 10 }),
          row(2, 2, "Bo", 50, null, { boxOffice: 50, awards: 0, thisWeek: 0 }),
        ],
      });

    it('"This week" shows gains with a plus and a dash for none', () => {
      renderPage(withBoxOffice());
      expect(screen.getByRole("columnheader", { name: "This week" })).toBeInTheDocument();
      const thisWeek = screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[4]?.textContent);
      expect(thisWeek).toEqual(["+10", "—"]);
    });

    it("draws a split bar per row, scaled to the top total", () => {
      renderPage(withBoxOffice());
      const ada = screen.getByRole("img", { name: "40 box office, 60 awards" });
      const [box, awards] = Array.from(ada.children) as HTMLElement[];
      expect(box?.style.width).toBe("40%");
      expect(awards?.style.width).toBe("60%");
      const bo = screen.getByRole("img", { name: "50 box office, 0 awards" });
      expect((bo.children[0] as HTMLElement).style.width).toBe("50%");
    });

    it("hides the split and This week before any box office", () => {
      renderPage(standings({ rows: [row(1, 1, "Ada", 100)] }));
      expect(screen.queryByRole("columnheader", { name: "This week" })).not.toBeInTheDocument();
      expect(screen.queryByRole("columnheader", { name: "Split" })).not.toBeInTheDocument();
      expect(screen.getByText("Scored through Nov 29")).toBeInTheDocument();
    });
  });
});
