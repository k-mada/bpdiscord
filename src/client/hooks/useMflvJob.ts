import { apiService } from "../services/api";
import { ApiError } from "../lib/apiError";
import type { MflvJob, MflvJobKind } from "../types";
import { useAuth } from "../contexts/AuthContext";
import { useJob } from "./useJob";

/**
 * Snapshot jobs are single-flight across both kinds, so a 409 means another
 * job holds the slot; trigger() then resolves to that job's id and useJob
 * polls it instead.
 */
export const useMflvJob = (kind: MflvJobKind) => {
  const { token } = useAuth();
  return useJob<MflvJob, void>({
    trigger: async () => {
      if (!token) throw new Error("Not authenticated");
      try {
        const res = await apiService.triggerMflvJob(kind, token);
        const jobId = res.data?.job_id;
        if (!jobId) throw new Error("Server did not return a job id");
        return jobId;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        const latest = await apiService.getLatestMflvJobs(token);
        const running = Object.values(latest.data ?? {}).find(
          (job) => job?.status === "running",
        );
        if (!running) throw e;
        return running.id;
      }
    },
    poll: async (jobId) => {
      if (!token) throw new Error("Not authenticated");
      const res = await apiService.getMflvJob(jobId, token);
      return res.data ?? null;
    },
    cancel: async (jobId) => {
      if (!token) throw new Error("Not authenticated");
      await apiService.cancelMflvJob(jobId, token);
    },
    storageKey: `mflv-job-${kind}`,
    placeholder: (jobId) => {
      const now = new Date().toISOString();
      return {
        id: jobId,
        kind,
        trigger: "admin",
        status: "running",
        startedAt: now,
        finishedAt: null,
        startedBy: "",
        phase: null,
        progress: {},
        errors: [],
        logTail: "",
        updatedAt: now,
      };
    },
  });
};
