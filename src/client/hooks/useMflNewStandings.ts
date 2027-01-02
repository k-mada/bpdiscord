import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

export const useMflNewStandings = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "mfl-new-standings",
    (signal) => apiService.getMflNewStandings(signal),
    { failed: "Failed to load standings" },
  );
  return { data, loading, error, refetch };
};
