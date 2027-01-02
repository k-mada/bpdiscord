import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

/** The card is optional: while loading or after a failure there is no pace, so it stays hidden. */
export const useDiaryPace = (username: string) =>
  useFetchResource(
    username,
    (signal) => apiService.getDiaryPace(username, signal),
    { failed: "Failed to load diary pace" },
  ).data;
