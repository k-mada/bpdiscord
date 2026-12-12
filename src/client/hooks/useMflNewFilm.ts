import { useState, useEffect, useCallback } from "react";
import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";
import { FILM_SLUG_PATTERN } from "../../shared/utilities";
import type { MFLNewFilmDetail } from "../types";

export const useMflNewFilm = (filmSlug: string) => {
  const [data, setData] = useState<MFLNewFilmDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!FILM_SLUG_PATTERN.test(filmSlug)) {
      setError("Film not found.");
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchFilm() {
      try {
        const response = await apiService.getMflNewFilm(filmSlug, ac.signal);
        setData(response.data ?? null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(
          e instanceof ApiError && e.status === 404 ? "Film not found." : "Failed to load film",
        );
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }

    fetchFilm();

    return () => ac.abort();
  }, [filmSlug, reloadKey]);

  const refetch = useCallback(() => setReloadKey((key) => key + 1), []);

  return { data, loading, error, refetch };
};
