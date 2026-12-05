import { Fragment, useEffect, useRef, useState } from "react";

import Card from "../Card";
import { Button } from "../ui/Button";
import { useAuth } from "../../contexts/AuthContext";
import { useMflvJob } from "../../hooks/useMflvJob";
import { apiService } from "../../services/api";
import type { MflvJob, MflvJobKind } from "../../types";

const COUNTERS = ["stored", "duplicates", "players", "skipped"] as const;

const KINDS: Array<{ kind: MflvJobKind; label: string }> = [
  { kind: "vulture_snapshot", label: "Capture Vulture snapshot" },
  { kind: "vulture_wayback", label: "Import Wayback snapshots" },
];

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

const relativeTime = (iso: string): string => {
  const diff = new Date(iso).getTime() - Date.now();
  const fmt = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return fmt.format(Math.round(diff / ms), unit);
  }
  return "just now";
};

const lastRunText = (job: MflvJob | null | undefined): string =>
  job
    ? `Last run: ${job.status} · ${relativeTime(job.finishedAt ?? job.startedAt)}`
    : "Last run: never";

type LatestJobs = Record<MflvJobKind, MflvJob | null>;

const formatElapsed = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const Elapsed = ({ startedAt }: { startedAt: string }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <>{formatElapsed(now - new Date(startedAt).getTime())}</>;
};

const RunningJob = ({
  job,
  cancelling,
  onCancel,
}: {
  job: MflvJob;
  cancelling: boolean;
  onCancel: () => void;
}) => {
  const store = job.progress.store ?? {};
  const counters = COUNTERS.flatMap((key) => {
    const value = store[key];
    return typeof value === "number" ? [{ key, value }] : [];
  });
  const label = KINDS.find((k) => k.kind === job.kind)?.label ?? job.kind;
  return (
    <div className="border-t border-letterboxd-border pt-4 space-y-2">
      <p className="type-body-strong text-letterboxd-text-primary">
        Running: {label}
      </p>
      <dl className="grid grid-cols-2 gutter-sm type-body-sm">
        <dt className="text-letterboxd-text-secondary">Status</dt>
        <dd>{job.status}</dd>
        {job.phase && (
          <>
            <dt className="text-letterboxd-text-secondary">Phase</dt>
            <dd>{job.phase}</dd>
          </>
        )}
        <dt className="text-letterboxd-text-secondary">Elapsed</dt>
        <dd className="tabular-nums">
          <Elapsed startedAt={job.startedAt} />
        </dd>
        {counters.map(({ key, value }) => (
          <Fragment key={key}>
            <dt className="text-letterboxd-text-secondary">{key}</dt>
            <dd className="tabular-nums">{value.toLocaleString()}</dd>
          </Fragment>
        ))}
      </dl>
      <Button variant="ghost" disabled={cancelling} onClick={onCancel}>
        Cancel job
      </Button>
    </div>
  );
};

const MflNewAdminPanelBody = ({ onCompleted }: { onCompleted: () => void }) => {
  const { token } = useAuth();
  const active = useMflvJob();
  const { adopt } = active;

  const [latest, setLatest] = useState<LatestJobs | null>(null);
  const [latestFailed, setLatestFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return;
    const ac = new AbortController();
    async function loadLatest() {
      try {
        const res = await apiService.getLatestMflvJobs(token!, ac.signal);
        setLatest(res.data ?? null);
        setLatestFailed(false);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setLatestFailed(true);
      }
    }
    void loadLatest();
    return () => ac.abort();
  }, [token, reloadKey]);

  const runningInLatest = latest
    ? Object.values(latest).find((job) => job?.status === "running")
    : undefined;
  const runningId = runningInLatest?.id;
  const hasActiveJob = active.job !== null;

  useEffect(() => {
    if (runningId && !hasActiveJob) void adopt(runningId);
  }, [runningId, hasActiveJob, adopt]);

  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;
  const prevStatus = useRef<string | undefined>(undefined);
  const status = active.job?.status;

  useEffect(() => {
    if (prevStatus.current === "running" && status && status !== "running") {
      setReloadKey((k) => k + 1);
      if (status === "completed") onCompletedRef.current();
    }
    prevStatus.current = status;
  }, [status]);

  const running = active.job?.status === "running" ? active.job : null;
  const busy = running !== null || active.isTriggering;

  return (
    <Card className="mb-6 space-y-4">
      <h2 className="type-h3 text-letterboxd-text-primary">Ingest</h2>

      <div className="flex flex-wrap gap-3">
        {KINDS.map(({ kind, label }) => (
          <Button
            key={kind}
            variant="secondary"
            disabled={busy}
            onClick={() => void active.trigger(kind)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="space-y-3">
        {KINDS.map(({ kind, label }) => {
          const own = active.job;
          const job = own && own.kind === kind ? own : latest?.[kind];
          return (
            <div key={kind}>
              <p className="type-body-strong text-letterboxd-text-primary">
                {label}
              </p>
              <p
                role="status"
                className="type-body-sm text-letterboxd-text-secondary"
              >
                {latestFailed && !latest && !own
                  ? "Last run: unavailable"
                  : lastRunText(job)}
              </p>
              {job && job.status !== "running" && job.errors.length > 0 && (
                <ul className="mt-2 space-y-1 code-text">
                  {job.errors.map((e, i) => (
                    <li
                      key={`${e.at}-${i}`}
                      className="border-l-2 border-letterboxd-error-surface/60 pl-3 text-letterboxd-error"
                    >
                      {e.phase}
                      {e.item ? `/${e.item}` : ""}: {e.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {active.error && (
        <p role="alert" className="text-letterboxd-error">
          {active.error}
        </p>
      )}

      {running && (
        <RunningJob
          job={running}
          cancelling={active.isCancelling}
          onCancel={() => void active.cancel()}
        />
      )}
    </Card>
  );
};

const MflNewAdminPanel = ({ onCompleted }: { onCompleted: () => void }) => {
  const { user } = useAuth();
  if (user?.role !== "admin") return null;
  return <MflNewAdminPanelBody onCompleted={onCompleted} />;
};

export default MflNewAdminPanel;
