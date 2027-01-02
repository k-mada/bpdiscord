import { apiService } from "../services/api";
import { FILM_SLUG_PATTERN } from "../../shared/utilities";
import { useFetchResource } from "./useFetchResource";

export const useMflNewFilm = (filmSlug: string) =>
  useFetchResource(
    filmSlug,
    (signal) => apiService.getMflNewFilm(filmSlug, signal),
    {
      valid: FILM_SLUG_PATTERN.test(filmSlug),
      notFound: "Film not found.",
      failed: "Failed to load film",
    },
  );
