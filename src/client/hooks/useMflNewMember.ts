import { apiService } from "../services/api";
import { useMflNewDetail } from "./useMflNewDetail";

export const useMflNewMember = (playerId: string) =>
  useMflNewDetail(playerId, {
    valid: /^[1-9]\d*$/.test(playerId),
    fetch: (signal) => apiService.getMflNewMember(Number(playerId), signal),
    notFound: "Member not found.",
    failed: "Failed to load member",
  });
