import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

export const useFilmDetail = (
  filmSlug: string | null,
  includeNonDiscord = false,
) => {
  const { data, loading, error, notFound } = useFetchResource(
    filmSlug ? `${filmSlug}|${includeNonDiscord}` : null,
    (signal) =>
      apiService.getFilmDetail(filmSlug!, { includeNonDiscord }, signal),
    { failed: "Failed to load film", requireData: true },
  );
  return { data, loading, error: notFound ? null : error, notFound };
};
