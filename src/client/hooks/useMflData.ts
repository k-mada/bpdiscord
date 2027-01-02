import { apiService } from "../services/api";
import { MFLScoringMetric, MFLMovieScore, MFLCatalogueFilm } from "../types";
import { useFetchResource } from "./useFetchResource";

// One array per hook, so `?? []` does not hand consumers a new one every render.
const NO_MOVIES: MFLCatalogueFilm[] = [];
const NO_METRICS: MFLScoringMetric[] = [];

/** The season catalogue alone, for pages that never read the scoring metrics. */
export const useMflMovies = () => {
  const { data, ...rest } = useFetchResource(
    "mfl-movies",
    (signal) => apiService.getMflMovies(signal),
    { failed: "Failed to load movies" },
  );
  return { movies: data ?? NO_MOVIES, ...rest };
};

/** The scoring metrics alone, for pages that never read the catalogue. */
export const useMflScoringMetrics = () => {
  const { data, ...rest } = useFetchResource(
    "mfl-metrics",
    (signal) => apiService.getMflScoringMetrics(signal),
    { failed: "Failed to load scoring metrics" },
  );
  return { scoringMetrics: data ?? NO_METRICS, ...rest };
};

/** Catalogue, metrics and the score mutations, for the admin scoring page. */
export const useMflData = () => {
  const { scoringMetrics } = useMflScoringMetrics();
  const { movies } = useMflMovies();

  const getMovieScore = async (filmSlug: string): Promise<MFLMovieScore[]> => {
    const response = await apiService.getMflMovieScore(filmSlug);
    return response.data ?? [];
  };

  const upsertMovieScore = async (
    data: {
      filmSlug: string;
      pointsAwarded: number;
      metricId: number;
      scoringId?: number;
    },
    token: string
  ) => {
    return apiService.upsertMflMovieScore(data, token);
  };

  const deleteScore = async (scoringId: number, token: string) => {
    return apiService.deleteMflMovieScore(scoringId, token);
  };

  return {
    scoringMetrics,
    movies,
    getMovieScore,
    upsertMovieScore,
    deleteScore,
  };
};
