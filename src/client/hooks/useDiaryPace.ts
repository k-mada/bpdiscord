import { useState, useEffect } from "react";
import { apiService } from "../services/api";
import type { DiaryPace } from "../types";

export const useDiaryPace = (username: string) => {
  const [pace, setPace] = useState<DiaryPace | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setPace(null);

    async function fetchPace() {
      try {
        const response = await apiService.getDiaryPace(username, ac.signal);
        if (!ac.signal.aborted) setPace(response.data ?? null);
      } catch {
        // The card is optional: a failed request leaves it hidden.
      }
    }

    fetchPace();

    return () => ac.abort();
  }, [username]);

  return pace;
};
