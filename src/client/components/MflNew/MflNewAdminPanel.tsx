import { Fragment, useEffect, useRef, useState } from "react";

import Card from "../Card";
import { Elapsed, statusBadge } from "../JobProgress";
import { Button } from "../ui/Button";
import { Notification } from "../ui/Notification";
import { useAuth } from "../../contexts/AuthContext";
import { useMflvJob } from "../../hooks/useMflvJob";
import { apiService } from "../../services/api";
import type {
  MFLNewBoxOfficeFlags,
  MflvJob,
  MflvJobKind,
  MflvJobProgress,
} from "../../types";

type Phase = keyof MflvJobProgress;

interface KindConfig<P extends Phase> {
  title: string;
  label: string;
  phase: P;
  counters: ReadonlyArray<keyof NonNullable<MflvJobProgress[P]>>;
}

type AnyKindConfig = { [P in Phase]: KindConfig<P> }[Phase];

const KINDS: Record<MflvJobKind, AnyKindConfig> = {
  vulture_snapshot: {
    title: "Vulture snapshot",
    label: "Capture Vulture snapshot",
    phase: "store",
    counters: ["stored", "duplicates", "players", "skipped"],
  },
  box_office: {
    title: "Box office",
    label: "Fetch box office",
    phase: "box_office",
    counters: ["pages", "unchanged", "rows"],
  },
};

const KIND_ORDER = Object.keys(KINDS) as MflvJobKind[];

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
    ? `Last run: ${statusBadge(job.status).text} · ${relativeTime(job.finishedAt ?? job.startedAt)}`
    : "Last run: never";

type LatestJobs = Record<MflvJobKind, MflvJob | null>;

const BoxOfficeFlags = ({ unmatched, overshoot }: MFLNewBoxOfficeFlags) => {
  if (unmatched.length === 0 && overshoot.length === 0) return null;
  return (
    <div className="type-body-sm text-letterboxd-text-secondary space-y-1">
      {unmatched.length > 0 && (
        <p>
          {unmatched.length === 1
            ? "1 released film has"
            : `${unmatched.length} released films have`}{" "}
          no box office: {unmatched.join(", ")}
        </p>
      )}
      {overshoot.length > 0 && (
        <ul>
          {overshoot.map((f) => (
            <li key={f.title}>
              {f.title}: box office {f.boxOffice} &gt; official {f.official}
            </li>
          ))}
        </ul>
      )}
      <p>Fix in Studio: set bom_title, or add a mflv_box_office_overrides row.</p>
    </div>
  );
};

const RunningJob = ({
  job,
  config,
  cancelling,
  onCancel,
}: {
  job: MflvJob;
  config: AnyKindConfig;
  cancelling: boolean;
  onCancel: () => void;
}) => {
  const progress: Partial<Record<string, number>> = job.progress[config.phase] ?? {};
  const counters = config.counters.flatMap((key) => {
    const value = progress[key];
    return typeof value === "number" ? [{ key, value }] : [];
  });
  return (
    <div className="border-t border-letterboxd-border pt-4 space-y-2">
      <p className="type-body-strong text-letterboxd-text-primary">
        Running: {config.label}
      </p>
      <dl className="grid grid-cols-2 gutter-sm type-body-sm">
        {job.phase && (
          <>
            <dt className="text-letterboxd-text-secondary">Phase</dt>
            <dd>{job.phase}</dd>
          </>
        )}
        <dt className="text-letterboxd-text-secondary">Elapsed</dt>
        <dd className="tabular-nums">
          <Elapsed job={job} />
        </dd>
        {counters.map(({ key, value }) => (
          <Fragment key={key}>
            <dt className="text-letterboxd-text-secondary">{key}</dt>
            <dd className="tabular-nums">{value.toLocaleString()}</dd>
          </Fragment>
        ))}
      </dl>
      <Button variant="ghost" loading={cancelling} onClick={onCancel}>
        Cancel job
      </Button>
    </div>
  );
};

