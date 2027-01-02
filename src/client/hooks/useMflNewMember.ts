import { apiService } from "../services/api";
import { useFetchResource } from "./useFetchResource";

export const useMflNewMember = (playerId: string) =>
  useFetchResource(
    playerId,
    (signal) => apiService.getMflNewMember(Number(playerId), signal),
    {
      valid: /^[1-9]\d*$/.test(playerId),
      notFound: "Member not found.",
      failed: "Failed to load member",
    },
  );
