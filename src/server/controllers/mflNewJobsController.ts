import { Request, Response } from "express";
import { desc, eq } from "drizzle-orm";

import { db } from "../db";
import { mflvJobs } from "../db/schema";
import {
  type InsertResult,
  callWorker,
  cancelJob,
  getJob,
  getWorkerConfig,
  insertRunningJob,
  markJobFailed,
} from "./jobHelpers";

export type MflvJobKind = "vulture_snapshot" | "vulture_wayback";
export type MflvJobRow = typeof mflvJobs.$inferSelect;

export const MFLV_JOB_KINDS: readonly MflvJobKind[] = ["vulture_snapshot", "vulture_wayback"];

export const isMflvJobKind = (value: string): value is MflvJobKind =>
  (MFLV_JOB_KINDS as readonly string[]).includes(value);

export async function startMflvJob(
  kind: MflvJobKind,
  trigger: "schedule" | "admin",
  startedBy: string | null,
): Promise<{ status: 202 | 409 | 500 | 502; body: unknown }> {
  const workerConfig = getWorkerConfig();
  if (!workerConfig) {
    console.error("startMflvJob: WORKER_URL or WORKER_SHARED_SECRET not configured");
    return { status: 500, body: { error: "Worker not configured" } };
  }

  let insertResult: InsertResult;
  try {
    insertResult = await insertRunningJob("mflv_jobs", { kind, trigger, startedBy });
  } catch (e) {
    console.error("startMflvJob: insert failed", e);
    return { status: 500, body: { error: "Failed to create snapshot job" } };
  }

  if (!insertResult.ok) {
    return {
      status: 409,
      body: {
        error: "Another snapshot job is already running",
        data: { existing_job_id: insertResult.conflictWithJobId },
      },
    };
  }

  const jobId = insertResult.jobId;
  try {
    await callWorker(workerConfig, "/mfl/vulture-snapshot", {
      job_id: jobId,
      source: kind === "vulture_wayback" ? "wayback" : "live",
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`startMflvJob: worker handoff failed for ${jobId}: ${message}`);
    try {
      await markJobFailed("mflv_jobs", jobId, `worker handoff failed: ${message}`);
    } catch (rollbackErr) {
      console.error("startMflvJob: rollback also failed", rollbackErr);
    }
    return {
      status: 502,
      body: { error: "Worker unreachable; job rolled back", details: message },
    };
  }

  return { status: 202, body: { data: { job_id: jobId } } };
}

export async function dbLatestMflvJobs(): Promise<Record<MflvJobKind, MflvJobRow | null>> {
  const latest = async (kind: MflvJobKind) => {
    const [row] = await db
      .select()
      .from(mflvJobs)
      .where(eq(mflvJobs.kind, kind))
      .orderBy(desc(mflvJobs.startedAt))
      .limit(1);
    return row ?? null;
  };
  const [snapshot, wayback] = await Promise.all([
    latest("vulture_snapshot"),
    latest("vulture_wayback"),
  ]);
  return { vulture_snapshot: snapshot, vulture_wayback: wayback };
}

export async function scheduleVultureSnapshot(_req: Request, res: Response): Promise<void> {
  const { status, body } = await startMflvJob("vulture_snapshot", "schedule", null);
  if (status === 409) {
    res.status(200).json({ data: { skipped: "already_running" } });
    return;
  }
  res.status(status).json(body);
}

export async function triggerMflvJob(req: Request, res: Response): Promise<void> {
  const kind = req.params.kind;
  if (!kind || !isMflvJobKind(kind)) {
    res.status(400).json({ error: "Unknown job kind" });
    return;
  }
  const startedBy = req.user?.id;
  if (!startedBy) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const { status, body } = await startMflvJob(kind, "admin", startedBy);
  res.status(status).json(body);
}

export async function listLatestMflvJobs(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ data: await dbLatestMflvJobs() });
  } catch (e) {
    console.error("listLatestMflvJobs failed", e);
    res.status(500).json({ error: "Failed to load snapshot jobs" });
  }
}

export async function getMflvJob(req: Request, res: Response): Promise<void> {
  const job = await getJob("mflv_jobs", req.params.id as string);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }
  res.json({ data: job });
}

export async function cancelMflvJob(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  const outcome = await cancelJob("mflv_jobs", id);
  if (outcome === "cancelled") {
    res.json({ data: { id, status: "cancelled" } });
    return;
  }
  if (outcome === "not_running") {
    res.status(409).json({ error: "Job is not running and cannot be cancelled" });
    return;
  }
  res.status(404).json({ error: "Job not found" });
}
