import { useState, useEffect, useCallback } from "react";
import { ApiError, isAbortError } from "../lib/apiError";
import type { ApiResponse } from "../../shared/types";

export interface FetchResourceOptions {
  /** Message for a failed request, or a function of the thrown error. */
  failed: string | ((error: unknown) => string);
  /** Message for a 404, and for `valid: false`. Defaults to `failed`. */
  notFound?: string;
  /** False skips the request and reports not found. */
  valid?: boolean;
  /** A 2xx without `data` counts as failed (controllers that answer 200 `{ success: false }`). */
  requireData?: boolean;
  /** Keep the previous key's data on screen while the next key loads. */
  keepPrevious?: boolean;
}

type ResourceState<T> = {
  key: string | null;
  data: T | null;
  error: string | null;
  notFound: boolean;
  loading: boolean;
};

/**
 * One API resource identified by `key`; a `null` key skips the request.
 * The request is aborted when the key changes or the component unmounts, and
 * state carries its key, so a render never shows another key's result.
 */
export const useFetchResource = <T>(
  key: string | null,
  fetch: (signal: AbortSignal) => Promise<ApiResponse<T>>,
  {
    failed,
    notFound,
    valid = true,
    requireData = false,
    keepPrevious = false,
  }: FetchResourceOptions,
) => {
  const [state, setState] = useState<ResourceState<T>>({
    key: null,
    data: null,
    error: null,
    notFound: false,
    loading: false,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const active = valid && key !== null;

  useEffect(() => {
    if (!active) return;
    const ac = new AbortController();
    // A new key already renders as loading; only a same-key refetch needs a write.
    setState((s) =>
      s.key === key ? { ...s, error: null, notFound: false, loading: true } : s,
    );

    async function fetchResource() {
      try {
        const response = await fetch(ac.signal);
        if (requireData && response.data == null) {
          throw new Error(response.error ?? "Request failed");
        }
        setState({
          key,
          data: response.data ?? null,
          error: null,
          notFound: false,
          loading: false,
        });
      } catch (e) {
        if (isAbortError(e)) return;
        const is404 = e instanceof ApiError && e.status === 404;
        const error = (is404 && notFound) || messageFor(failed, e);
        setState((s) => ({
          key,
          data: s.key === key || keepPrevious ? s.data : null,
          error,
          notFound: is404,
          loading: false,
        }));
      }
    }

    fetchResource();

    return () => ac.abort();
    // `key` identifies the request; `fetch` and the options are fresh each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, reloadKey]);

  const refetch = useCallback(() => setReloadKey((k) => k + 1), []);

  if (!valid) {
    const error = notFound ?? messageFor(failed, null);
    return { data: null, loading: false, error, notFound: true, refetch };
  }
  if (key === null) {
    return { data: null, loading: false, error: null, notFound: false, refetch };
  }
  if (state.key !== key) {
    const data = keepPrevious ? state.data : null;
    return { data, loading: true, error: null, notFound: false, refetch };
  }
  const { data, loading, error, notFound: missing } = state;
  return { data, loading, error, notFound: missing, refetch };
};

const messageFor = (failed: FetchResourceOptions["failed"], error: unknown) =>
  typeof failed === "function" ? failed(error) : failed;
