import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import MflNewFilmPage from "../components/MflNew/MflNewFilmPage";
import { useMflNewFilm } from "../hooks/useMflNewFilm";
import type { MFLNewFilmDetail } from "../types";

vi.mock("../hooks/useMflNewFilm");

function film(over: Partial<MFLNewFilmDetail> = {}): MFLNewFilmDetail {
  return {
    filmSlug: "hunger",
    title: "The Hunger Games: Sunrise on the Reaping",
    vultureTitle: "The Hunger Games: Sunrise on the Reaping",
    price: 40,
    releaseDate: "2026-11-20",
    snapshot: { id: 1, vultureUpdatedOn: "2026-12-04", scoreCutoff: "2026-11-29" },
    official: 401,
    boxOffice: {
      atCutoff: { gross: 231_195_915, no1Weekends: 2, points: 401 },
      now: { gross: 240_900_000, no1Weekends: 2, points: 413, through: "2026-12-06" },
    },
    split: { boxOffice: 401, awards: 0 },
    thisWeek: 12,
    owners: [
      { playerId: 7, displayName: "Ada" },
      { playerId: 9, displayName: "Bo" },
    ],
    ...over,
  };
}

function renderPage(data: MFLNewFilmDetail | null, error: string | null = null) {
  vi.mocked(useMflNewFilm).mockReturnValue({
    data,
    loading: false,
    error,
    notFound: false,
    refetch: vi.fn(),
  });
  return render(
    <MemoryRouter initialEntries={["/mfl-new/film/hunger"]}>
      <Routes>
        <Route path="/mfl-new/film/:filmSlug" element={<MflNewFilmPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("MflNewFilmPage", () => {
  it("passes the route's slug to the hook", () => {
    renderPage(film());
    expect(useMflNewFilm).toHaveBeenCalledWith("hunger");
  });

  it("renders the title, the split line and both box-office lines", () => {
    renderPage(film());
    expect(
      screen.getByRole("heading", { level: 1, name: "The Hunger Games: Sunrise on the Reaping" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Official 401 · Box office 401 · Awards 0 · This week +12 · Vulture update Dec 4",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Through Nov 29: $231.2M · 2 No. 1 weekends · 401 pts"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Now (through Dec 6): $240.9M · 2 No. 1 weekends · 413 pts"),
    ).toBeInTheDocument();
  });

  it("links owners to their member pages and back to the standings", () => {
    renderPage(film());
    expect(screen.getByRole("link", { name: "Ada" })).toHaveAttribute("href", "/mfl-new/member/7");
    expect(screen.getByRole("link", { name: "Bo" })).toHaveAttribute("href", "/mfl-new/member/9");
    expect(screen.getByRole("link", { name: "Back to standings" })).toHaveAttribute(
      "href",
      "/mfl-new",
    );
  });

  it('says "No box office yet" when both blocks are null', () => {
    renderPage(
      film({ boxOffice: { atCutoff: null, now: null }, split: null, thisWeek: null }),
    );
    expect(screen.getByText("No box office yet")).toBeInTheDocument();
    expect(screen.getByText("Official 401 · Vulture update Dec 4")).toBeInTheDocument();
  });

  it("says a pre-season film earns no box office", () => {
    renderPage(
      film({
        releaseDate: "2026-07-31",
        boxOffice: { atCutoff: null, now: null },
        split: null,
        thisWeek: null,
      }),
    );
    expect(
      screen.getByText("Released before the season: no box-office points"),
    ).toBeInTheDocument();
    expect(screen.queryByText("No box office yet")).not.toBeInTheDocument();
  });

  it("says nobody in the league owns an unowned film", () => {
    renderPage(film({ official: null, owners: [], split: null, thisWeek: null }));
    expect(screen.getByText("No one in the league owns this film.")).toBeInTheDocument();
  });

  it("formats large numbers and small grosses", () => {
    renderPage(
      film({
        official: 1234,
        split: { boxOffice: 1234, awards: 0 },
        thisWeek: 1200,
        boxOffice: { atCutoff: { gross: 32_000, no1Weekends: 1, points: 1234 }, now: null },
      }),
    );
    expect(
      screen.getByText(
        "Official 1,234 · Box office 1,234 · Awards 0 · This week +1,200 · Vulture update Dec 4",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Through Nov 29: $32K · 1 No. 1 weekend · 1,234 pts")).toBeInTheDocument();
  });

  it("shows the hook's error message", () => {
    renderPage(null, "Film not found.");
    expect(screen.getByText("Film not found.")).toBeInTheDocument();
  });
});
