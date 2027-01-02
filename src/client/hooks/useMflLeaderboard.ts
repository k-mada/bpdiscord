import { apiService } from "../services/api";
import type { MFLLeaderboardEntry } from "../types";
import { useFetchResource } from "./useFetchResource";

const NO_ENTRIES: MFLLeaderboardEntry[] = [];

export const useMflLeaderboard = () => {
  const { data, loading, error } = useFetchResource(
    "mfl-leaderboard",
    (signal) => apiService.getMflLeaderboard(signal),
    { failed: "Failed to load standings" },
  );
  return {
    official: data?.official ?? NO_ENTRIES,
    all: data?.all ?? NO_ENTRIES,
    loading,
    error,
  };
};
