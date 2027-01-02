import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";

import RosterView from "../components/MovieFantasyLeague/RosterView";
import FilmBreakdown from "../components/MovieFantasyLeague/FilmBreakdown";
import EventPage from "../components/events/EventPage";
import MyPicksPage from "../components/events/MyPicksPage";
import apiService from "../services/api";
import type { EventData } from "../types";

vi.mock("../services/api");
vi.mock("../components/Spinner", () => ({
  default: () => <div data-testid="spinner" />,
}));
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ token: "tok" }),
}));

/** Settles like fetch: rejects with AbortError once its signal aborts. */
function deferred<T>(signal: AbortSignal | undefined) {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res, reject) => {
    resolve = res;
    signal?.addEventListener("abort", () =>
      reject(new DOMException("Aborted", "AbortError")),
    );
  });
  return { promise, resolve };
}

type EventResponse = { data: EventData };

/** getEventBySlug answers per slug only when the test resolves it. */
function holdEventsBySlug() {
  const pending = new Map<string, ReturnType<typeof deferred<EventResponse>>>();
  vi.mocked(apiService.getEventBySlug).mockImplementation((slug, signal) => {
    const request = deferred<EventResponse>(signal);
    pending.set(slug, request);
    return request.promise;
  });
  return (slug: string, awardShowName: string) =>
    act(async () => pending.get(slug)?.resolve({ data: event(slug, awardShowName) }));
}

function renderAt(path: string, pattern: string, element: React.ReactNode, next: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path={pattern}
          element={
            <>
              {element}
              <Link to={next}>next</Link>
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const flush = () => act(async () => {});

const event = (slug: string, awardShowName: string): EventData => ({
  id: slug,
  name: awardShowName,
  slug,
  year: 2026,
  editionNumber: null,
  nominationsDate: null,
  awardsDate: null,
  status: "active",
  awardShowId: "1",
  awardShowName,
  awardShowSlug: slug,
  categories: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiService.getMflMovies).mockResolvedValue({ data: [] });
});

describe("an aborted request never ends the next one's loading state", () => {
  it("RosterView keeps the spinner while the next roster loads", async () => {
    vi.mocked(apiService.getMflRosterView).mockImplementation(
      (_id, signal) => deferred<never>(signal).promise,
    );
    renderAt("/r/1", "/r/:rosterId", <RosterView />, "/r/2");

    fireEvent.click(screen.getByText("next"));
    await flush();

    expect(apiService.getMflRosterView).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
  });

  it("FilmBreakdown keeps the spinner while the next film loads", async () => {
    vi.mocked(apiService.getMflMovieScore).mockImplementation(
      (_slug, signal) => deferred<never>(signal).promise,
    );
    renderAt("/f/anora", "/f/:filmSlug", <FilmBreakdown />, "/f/hamnet");
    await flush();

    fireEvent.click(screen.getByText("next"));
    await flush();

    expect(apiService.getMflMovieScore).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
  });
});

describe("a stale slug's response never replaces the current one", () => {
  it("EventPage shows the event it navigated to", async () => {
    const answer = holdEventsBySlug();
    renderAt("/e/oscars", "/e/:slug", <EventPage />, "/e/baftas");

    fireEvent.click(screen.getByText("next"));
    await flush();
    await answer("baftas", "BAFTAs");
    await answer("oscars", "Oscars");

    expect(screen.getByRole("heading", { name: "BAFTAs" })).toBeInTheDocument();
    expect(
      vi.mocked(apiService.getEventBySlug).mock.calls.at(-1)?.[1],
    ).toBeInstanceOf(AbortSignal);
  });

  it("EventPage drops a previous slug's error", async () => {
    vi.mocked(apiService.getEventBySlug)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ data: event("baftas", "BAFTAs") });
    renderAt("/e/oscars", "/e/:slug", <EventPage />, "/e/baftas");
    expect(await screen.findByText("boom")).toBeInTheDocument();

    fireEvent.click(screen.getByText("next"));

    expect(await screen.findByRole("heading", { name: "BAFTAs" })).toBeInTheDocument();
  });

  it("MyPicksPage shows the picks page it navigated to", async () => {
    const answer = holdEventsBySlug();
    vi.mocked(apiService.getMyEventPicks).mockResolvedValue({ data: [] });
    renderAt("/p/oscars", "/p/:slug", <MyPicksPage />, "/p/baftas");

    fireEvent.click(screen.getByText("next"));
    await flush();
    await answer("baftas", "BAFTAs");
    await answer("oscars", "Oscars");

    expect(screen.getByText(/BAFTAs/)).toBeInTheDocument();
    expect(screen.queryByText(/Oscars/)).not.toBeInTheDocument();
  });
});
