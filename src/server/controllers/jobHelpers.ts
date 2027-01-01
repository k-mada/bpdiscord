/**
 * Shared DB + worker-handoff helpers for refresh_jobs, user_scrape_jobs and
 * mflv_jobs.
 *
 * The three tables drive structurally identical orchestrator pipelines (bulk
 * Hater Rankings refresh, per-user /fetcher refresh, MFL vulture snapshots).
 * Keeping the helpers in one place means single-flight detection, conflict
 * resolution, cancel semantics, and worker-handoff retry behavior live
 * exactly once — any bug fix to (say) the 23505 classification automatically
 * applies to every flow.
 *
 * The exported functions take a JobTable discriminator and dispatch to the
 * right Drizzle table at runtime. The `any` casts inside are unavoidable —
 * Drizzle's pgTable types are nominally distinct per table, and the helpers
 * are inherently polymorphic. The thin per-table wrappers in
 * refreshJobController.ts and userScrapeJobController.ts re-impose the
 * typed public API.
 */

import { type SQL, and, eq, lt, sql } from "drizzle-orm";

import { db } from "../db";
import { mflvJobs, refreshJobs, userScrapeJobs } from "../db/schema";
import { isUniqueViolation } from "../db/utils";

export type JobTable = "refresh_jobs" | "user_scrape_jobs" | "mflv_jobs";

const TABLE_BY_NAME = {
  refresh_jobs: refreshJobs,
  user_scrape_jobs: userScrapeJobs,
  mflv_jobs: mflvJobs,
} as const;

// Running-row partial unique index names from the migrations; a 23505 on
// one of them means the job slot is taken.
const RUNNING_INDEXES: Record<JobTable, readonly string[]> = {
  refresh_jobs: ["refresh_jobs_one_running"],
  user_scrape_jobs: ["user_scrape_jobs_one_running_per_user"],
  mflv_jobs: ["mflv_jobs_one_running_snapshot", "mflv_jobs_one_running_box_office"],
};

// Scopes the conflicting-row lookup: user_scrape_jobs per username, mflv_jobs per kind.
const CONFLICT_FILTER_COLUMNS: Record<JobTable, readonly string[]> = {
  refresh_jobs: [],
  user_scrape_jobs: ["lbusername"],
  mflv_jobs: ["kind"],
};

/**
 * A running row whose `updated_at` is older than this is treated as a dead
 * worker: the process that owned the job exited without a terminal write.
 * The worker writes on every item; the slowest normal item (one large
 * profile's user scrape, plus block retries) stays under ~6 minutes.
 */
export const STALE_RUNNING_MS: Record<JobTable, number> = {
  refresh_jobs: 15 * 60 * 1000,
  user_scrape_jobs: 15 * 60 * 1000,
  mflv_jobs: 30 * 60 * 1000,
};

export const STALE_JOB_MESSAGE = "stale: worker stopped reporting";

export type InsertResult =
  | { ok: true; jobId: string }
  | { ok: false; conflictWithJobId: string };

export type CancelOutcome = "cancelled" | "not_running" | "not_found";

export interface WorkerConfig {
  url: string;
  sharedSecret: string;
}

const WORKER_FETCH_TIMEOUT_MS = 10_000;

/**
 * Insert a fresh job row in 'running' state. On the partial unique index
 * violation (23505), returns the existing running row's id instead so the
 * caller can surface it as a 409 with a resumable job_id.
 *
 * A stale holder (see STALE_RUNNING_MS) is failed; the insert is then retried once.
 *
 * `fields` is merged with `{status: 'running'}` and inserted. For
 * user_scrape_jobs it MUST include `lbusername`; for refresh_jobs it
 * doesn't need to.
 */
export async function insertRunningJob(
  table: JobTable,
  fields: Record<string, unknown>,
): Promise<InsertResult> {
  const result = await tryInsertRunningJob(table, fields);
  if (result.ok) return result;
  if (await failIfStale(table, result.conflictWithJobId)) {
    console.warn(`insertRunningJob: failed stale running ${table} row ${result.conflictWithJobId}`);
  }
  // Retry even when this call failed nothing: a concurrent start may have failed the holder.
  return tryInsertRunningJob(table, fields);
}

async function tryInsertRunningJob(
  table: JobTable,
  fields: Record<string, unknown>,
): Promise<InsertResult> {
  const tableRef = TABLE_BY_NAME[table];
  try {
    const inserted = await db
      // Drizzle's union of the two tables doesn't narrow at runtime dispatch.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .insert(tableRef as any)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .values({ status: "running", ...fields } as any)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .returning({ id: (tableRef as any).id });
    const row = inserted[0];
    if (!row) throw new Error("INSERT ... RETURNING produced no rows");
    return { ok: true, jobId: row.id };
  } catch (e: unknown) {
    if (!isUniqueViolationOnRunningIndex(e, table)) throw e;

    // Find the row holding the lock so the caller can return it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = tableRef as any;
    const filters = [eq(t.status, "running")];
    for (const col of CONFLICT_FILTER_COLUMNS[table]) {
      filters.push(eq(t[col], fields[col]));
    }
    const existing = await db
      .select({ id: t.id })
      .from(t)
      .where(and(...filters))
      .limit(1);
    const existingRow = existing[0];
    if (!existingRow) throw e; // unique violation but no row found — shouldn't happen
    return { ok: false, conflictWithJobId: existingRow.id };
  }
}

