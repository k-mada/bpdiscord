import { useState, useEffect, useCallback } from "react";
import { ApiError } from "../lib/apiError";
import type { ApiResponse } from "../../shared/types";

interface DetailOptions<T> {
  /** False skips the request and reports `notFound`. */
  valid: boolean;
  fetch: (signal: AbortSignal) => Promise<ApiResponse<T>>;
  notFound: string;
  failed: string;
}

/** One MFL resource keyed by `key` (a detail record or a list); a 404 reports `notFound`. */
export const useMflNewDetail = <T>(
  key: string,
  { valid, fetch, notFound, failed }: DetailOptions<T>,
) => {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!valid) {
      setError(notFound);
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchDetail() {
      try {
        const response = await fetch(ac.signal);
        setData(response.data ?? null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(e instanceof ApiError && e.status === 404 ? notFound : failed);
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }

    fetchDetail();

    return () => ac.abort();
    // `key` identifies the request; `fetch` is a fresh closure each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloadKey]);

  const refetch = useCallback(() => setReloadKey((k) => k + 1), []);

  return { data, loading, error, refetch };
};
