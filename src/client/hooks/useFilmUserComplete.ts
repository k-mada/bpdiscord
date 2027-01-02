import { useState, useEffect } from "react";
import { apiService } from "../services/api";
import type { FilmUserComplete } from "../types";

type Result = { data: FilmUserComplete | null; error: string | null };

/**
 * One member's `/complete` payload, refetched only when `username` changes.
 * Pass `null` to skip the request.
 */
export const useFilmUserComplete = (username: string | null) => {
  const [settled, setSettled] = useState<{
    key: string;
    result: Result;
  } | null>(null);

  useEffect(() => {
    if (!username) return;

    const ac = new AbortController();

    async function fetchUser() {
      let result: Result;
      try {
        const response = await apiService.getFilmUserComplete(
          username!,
          ac.signal,
        );
        result = { data: response.data ?? null, error: null };
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        result = {
          data: null,
          error: e instanceof Error ? e.message : "Failed to load user ratings",
        };
      }
      if (!ac.signal.aborted) setSettled({ key: username!, result });
    }

    fetchUser();

    return () => ac.abort();
  }, [username]);

  const current = settled?.key === username ? settled.result : null;

  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: username !== null && current === null,
  };
};
