import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

// No-ops until both usernames are set and distinct.
export const useMoviesInCommon = (
  user1: string | null,
  user2: string | null,
) =>
  useFetchResource(
    user1 && user2 && user1 !== user2 ? `${user1}|${user2}` : null,
    (signal) => apiService.getMoviesInCommon(user1!, user2!, signal),
    { failed: "Failed to load movies in common" },
  );
