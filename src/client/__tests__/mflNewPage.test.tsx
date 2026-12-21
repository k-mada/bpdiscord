import { fireEvent, render, screen, within } from "@testing-library/react";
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
  split: Partial<MFLNewStandingsRow> = {},
): MFLNewStandingsRow => ({
  rank,
  playerId,
  displayName,
  officialTotal,
  movement,
  boxOffice: null,
  awards: null,
  thisWeek: null,
  currentTotal: null,
  currentRank: null,
  currentBoxOffice: null,
  currentAwards: null,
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
      const ada = screen.getByRole("img", { name: "Box office: 40 points, awards: 60 points" });
      const [box, awards] = Array.from(ada.querySelectorAll("[data-segment]")) as HTMLElement[];
      expect(box?.style.width).toBe("40%");
      expect(awards?.style.width).toBe("60%");
      const bo = screen.getByRole("img", { name: "Box office: 50 points, awards: 0 points" });
      expect((bo.querySelector("[data-segment]") as HTMLElement).style.width).toBe("50%");
    });

    const bodyText = (col: number) =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[col]?.textContent);

    it("defaults to the official score as of the cutoff", () => {
      renderPage(withBoxOffice());
      expect(screen.getByRole("radio", { name: "As of Nov 29" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      expect(screen.getByRole("columnheader", { name: "Official" })).toBeInTheDocument();
      expect(bodyText(3)).toEqual(["100", "50"]);
    });

    it("including this week shows the current totals, ranks and split, without rank change", () => {
      renderPage(
        standings({
          ...withBoxOffice(),
          rows: [
            row(1, 1, "Ada", 100, 2, {
              boxOffice: 40, awards: 60, thisWeek: 0,
              currentTotal: 100, currentRank: 2, currentBoxOffice: 40, currentAwards: 60,
            }),
            row(2, 2, "Bo", 95, null, {
              boxOffice: 50, awards: 45, thisWeek: 10,
              currentTotal: 105, currentRank: 1, currentBoxOffice: 60, currentAwards: 45,
            }),
          ],
        }),
      );
      fireEvent.click(screen.getByRole("radio", { name: "Including this week" }));

      expect(screen.getByRole("radio", { name: "Including this week" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      expect(screen.getByRole("columnheader", { name: "Current" })).toBeInTheDocument();
      expect(screen.queryByRole("columnheader", { name: /rank change/i })).not.toBeInTheDocument();
      expect(bodyText(0)).toEqual(["1", "2"]);
      expect(bodyText(1)).toEqual(["Bo", "Ada"]);
      expect(bodyText(2)).toEqual(["105", "100"]);
      expect(
        screen.getByRole("img", { name: "Box office: 60 points, awards: 45 points" }),
      ).toBeInTheDocument();
    });

    it("current mode splits awards with currentAwards", () => {
      renderPage(
        standings({
          ...withBoxOffice(),
          rows: [
            row(1, 1, "Ada", 100, null, {
              boxOffice: 40, awards: 60, thisWeek: 20,
              currentTotal: 120, currentRank: 1, currentBoxOffice: 45, currentAwards: 75,
            }),
          ],
        }),
      );
      fireEvent.click(screen.getByRole("radio", { name: "Including this week" }));

      expect(
        screen.getByRole("img", { name: "Box office: 45 points, awards: 75 points" }),
      ).toBeInTheDocument();
    });

    const twoModes = () =>
      standings({
        ...withBoxOffice(),
        rows: [
          row(1, 1, "Ada", 100, -1, {
            boxOffice: 40, awards: 60, thisWeek: 0,
            currentTotal: 100, currentRank: 2, currentBoxOffice: 40, currentAwards: 60,
          }),
          row(2, 2, "Bo", 95, 3, {
            boxOffice: 50, awards: 45, thisWeek: 10,
            currentTotal: 105, currentRank: 1, currentBoxOffice: 60, currentAwards: 45,
          }),
        ],
      });

    it("a mode switch drops a sort on the hidden rank-change column", () => {
      renderPage(twoModes());
      const delta = screen.getByRole("columnheader", { name: /rank change/i });
      fireEvent.click(within(delta).getByRole("button"));
      fireEvent.click(within(delta).getByRole("button"));
      expect(bodyText(2)).toEqual(["Bo", "Ada"]);

      fireEvent.click(screen.getByRole("radio", { name: "Including this week" }));
      fireEvent.click(screen.getByRole("radio", { name: "As of Nov 29" }));
      expect(bodyText(2)).toEqual(["Ada", "Bo"]);
    });

    it("falls back to official when a refetch drops box office", () => {
      const view = renderPage(twoModes());
      fireEvent.click(screen.getByRole("radio", { name: "Including this week" }));

      vi.mocked(useMflNewStandings).mockReturnValue({
        data: standings({ rows: [row(1, 1, "Ada", 100, -1)] }),
        loading: false,
        error: null,
        refetch: vi.fn(),
      });
      view.rerender(
        <MemoryRouter>
          <MflNewPage />
        </MemoryRouter>,
      );

      expect(screen.getByRole("columnheader", { name: "Official" })).toBeInTheDocument();
      expect(screen.getByRole("columnheader", { name: /rank change/i })).toBeInTheDocument();
    });

    it("hides the split and This week before any box office", () => {
      renderPage(standings({ rows: [row(1, 1, "Ada", 100)] }));
      expect(screen.queryByRole("columnheader", { name: "This week" })).not.toBeInTheDocument();
      expect(screen.queryByRole("columnheader", { name: "Split" })).not.toBeInTheDocument();
      expect(screen.getByText("Scored through Nov 29")).toBeInTheDocument();
      expect(screen.queryByRole("radio", { name: "Including this week" })).not.toBeInTheDocument();
    });
  });
});
