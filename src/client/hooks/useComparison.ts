import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

const NO_USERS: Array<{ username: string; displayName?: string }> = [];

export const useComparison = () => {
  const { data, loading, error, refetch } = useFetchResource(
    "film-users",
    (signal) => apiService.getFilmUsers(signal),
    { failed: "Failed to load users" },
  );
  return { usernames: data ?? NO_USERS, loading, error, refetch };
};
