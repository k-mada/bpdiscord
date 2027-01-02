import { apiService } from "../services/api";
import type { AwardShow } from "../types";
import { useFetchResource } from "./useFetchResource";

const NO_SHOWS: AwardShow[] = [];

export const useAwardShows = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "award-shows",
    (signal) => apiService.getAwardShows(signal),
    { failed: "Failed to load award shows" },
  );

  const createAwardShow = async (
    show: { name: string; slug: string; description?: string },
    token: string,
  ): Promise<AwardShow | undefined> => {
    const response = await apiService.createAwardShow(show, token);
    refetch();
    return response.data;
  };

  return { awardShows: data ?? NO_SHOWS, loading, error, refetch, createAwardShow };
};