const JobSection = ({
  kind,
  latestJob,
  latestUnavailable,
  onFinished,
}: {
  kind: MflvJobKind;
  latestJob: MflvJob | null | undefined;
  latestUnavailable: boolean;
  onFinished: (status: string) => void;
}) => {
  const config = KINDS[kind];
  const active = useMflvJob(kind);
  const { adopt } = active;

  const runningId = latestJob?.status === "running" ? latestJob.id : undefined;
  const hasActiveJob = active.job !== null;

  useEffect(() => {
    if (runningId && !hasActiveJob) void adopt(runningId);
  }, [runningId, hasActiveJob, adopt]);

  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const prevStatus = useRef<string | undefined>(undefined);
  const status = active.job?.status;

  useEffect(() => {
    if (prevStatus.current === "running" && status && status !== "running") {
      onFinishedRef.current(status);
    }
    prevStatus.current = status;
  }, [status]);

  const running = active.job?.status === "running" ? active.job : null;
  const job = active.job ?? latestJob;
  const headingId = `mflv-job-${kind}`;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="type-body-strong text-letterboxd-text-primary">
        {config.title}
      </h3>
      <Button
        variant="secondary"
        disabled={running !== null}
        loading={active.isTriggering}
        onClick={() => void active.trigger()}
      >
        {config.label}
      </Button>
      <p role="status" className="type-body-sm text-letterboxd-text-secondary">
        {latestUnavailable && !active.job
          ? "Last run: unavailable"
          : lastRunText(job)}
      </p>
      {job && job.status !== "running" && job.errors.length > 0 && (
        <ul className="space-y-1 code-text">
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
      {active.error && (
        <Notification status={{ type: "error", message: active.error }} />
      )}
      {running && (
        <RunningJob
          job={running}
          config={config}
          cancelling={active.isCancelling}
          onCancel={() => void active.cancel()}
        />
      )}
    </section>
  );
};

const MflNewAdminPanelBody = ({ onCompleted }: { onCompleted: () => void }) => {
  const { token } = useAuth();

  const [latest, setLatest] = useState<LatestJobs | null>(null);
  const [latestFailed, setLatestFailed] = useState(false);
  const [unmapped, setUnmapped] = useState<string[]>([]);
  const [flags, setFlags] = useState<MFLNewBoxOfficeFlags | null>(null);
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
    async function loadUnmapped() {
      try {
        const res = await apiService.getMflNewUnmappedTitles(token!, ac.signal);
        setUnmapped(res.data ?? []);
      } catch {
        // A failed load hides the list; it is advisory.
      }
    }
    async function loadFlags() {
      try {
        const res = await apiService.getMflNewBoxOfficeFlags(token!, ac.signal);
        setFlags(res.data ?? null);
      } catch {
        // Advisory, like the unmapped list.
      }
    }
    void loadLatest();
    void loadUnmapped();
    void loadFlags();
    return () => ac.abort();
  }, [token, reloadKey]);

  const onFinished = (status: string) => {
    setReloadKey((k) => k + 1);
    if (status === "completed") onCompleted();
  };

  return (
    <Card className="mb-6 space-y-4">
      <h2 className="type-h3 text-letterboxd-text-primary">Ingest</h2>

      {KIND_ORDER.map((kind) => (
        <JobSection
          key={kind}
          kind={kind}
          latestJob={latest?.[kind]}
          latestUnavailable={latestFailed && !latest}
          onFinished={onFinished}
        />
      ))}

      {unmapped.length > 0 && (
        <p className="type-body-sm text-letterboxd-text-secondary">
          {unmapped.length === 1
            ? "1 Vulture title has"
            : `${unmapped.length} Vulture titles have`}{" "}
          no MFLFilms match: {unmapped.join(", ")}
        </p>
      )}

      {flags && <BoxOfficeFlags {...flags} />}
    </Card>
  );
};

const MflNewAdminPanel = ({ onCompleted }: { onCompleted: () => void }) => {
  const { user } = useAuth();
  if (user?.role !== "admin") return null;
  return <MflNewAdminPanelBody onCompleted={onCompleted} />;
};

export default MflNewAdminPanel;
