import { apiService } from "../services/api";
import type { LBFilm } from "../types";
import { useFetchResource } from "./useFetchResource";

const NO_FILMS: LBFilm[] = [];

/**
 * Top rated + top watched films for a release year. Pass `null` for all-time
 * (no year filter). Keeps the previous results visible while a new year loads
 * so the lists don't flash empty on change.
 */
export const useTopFilmsByYear = (year: number | null) => {
  const { data, loading, error } = useFetchResource(
    String(year ?? "all"),
    (signal) => apiService.getTopFilmsByYear(year ?? undefined, signal),
    { failed: "Failed to load top films", requireData: true, keepPrevious: true },
  );
  return {
    topRated: data?.topRated ?? NO_FILMS,
    topWatched: data?.topWatched ?? NO_FILMS,
    loading,
    error,
  };
};
