import { apiService } from "../services/api";
import type { HaterRanking, HaterRanking2 } from "../types";
import { useFetchResource } from "./useFetchResource";

const NO_RANKINGS: HaterRanking[] = [];
const NO_RANKINGS_2: HaterRanking2[] = [];

export const useHaterRankings = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "hater-rankings",
    (signal) => apiService.getHaterRankings(signal),
    { failed: "Failed to load hater rankings" },
  );
  return { rankings: data ?? NO_RANKINGS, loading, error, refetch };
};

export const useHaterRankings2 = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "hater-rankings-2",
    (signal) => apiService.getHaterRankings2(signal),
    { failed: "Failed to load hater rankings" },
  );
  return { rankings: data ?? NO_RANKINGS_2, loading, error, refetch };
};
