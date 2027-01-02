import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

const NO_RATINGS: Array<{ rating: number; count: number }> = [];

/**
 * Rating distribution for the histogram. Pass `null` for all-time (no year
 * filter), or a release year to scope to ratings on films released that year.
 * Keeps the previous data visible while a new year loads.
 */
export const useRatingsDistribution = (year: number | null) => {
  const { data, loading, error } = useFetchResource(
    String(year ?? "all"),
    (signal) => apiService.getRatingsDistribution(year ?? undefined, signal),
    { failed: "Failed to load ratings distribution", keepPrevious: true },
  );
  return { data: data ?? NO_RATINGS, loading, error };
};
