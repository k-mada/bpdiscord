import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

export const useCompatibilityExtremes = (username: string | null) =>
  useFetchResource(
    username,
    (signal) => apiService.getCompatibilityExtremes(username!, signal),
    { failed: "Failed to load compatibility extremes" },
  );
