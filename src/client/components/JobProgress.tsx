import Card from "./Card";
import { useEffect, useState } from "react";

import {
  LETTERBOXD_BLOCKED_REASON,
  type RefreshJob,
  type RefreshJobPhase,
  type RefreshJobStatus,
} from "../types";

type PhaseList = ReadonlyArray<{ key: RefreshJobPhase; label: string }>;

/** The bulk refresh's phases, in the order moviemaestro runs them. */
export const REFRESH_PHASES: PhaseList = [
  { key: "user_scrape", label: "User film scrape" },
  { key: "diary_sync", label: "Diary sync" },
  { key: "missing_films", label: "Find missing films" },
  { key: "film_ratings", label: "Letterboxd ratings" },
  { key: "release_years", label: "Release years" },
  { key: "tmdb_enrich", label: "TMDB details" },
];

/** A per-user scrape: the refresh without the diary and TMDB phases. */
export const USER_SCRAPE_PHASES: PhaseList = REFRESH_PHASES.filter((p) =>
  ["user_scrape", "missing_films", "film_ratings"].includes(p.key),
);

const count = (n: number | undefined) => (n ?? 0).toLocaleString();

type PhaseRowStatus = "pending" | "running" | "done" | "failed" | "cancelled" | "not_run";

// The worker may be mid-item (a long scrape or TMDB batch) this long without writing.
const QUIET_WARNING_MS = 2 * 60 * 1000;

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function formatAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`;
}

// Own component so the 1s tick re-renders only this node, not the sibling log
// tail and errors panel. The 2s poll loop alone would stutter the clock.
export function Elapsed({
  job,
}: {
  job: Pick<RefreshJob, "startedAt" | "finishedAt" | "status">;
}) {
  const start = new Date(job.startedAt).getTime();
  const running = job.status === "running";
  const now = useNow(running);

  const end = running
    ? now
    : job.finishedAt
      ? new Date(job.finishedAt).getTime()
      : start;
  return <>{formatDuration(end - start)}</>;
}

function ProgressBar({
  processed,
  total,
  label,
}: {
  processed: number;
  total: number;
  label: string;
}) {
  const hasTotal = total > 0;
  const value = Math.max(0, hasTotal ? Math.min(processed, total) : processed);
  const pct = hasTotal ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={hasTotal ? total : undefined}
        aria-valuenow={hasTotal ? value : undefined}
        aria-label={`${label}: ${value} of ${total}`}
        className="h-2 w-full overflow-hidden rounded-full bg-letterboxd-bg-primary"
      >
        <div
          className="h-full rounded-full bg-letterboxd-accent transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="text-letterboxd-text-secondary">
        {value.toLocaleString()} / {total.toLocaleString()} {label}
      </div>
    </div>
  );
}

/** When the worker last wrote the row, and a warning once it has been quiet too long. */
function LastUpdate({ updatedAt }: { updatedAt: string }) {
  const quietMs = useNow(true) - new Date(updatedAt).getTime();
  return (
    <>
      <dt className="text-letterboxd-text-secondary">Last update</dt>
      <dd className="tabular-nums">
        {formatAgo(quietMs)}
        {quietMs > QUIET_WARNING_MS && (
          <span role="alert" className="block text-letterboxd-warning">
            No update from the worker for {formatAgo(quietMs).replace(" ago", "")}. It may be
            on a slow item; the server fails a job after 15 minutes without one.
          </span>
        )}
      </dd>
    </>
  );
}

/** The phase a failed or cancelled job stopped in: the last one it reached, as phases run in order. */
function stoppedPhase(job: RefreshJob, phases: PhaseList): RefreshJobPhase | null {
  if (job.status !== "failed" && job.status !== "cancelled") return null;
  const reached = phases.filter((p) => job.progress[p.key] !== undefined);
  return (reached.at(-1) ?? phases[0])?.key ?? null;
}

function phaseRowStatus(
  job: RefreshJob,
  phases: PhaseList,
  phase: RefreshJobPhase,
): PhaseRowStatus {
  // Status and phase are separate worker-side writes, so on cancel/complete
  // there's a window where status is terminal but phase is stale.
  if (job.status === "running" && job.phase === phase) return "running";
  const stopped = stoppedPhase(job, phases);
  if (stopped === phase) return job.status as "failed" | "cancelled";
  if (stopped && phases.findIndex((p) => p.key === phase) > phases.findIndex((p) => p.key === stopped)) {
    return "not_run";
  }
  if (job.progress[phase] !== undefined) return "done";
  return "pending";
}

// Background and text must stay on one line per entry: palette.contrast.test.ts
// discovers overlay pairings by scanning line by line.
const TONE = {
  info: "bg-letterboxd-info-surface/20 text-letterboxd-info",
  success: "bg-letterboxd-success-surface/20 text-letterboxd-success",
  warning: "bg-letterboxd-warning-surface/20 text-letterboxd-warning",
  error: "bg-letterboxd-error-surface/20 text-letterboxd-error",
  neutral: "bg-letterboxd-bg-secondary text-letterboxd-text-secondary",
} as const;

export function statusBadge(status: RefreshJobStatus): {
  text: string;
  cls: string;
} {
  switch (status) {
    case "running":
      return { text: "Running", cls: TONE.info };
    case "completed":
      return { text: "Completed", cls: TONE.success };
    case "cancelled":
      return { text: "Cancelled", cls: TONE.warning };
    case "failed":
      return { text: "Failed", cls: TONE.error };
    default:
      return { text: status, cls: TONE.neutral };
  }
}

// A 'failed' job whose errors carry the worker's transient-block tag. Rendered
// distinctly from a real failure: it's retry-worthy, not broken.
function isLetterboxdBlocked(job: RefreshJob): boolean {
  return (
    job.status === "failed" &&
    job.errors.some((e) => e.reason === LETTERBOXD_BLOCKED_REASON)
  );
}

function BlockedBanner() {
  return (
    <Card
      role="status"
      className="border-l-2 border-letterboxd-warning-surface/60 bg-letterboxd-warning-surface/20"
    >
      <p className="type-body-sm text-letterboxd-warning">
        <span className="type-strong">
          Letterboxd is temporarily blocking requests from the server.
        </span>{" "}
        This usually clears in a few minutes — try again shortly.
      </p>
    </Card>
  );
}

const STEP_STATUS_LABEL: Record<PhaseRowStatus, string> = {
  pending: "not started",
  running: "in progress",
  done: "completed",
  failed: "failed",
  cancelled: "cancelled",
  not_run: "not run",
};

const isInactive = (status: PhaseRowStatus) => status === "pending" || status === "not_run";
const isStopped = (status: PhaseRowStatus) => status === "failed" || status === "cancelled";

function StepBadge({ status, step }: { status: PhaseRowStatus; step: number }) {
  const cls =
    status === "failed"
      ? TONE.error + " border-transparent"
      : status === "cancelled"
        ? TONE.warning + " border-transparent"
        : isInactive(status)
          ? "border-letterboxd-border-light text-letterboxd-text-secondary"
          : "bg-letterboxd-accent text-black border-transparent";
  return (
    <span
      aria-hidden
      className={
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border type-body-strong " +
        cls
      }
    >
      {status === "done" ? "✓" : isStopped(status) ? "✕" : step}
    </span>
  );
}

function StepBody({
  job,
  phase,
  status,
}: {
  job: RefreshJob;
  phase: RefreshJobPhase;
  status: PhaseRowStatus;
}) {
  if (job.progress[phase] === undefined) {
    return (
      <p className="mt-1 type-body-sm text-letterboxd-text-secondary">
        {status === "running" ? "Starting…" : status === "not_run" ? "Not run" : "Waiting for previous step"}
      </p>
    );
  }

  if (phase === "user_scrape" && job.progress.user_scrape) {
    const p = job.progress.user_scrape;
    return (
      <div className="mt-2 space-y-1 type-body-sm">
        <ProgressBar
          processed={p.processed ?? 0}
          total={p.total ?? 0}
          label="users"
        />
        {p.current && (
          <div className="text-letterboxd-text-secondary">
            Current user: {p.current}
          </div>
        )}
        {p.films_added !== undefined && (
          <div className="text-letterboxd-text-secondary">
            {p.films_added.toLocaleString()} films seen
          </div>
        )}
      </div>
    );
  }

  if (phase === "film_ratings" && job.progress.film_ratings) {
    const p = job.progress.film_ratings;
    return (
      <div className="mt-2 space-y-1 type-body-sm">
        <ProgressBar
          processed={p.processed ?? 0}
          total={p.total ?? 0}
          label="films"
        />
        {p.current && (
          <div className="text-letterboxd-text-secondary">
            Current film: {p.current}
          </div>
        )}
      </div>
    );
  }

  if (phase === "diary_sync" && job.progress.diary_sync) {
    const p = job.progress.diary_sync;
    return (
      <div className="mt-2 space-y-1 type-body-sm">
        <ProgressBar processed={p.processed} total={p.total} label="member-years" />
        {p.current && (
          <div className="text-letterboxd-text-secondary">
            Current: {p.current}
          </div>
        )}
        <div className="text-letterboxd-text-secondary">
          {count(p.entries)} entries, {count(p.deleted)} removed, {count(p.failed)} failed
        </div>
      </div>
    );
  }

  if (phase === "release_years" && job.progress.release_years) {
    return (
      <div className="mt-2 type-body-sm text-letterboxd-text-primary">
        {job.progress.release_years.filled.toLocaleString()} release years filled
      </div>
    );
  }

  if (phase === "tmdb_enrich" && job.progress.tmdb_enrich) {
    const p = job.progress.tmdb_enrich;
    if (p.step === "skipped") {
      return (
        <div className="mt-2 type-body-sm text-letterboxd-text-secondary">
          Skipped: the worker has no BPDISCORD_URL
        </div>
      );
    }
    return (
      <div className="mt-2 space-y-1 type-body-sm">
        <div className="text-letterboxd-text-primary">
          {count(p.processed)} films handled, {count(p.not_on_tmdb)} not on TMDB, {count(p.failed)} failed
        </div>
        {p.year && (
          <div className="text-letterboxd-text-secondary">
            {`${p.year}: ${p.step === "dates" ? "US dates" : (p.step ?? "starting")}`}
            {p.step && p.remaining != null && `, ${count(p.remaining)} left`}
          </div>
        )}
      </div>
    );
  }

  if (phase === "missing_films" && job.progress.missing_films) {
    return (
      <div className="mt-2 type-body-sm text-letterboxd-text-primary">
        {job.progress.missing_films.count.toLocaleString()} missing slugs
      </div>
    );
  }

  return null;
}

function StepRow({
  job,
  phases,
  phase,
  label,
  step,
}: {
  job: RefreshJob;
  phases: PhaseList;
  phase: RefreshJobPhase;
  label: string;
  step: number;
}) {
  const status = phaseRowStatus(job, phases, phase);
  const inactive = isInactive(status);
  return (
    <li className={"flex items-start gap-3" + (inactive ? " opacity-60" : "")}>
      <StepBadge status={status} step={step} />
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <h3 className="type-strong text-letterboxd-text-primary">
            {label}
            <span className="sr-only"> — {STEP_STATUS_LABEL[status]}</span>
          </h3>
          {status === "running" && (
            <span
              aria-hidden
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-letterboxd-info border-b-transparent"
            />
          )}
        </div>
        <StepBody job={job} phase={phase} status={status} />
        {isStopped(status) && (
          <p
            className={
              "mt-1 type-body-sm " +
              (status === "failed" ? "text-letterboxd-error" : "text-letterboxd-warning")
            }
          >
            Stopped here
          </p>
        )}
      </div>
    </li>
  );
}

function ErrorsPanel({ errors }: { errors: RefreshJob["errors"] }) {
  const [open, setOpen] = useState(false);
  if (errors.length === 0) return null;
  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left flex items-center justify-between"
      >
        <span className="type-strong text-letterboxd-error">
          Errors ({errors.length})
        </span>
        <span className="text-letterboxd-text-secondary">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open && (
        <ul className="mt-3 space-y-2 code-text">
          {errors.map((e, i) => (
            <li
              key={`${e.at}-${i}`}
              className="border-l-2 border-letterboxd-error-surface/60 pl-3"
            >
              <div className="text-letterboxd-text-secondary">{e.at}</div>
              <div className="text-letterboxd-text-primary">
                {e.phase}
                {e.item ? `/${e.item}` : ""}: {e.error}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/**
 * Renders the body of a refresh-job view: one "Current job" card holding the
 * status badge, timestamps + elapsed time, and the numbered `phases` steps;
 * followed by the collapsible errors panel and the log tail in their own cards.
 *
 * Used by both /dashboard/refresh-films (bulk Hater Rankings refresh) and
 * /fetcher (per-user scrape). UserScrapeJob extends RefreshJob, so the same
 * component types apply to both — UserScrapeJob's extra lbusername field is
 * surfaced by the page-specific header outside this component.
 */
const JobProgress = ({
  job,
  phases,
}: {
  job: RefreshJob;
  phases: PhaseList;
}) => {
  const blocked = isLetterboxdBlocked(job);
  const badge = blocked
    ? { text: "Blocked", cls: TONE.warning }
    : statusBadge(job.status);
  return (
    <>
      <Card className="space-y-5">
        <div>
          <div className="flex items-baseline justify-between">
            <h2 className="type-h3 text-letterboxd-text-primary">
              Current job
            </h2>
            <span
              className={
                "type-label px-2 py-1 rounded-sm " + badge.cls
              }
            >
              {badge.text}
            </span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gutter-sm type-body-sm">
            <dt className="text-letterboxd-text-secondary">Started</dt>
            <dd>{new Date(job.startedAt).toLocaleString()}</dd>
            <dt className="text-letterboxd-text-secondary">Finished</dt>
            <dd>
              {job.finishedAt ? new Date(job.finishedAt).toLocaleString() : "—"}
            </dd>
            <dt className="text-letterboxd-text-secondary">Elapsed</dt>
            <dd className="tabular-nums">
              <Elapsed job={job} />
            </dd>
            {job.status === "running" && <LastUpdate updatedAt={job.updatedAt} />}
          </dl>
        </div>

        <ol className="space-y-5 border-t border-letterboxd-border pt-5">
          {phases.map(({ key, label }, i) => (
            <StepRow
              key={key}
              job={job}
              phases={phases}
              phase={key}
              label={label}
              step={i + 1}
            />
          ))}
        </ol>
      </Card>

      {blocked && <BlockedBanner />}

      {/* Block-tagged entries are surfaced by the banner, not as red errors. */}
      <ErrorsPanel
        errors={job.errors.filter(
          (e) => e.reason !== LETTERBOXD_BLOCKED_REASON,
        )}
      />

      {job.logTail && (
        <Card>
          <h2 className="type-h3 text-letterboxd-text-primary mb-2">
            Log
          </h2>
          <pre className="code-text whitespace-pre-wrap max-h-64 overflow-y-auto bg-letterboxd-bg-primary p-3 rounded-sm">
            {job.logTail}
          </pre>
        </Card>
      )}
    </>
  );
};

export default JobProgress;
