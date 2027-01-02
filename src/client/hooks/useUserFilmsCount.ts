import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

export const useUserFilmsCount = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "user-films-count",
    (signal) => apiService.getUserFilmsCount(signal),
    { failed: "Failed to load user films count" },
  );
  return { data: data ?? 0, loading, error, refetch };
};
