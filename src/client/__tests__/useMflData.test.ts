import { renderHook, waitFor, act } from "@testing-library/react";
import {
  useMflData,
  useMflMovies,
  useMflScoringMetrics,
} from "../hooks/useMflData";
import apiService from "../services/api";
import { MFLCatalogueFilm } from "../types";
import { describeFetchHookLifecycle } from "./helpers/hookTestFactory";

vi.mock("../services/api");

const mockScoringMetrics = [
  {
    metricId: 1,
    metric: "Box Office",
    metricName: "gross",
    category: "domestic",
    scoringCondition: "threshold",
    pointValue: 10,
  },
  {
    metricId: 2,
    metric: "Awards",
    metricName: "oscar",
    category: "Best Picture",
    scoringCondition: "nomination",
    pointValue: 5,
  },
];

const mockMovies: MFLCatalogueFilm[] = [
  {
    title: "The Brutalist",
    filmSlug: "the-brutalist",
    releaseDate: "2026-01-10",
    price: 30,
    totalPoints: 15,
    pointsByCategory: { awards: 15 },
  },
  // Unscored: no release date, no price, and an empty category map rather than
  // a zeroed one.
  {
    title: "Anora",
    filmSlug: "anora",
    releaseDate: null,
    price: null,
    totalPoints: 0,
    pointsByCategory: {},
  },
];

const mockMovieScores = [
  {
    scoringId: 1,
    filmSlug: "the-brutalist",
    metricId: 1,
    metric: "Domestic Gross",
    metricName: "gross",
    category: "domestic",
    scoringCondition: "threshold",
    pointsAwarded: 10,
  },
  {
    scoringId: 2,
    filmSlug: "the-brutalist",
    metricId: 2,
    metric: "Oscar",
    metricName: "oscar",
    category: "Best Picture",
    scoringCondition: "nomination",
    pointsAwarded: 5,
  },
];

describe("useMflMovies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useMflMovies",
    useHook: () => useMflMovies(),
    dataField: "movies",
    mockFetchFn: vi.mocked(apiService.getMflMovies),
    mockData: mockMovies,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load movies",
  });

  it("never requests the scoring metrics", async () => {
    vi.mocked(apiService.getMflMovies).mockResolvedValue({ data: mockMovies });

    const { result } = renderHook(() => useMflMovies());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiService.getMflScoringMetrics).not.toHaveBeenCalled();
  });
});

describe("useMflScoringMetrics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describeFetchHookLifecycle({
    name: "useMflScoringMetrics",
    useHook: () => useMflScoringMetrics(),
    dataField: "scoringMetrics",
    mockFetchFn: vi.mocked(apiService.getMflScoringMetrics),
    mockData: mockScoringMetrics,
    wrapResponse: (data) => ({ data }),
    expectedError: "Failed to load scoring metrics",
  });

  it("never requests the catalogue", async () => {
    vi.mocked(apiService.getMflScoringMetrics).mockResolvedValue({
      data: mockScoringMetrics,
    });

    const { result } = renderHook(() => useMflScoringMetrics());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiService.getMflMovies).not.toHaveBeenCalled();
  });
});

/** Render the admin hook and wait for both lists to arrive. */
async function renderLoadedHook() {
  vi.mocked(apiService.getMflScoringMetrics).mockResolvedValue({
    data: mockScoringMetrics,
  });
  vi.mocked(apiService.getMflMovies).mockResolvedValue({
    data: mockMovies,
  });
  const { result } = renderHook(() => useMflData());
  await waitFor(() => {
    expect(result.current.movies).toEqual(mockMovies);
    expect(result.current.scoringMetrics).toEqual(mockScoringMetrics);
  });
  return result;
}

describe("useMflData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads the catalogue and the scoring metrics once each", async () => {
    await renderLoadedHook();

    expect(apiService.getMflScoringMetrics).toHaveBeenCalledTimes(1);
    expect(apiService.getMflMovies).toHaveBeenCalledTimes(1);
  });

  describe("getMovieScore", () => {
    it("fetches movie scores for a given film slug", async () => {
      vi.mocked(apiService.getMflMovieScore).mockResolvedValue({
        data: mockMovieScores,
      });

      const result = await renderLoadedHook();

      let scores: typeof mockMovieScores;
      await act(async () => {
        scores = await result.current.getMovieScore("the-brutalist");
      });

      expect(apiService.getMflMovieScore).toHaveBeenCalledWith("the-brutalist");
      expect(scores!).toEqual(mockMovieScores);
    });

    it("returns empty array when API returns no data", async () => {
      vi.mocked(apiService.getMflMovieScore).mockResolvedValue({});

      const result = await renderLoadedHook();

      let scores: unknown[];
      await act(async () => {
        scores = await result.current.getMovieScore("unknown-film");
      });

      expect(scores!).toEqual([]);
    });
  });

  describe("upsertMovieScore", () => {
    it("calls API with correct arguments for new score", async () => {
      vi.mocked(apiService.upsertMflMovieScore).mockResolvedValue({
        data: { success: true },
      });

      const result = await renderLoadedHook();

      await act(async () => {
        await result.current.upsertMovieScore(
          { filmSlug: "the-brutalist", pointsAwarded: 10, metricId: 1 },
          "tok"
        );
      });

      expect(apiService.upsertMflMovieScore).toHaveBeenCalledWith(
        { filmSlug: "the-brutalist", pointsAwarded: 10, metricId: 1 },
        "tok"
      );
    });

    it("calls API with scoringId for existing score update", async () => {
      vi.mocked(apiService.upsertMflMovieScore).mockResolvedValue({
        data: { success: true },
      });

      const result = await renderLoadedHook();

      await act(async () => {
        await result.current.upsertMovieScore(
          {
            filmSlug: "the-brutalist",
            pointsAwarded: 15,
            metricId: 1,
            scoringId: 42,
          },
          "tok"
        );
      });

      expect(apiService.upsertMflMovieScore).toHaveBeenCalledWith(
        {
          filmSlug: "the-brutalist",
          pointsAwarded: 15,
          metricId: 1,
          scoringId: 42,
        },
        "tok"
      );
    });
  });

  describe("deleteScore", () => {
    it("passes the scoring ID and the token straight through", async () => {
      vi.mocked(apiService.deleteMflMovieScore).mockResolvedValue({
        data: { success: true },
      });

      const result = await renderLoadedHook();

      await act(async () => {
        await result.current.deleteScore(42, "tok");
      });

      expect(apiService.deleteMflMovieScore).toHaveBeenCalledWith(42, "tok");
    });
  });
});
