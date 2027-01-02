import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

/**
 * One member's `/complete` payload, refetched only when `username` changes.
 * Pass `null` to skip the request.
 */
export const useFilmUserComplete = (username: string | null) =>
  useFetchResource(
    username,
    (signal) => apiService.getFilmUserComplete(username!, signal),
    {
      failed: (e) =>
        e instanceof Error ? e.message : "Failed to load user ratings",
    },
  );
