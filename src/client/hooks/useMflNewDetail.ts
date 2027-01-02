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

type DetailState<T> = {
  key: string;
  data: T | null;
  error: string | null;
  loading: boolean;
};

/** One MFL resource keyed by `key` (a detail record or a list); a 404 reports `notFound`. */
export const useMflNewDetail = <T>(
  key: string,
  { valid, fetch, notFound, failed }: DetailOptions<T>,
) => {
  // State carries its key, so a render for a new key never shows the old key's result.
  const [state, setState] = useState<DetailState<T>>({
    key,
    data: null,
    error: null,
    loading: true,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!valid) return;
    const ac = new AbortController();
    setState((s) => ({
      key,
      data: s.key === key ? s.data : null,
      error: null,
      loading: true,
    }));

    async function fetchDetail() {
      try {
        const response = await fetch(ac.signal);
        setState({ key, data: response.data ?? null, error: null, loading: false });
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const error = e instanceof ApiError && e.status === 404 ? notFound : failed;
        setState((s) => ({
          key,
          data: s.key === key ? s.data : null,
          error,
          loading: false,
        }));
      }
    }

    fetchDetail();

    return () => ac.abort();
    // `key` identifies the request; `fetch` is a fresh closure each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloadKey]);

  const refetch = useCallback(() => setReloadKey((k) => k + 1), []);

  if (!valid) return { data: null, loading: false, error: notFound, refetch };
  if (state.key !== key) return { data: null, loading: true, error: null, refetch };
  return { data: state.data, loading: state.loading, error: state.error, refetch };
};
