import { useEffect, useRef, useState } from "react";

import Card from "../Card";
import JobProgress from "../JobProgress";
import { Button } from "../ui/Button";
import { useAuth } from "../../contexts/AuthContext";
import { useMflvJob } from "../../hooks/useMflvJob";
import { apiService } from "../../services/api";
import type { MflvJob, MflvJobKind } from "../../types";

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

const MflNewAdminPanelBody = ({ onCompleted }: { onCompleted: () => void }) => {
  const { token } = useAuth();
  const snapshot = useMflvJob("vulture_snapshot");
  const wayback = useMflvJob("vulture_wayback");
  const hooks = { vulture_snapshot: snapshot, vulture_wayback: wayback };

  const [latest, setLatest] = useState<LatestJobs | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!token) return;
    const ac = new AbortController();
    async function loadLatest() {
      try {
        const res = await apiService.getLatestMflvJobs(token!, ac.signal);
        setLatest(res.data ?? null);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    void loadLatest();
    return () => ac.abort();
  }, [token, reloadKey]);

  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;
  const prevStatus = useRef<Record<MflvJobKind, string | undefined>>({
    vulture_snapshot: undefined,
    vulture_wayback: undefined,
  });
  const snapshotStatus = snapshot.job?.status;
  const waybackStatus = wayback.job?.status;

  useEffect(() => {
    const now = {
      vulture_snapshot: snapshotStatus,
      vulture_wayback: waybackStatus,
    };
    for (const { kind } of KINDS) {
      const wasRunning = prevStatus.current[kind] === "running";
      const status = now[kind];
      if (wasRunning && status && status !== "running") {
        setReloadKey((k) => k + 1);
        if (status === "completed") onCompletedRef.current();
      }
      prevStatus.current[kind] = status;
    }
  }, [snapshotStatus, waybackStatus]);

  const running = [snapshot, wayback].find((h) => h.job?.status === "running");
  const busy = running !== undefined || snapshot.isTriggering || wayback.isTriggering;
  const errors = [snapshot.error, wayback.error].filter(Boolean);

  return (
    <Card className="mb-6 space-y-4">
      <h2 className="type-h3 text-letterboxd-text-primary">Ingest</h2>

      <div className="flex flex-wrap gap-3">
        {KINDS.map(({ kind, label }) => (
          <Button
            key={kind}
            variant="secondary"
            disabled={busy}
            onClick={() => void hooks[kind].trigger()}
          >
            {label}
          </Button>
        ))}
        {running && (
          <Button
            variant="ghost"
            disabled={running.isCancelling}
            onClick={() => void running.cancel()}
          >
            Cancel job
          </Button>
        )}
      </div>

      <div role="status" className="space-y-3">
        {KINDS.map(({ kind, label }) => {
          const own = hooks[kind].job;
          const job = own && own.kind === kind ? own : latest?.[kind];
          return (
            <div key={kind}>
              <p className="type-body-strong text-letterboxd-text-primary">
                {label}
              </p>
              <p className="type-body-sm text-letterboxd-text-secondary">
                {lastRunText(job)}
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

      {errors.map((message) => (
        <p key={message} role="alert" className="text-letterboxd-error">
          {message}
        </p>
      ))}

      {running?.job && <JobProgress job={running.job} />}
    </Card>
  );
};

const MflNewAdminPanel = ({ onCompleted }: { onCompleted: () => void }) => {
  const { user } = useAuth();
  if (user?.role !== "admin") return null;
  return <MflNewAdminPanelBody onCompleted={onCompleted} />;
};

export default MflNewAdminPanel;
