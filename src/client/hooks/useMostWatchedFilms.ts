import { apiService } from "../services/api";
import type { LBFilm } from "../types";
import { useFetchResource } from "./useFetchResource";

const NO_FILMS: LBFilm[] = [];

/**
 * Every film watched by at least 40 Discord users, ordered most-watched first.
 */
export const useMostWatchedFilms = () => {
  const { data, loading, error } = useFetchResource(
    "most-watched",
    (signal) => apiService.getMostWatchedFilms(signal),
    { failed: "Failed to load most watched films", requireData: true },
  );
  return { films: data ?? NO_FILMS, loading, error };
};
