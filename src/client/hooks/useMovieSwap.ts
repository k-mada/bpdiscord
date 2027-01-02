import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

// Bidirectional movie swap for two users — films each rated that the other hasn't
// seen. No-ops until both usernames are set and distinct.
export const useMovieSwap = (userA: string | null, userB: string | null) =>
  useFetchResource(
    userA && userB && userA !== userB ? `${userA}|${userB}` : null,
    (signal) => apiService.getMovieSwap(userA!, userB!, signal),
    { failed: "Failed to load movie swap" },
  );
