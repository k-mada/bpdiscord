import { useState, useEffect, useCallback } from "react";
import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";
import type { MFLNewMemberRoster } from "../types";

export const useMflNewMember = (playerId: string) => {
  const [data, setData] = useState<MFLNewMemberRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!/^[1-9]\d*$/.test(playerId)) {
      setError("Member not found.");
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    async function fetchMember() {
      try {
        const response = await apiService.getMflNewMember(Number(playerId), ac.signal);
        setData(response.data ?? null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(
          e instanceof ApiError && e.status === 404
            ? "Member not found."
            : "Failed to load member",
        );
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }

    fetchMember();

    return () => ac.abort();
  }, [playerId, reloadKey]);

  const refetch = useCallback(() => setReloadKey((key) => key + 1), []);

  return { data, loading, error, refetch };
};
