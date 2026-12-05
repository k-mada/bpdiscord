import { useState, useEffect, useCallback } from "react";
import { apiService } from "../services/api";
import type { MflNewStandings } from "../types";

export const useMflNewStandings = () => {
  const [data, setData] = useState<MflNewStandings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchStandings() {
      try {
        const response = await apiService.getMflNewStandings(ac.signal);
        setData(response.data ?? null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError("Failed to load standings");
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }

    fetchStandings();

    return () => ac.abort();
  }, [reloadKey]);

  const refetch = useCallback(() => setReloadKey((key) => key + 1), []);

  return { data, loading, error, refetch };
};
