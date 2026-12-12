import { apiService } from "../services/api";
import { FILM_SLUG_PATTERN } from "../../shared/utilities";
import { useMflNewDetail } from "./useMflNewDetail";

export const useMflNewFilm = (filmSlug: string) =>
  useMflNewDetail(filmSlug, {
    valid: FILM_SLUG_PATTERN.test(filmSlug),
    fetch: (signal) => apiService.getMflNewFilm(filmSlug, signal),
    notFound: "Film not found.",
    failed: "Failed to load film",
  });
