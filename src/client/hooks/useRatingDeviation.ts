import { apiService } from "../services/api";
import type { RatingDeviationFilm } from "../../shared/types";
import { useFetchResource } from "./useFetchResource";

const NO_FILMS: RatingDeviationFilm[] = [];

/**
 * Films our users rate furthest above / below the Letterboxd average for a
 * release year. Pass `null` for all-time (no year filter). Keeps the previous
 * results visible while a new year loads so the section doesn't flash empty.
 */
export const useRatingDeviation = (year: number | null) => {
  const { data, loading, error } = useFetchResource(
    String(year ?? "all"),
    (signal) => apiService.getRatingDeviation(year ?? undefined, signal),
    {
      failed: "Failed to load rating deviation",
      requireData: true,
      keepPrevious: true,
    },
  );
  return {
    over: data?.over ?? NO_FILMS,
    under: data?.under ?? NO_FILMS,
    loading,
    error,
  };
};