/**
 * Read a job. Optional `startedBy` enforces own-only access — pass
 * req.user.id so callers respect per-user scope. A row that exists but
 * belongs to another user is returned as null (don't leak existence).
 * A stale running row is failed first, so a poller sees a terminal status.
 */
export async function getJob(
  table: JobTable,
  jobId: string,
  startedBy?: string,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = TABLE_BY_NAME[table] as any;
  const where = startedBy !== undefined
    ? and(eq(t.id, jobId), eq(t.startedBy, startedBy))
    : eq(t.id, jobId);
  const [row] = await db.select().from(t).where(where).limit(1);
  if (!row) return null;
  if (row.status !== "running" || row.updatedAt >= staleCutoff(table)) return row;
  return (await failIfStale(table, jobId)) ?? row;
}

const staleCutoff = (table: JobTable) => new Date(Date.now() - STALE_RUNNING_MS[table]);

/** Fail the row if it is still running and past the stale threshold; returns the failed row. */
async function failIfStale(table: JobTable, jobId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = TABLE_BY_NAME[table] as any;
  return failRunningJob(table, jobId, STALE_JOB_MESSAGE, lt(t.updatedAt, staleCutoff(table)));
}

/**
 * Cancel a running job. The WHERE clause guards on status so completed/failed
 * jobs aren't reopened, and, when `startedBy` is given, on started_by so one
 * user can't cancel another's job. Omit `startedBy` only for admin cancels of
 * rows with no owner (scheduled runs). Distinguishes 'no such job for you'
 * from 'exists but not running' so the API can return clear status codes.
 */
export async function cancelJob(
  table: JobTable,
  jobId: string,
  startedBy?: string,
): Promise<CancelOutcome> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = TABLE_BY_NAME[table] as any;
  const updated = await db
    .update(t)
    .set({ status: "cancelled", finishedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(t.id, jobId),
        eq(t.status, "running"),
        startedBy !== undefined ? eq(t.startedBy, startedBy) : undefined,
      ),
    )
    .returning({ id: t.id });
  if (updated.length > 0) return "cancelled";

  const exists = await getJob(table, jobId, startedBy);
  return exists ? "not_running" : "not_found";
}

/**
 * Roll back a row we just inserted if the worker handoff failed. Only
 * touches 'running' rows so we never clobber a worker that raced ahead
 * (it'd be writing 'completed'/'failed' itself). Appends a synthetic error
 * entry so the UI can show what went wrong.
 */
export async function markJobFailed(
  table: JobTable,
  jobId: string,
  message: string,
): Promise<void> {
  await failRunningJob(table, jobId, message);
}

async function failRunningJob(
  table: JobTable,
  jobId: string,
  message: string,
  extraCondition?: SQL,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = TABLE_BY_NAME[table] as any;
  const errorEntry = {
    phase: "trigger",
    item: null,
    error: message,
    at: new Date().toISOString(),
  };
  const [failed] = await db
    .update(t)
    .set({
      status: "failed",
      finishedAt: new Date(),
      updatedAt: new Date(),
      errors: sql`COALESCE(${t.errors}, '[]'::jsonb) || ${JSON.stringify([errorEntry])}::jsonb`,
    })
    .where(and(eq(t.id, jobId), eq(t.status, "running"), extraCondition))
    .returning();
  return failed ?? null;
}

/**
 * Read worker config from env. Returns null if either var is missing so
 * the caller can fail fast BEFORE inserting a row.
 */
export function getWorkerConfig(): WorkerConfig | null {
  const url = process.env.WORKER_URL;
  const sharedSecret = process.env.WORKER_SHARED_SECRET;
  if (!url || !sharedSecret) return null;
  return { url, sharedSecret };
}

export type WorkerEndpoint =
  | "/start"
  | "/scrape-user"
  | "/refresh-user"
  | "/mfl/vulture-snapshot"
  | "/mfl/box-office";

/**
 * POST to the moviemaestro worker and return its parsed JSON body. Times out
 * after `timeoutMs` (default WORKER_FETCH_TIMEOUT_MS); on any non-2xx, throws.
 * `/refresh-user` runs the RSS fetch+parse+upsert synchronously worker-side, so
 * it passes a longer timeout than the fire-and-forget job handoffs.
 */
export async function callWorkerJson<T>(
  config: WorkerConfig,
  endpoint: WorkerEndpoint,
  body: Record<string, unknown>,
  timeoutMs: number = WORKER_FETCH_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.url}${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.sharedSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `worker ${endpoint} returned ${res.status}: ${text.slice(0, 200)}`,
      );
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fire-and-forget POST to the worker. Throws on non-2xx so the caller can roll
 * back the row via markJobFailed. Discards the body; use callWorkerJson when
 * the response is needed.
 */
export async function callWorker(
  config: WorkerConfig,
  endpoint: WorkerEndpoint,
  body: Record<string, unknown>,
): Promise<void> {
  await callWorkerJson(config, endpoint, body);
}

function isUniqueViolationOnRunningIndex(e: unknown, table: JobTable): boolean {
  return RUNNING_INDEXES[table].some((name) => isUniqueViolation(e, name));
}
