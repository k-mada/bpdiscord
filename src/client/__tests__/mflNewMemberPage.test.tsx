import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import MflNewMemberPage from "../components/MflNew/MflNewMemberPage";
import { useMflNewMember } from "../hooks/useMflNewMember";
import type { MFLNewMemberFilm, MFLNewMemberRoster } from "../types";

vi.mock("../hooks/useMflNewMember");

const film = (vultureTitle: string, over: Partial<MFLNewMemberFilm> = {}): MFLNewMemberFilm => ({
  vultureTitle,
  filmSlug: null,
  price: null,
  points: null,
  boxOffice: null,
  awards: null,
  thisWeek: null,
  awardsThisWeek: null,
  ...over,
});

function roster(over: Partial<MFLNewMemberRoster> = {}): MFLNewMemberRoster {
  return {
    playerId: 7,
    displayName: "Rooney",
    leagueName: "bigpicdiscord",
    snapshot: { id: 3, vultureUpdatedOn: "2026-12-04" },
    officialTotal: 1455,
    pointsAvailable: true,
    films: [],
    ...over,
  };
}

type HookResult = ReturnType<typeof useMflNewMember>;

function renderPage(
  data: MFLNewMemberRoster | null,
  over: Partial<HookResult> = {},
) {
  vi.mocked(useMflNewMember).mockReturnValue({
    data,
    loading: false,
    error: null,
    refetch: vi.fn(),
    ...over,
  });
  return render(
    <MemoryRouter initialEntries={["/mfl-new/member/7"]}>
      <Routes>
        <Route path="/mfl-new/member/:playerId" element={<MflNewMemberPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const bodyCells = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) =>
      within(r)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    );

describe("MflNewMemberPage", () => {
  it("passes the route's playerId to the hook", () => {
    renderPage(roster());
    expect(useMflNewMember).toHaveBeenCalledWith("7");
  });

  it("heads the page with the display name and the official total", () => {
    renderPage(roster());
    expect(
      screen.getByRole("heading", { level: 1, name: "Rooney" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `Official total ${(1455).toLocaleString()} · Vulture update Dec 4`,
      ),
    ).toBeInTheDocument();
  });

  it("links back to the standings", () => {
    renderPage(roster());
    expect(
      screen.getByRole("link", { name: "Back to standings" }),
    ).toHaveAttribute("href", "/mfl-new");
  });

  it("lists films by points desc, undetermined last, with mapped films linked", () => {
    renderPage(
      roster({
        films: [
          film("NAZA"),
          film("Hamnet", {
            points: 40, filmSlug: "hamnet", price: 25, boxOffice: 10, awards: 30, thisWeek: 0,
          }),
          film("Sinners", {
            points: 120, filmSlug: "sinners", price: 30, boxOffice: 100, awards: 20, thisWeek: 12,
          }),
        ],
      }),
    );
    expect(bodyCells()).toEqual([
      ["Sinners", "$30", "120", "100", "20", "+12"],
      ["Hamnet", "$25", "40", "10", "30", "—"],
      ["NAZA", "—", "—", "—", "—", "—"],
    ]);
    expect(screen.getByRole("link", { name: "Sinners" })).toHaveAttribute(
      "href",
      "/mfl-new/film/sinners",
    );
    expect(screen.queryByRole("link", { name: "NAZA" })).not.toBeInTheDocument();
  });

  it("says per-film points are unavailable when the snapshot is unsolved", () => {
    renderPage(
      roster({
        pointsAvailable: false,
        films: [film("Hamnet", { filmSlug: "hamnet", price: 25 })],
      }),
    );
    expect(
      screen.getByText("Per-film points aren't available for this update."),
    ).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("does not show the unavailable note for a solved snapshot", () => {
    renderPage(roster());
    expect(
      screen.queryByText("Per-film points aren't available for this update."),
    ).not.toBeInTheDocument();
  });

  it("shows the hook's error message", () => {
    renderPage(null, { error: "Member not found." });
    expect(screen.getByText("Member not found.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
