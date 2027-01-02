import Card from "./Card";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { useRefreshJob } from "../hooks/useRefreshJob";
import JobProgress, { REFRESH_PHASES } from "./JobProgress";
import { Button, buttonVariants } from "./ui/Button";
import { Notification } from "./ui/Notification";
import { cn } from "../lib/utils";
import { FIRST_DIARY_YEAR } from "../../shared/utilities";

const AdminRefresh = () => {
  const { job, error, isTriggering, isCancelling, trigger, cancel } =
    useRefreshJob();
  const [backfillYear, setBackfillYear] = useState("");
  const backfillId = useId();
  const lastYear = new Date().getFullYear() - 1;
  const pastYears = Array.from(
    { length: lastYear - FIRST_DIARY_YEAR + 1 },
    (_, i) => lastYear - i,
  );

  const isRunning = job?.status === "running";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            to="/dashboard"
            className={cn(buttonVariants({ variant: "ghost" }), "p-0 type-body-sm mb-2")}
          >
            ← Dashboard
          </Link>
          <h1 className="type-h1-lg text-letterboxd-text-primary">
            Refresh user film data
          </h1>
          <p className="text-letterboxd-text-secondary type-body-sm mt-1">
            Re-scrape every user's film grid and sync Discord members' diaries
            for this year (and last year in January), then refresh Letterboxd
            ratings, release years and TMDB details. Pick a backfill year to
            also sync one past diary year.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label
              htmlFor={backfillId}
              className="block type-label text-letterboxd-text-secondary mb-1"
            >
              Backfill diary year
            </label>
            <div className="select-wrapper">
              <select
                id={backfillId}
                value={backfillYear}
                onChange={(e) => setBackfillYear(e.target.value)}
                disabled={isRunning}
                className="input-field"
              >
                <option value="">None</option>
                {pastYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Button
            type="button"
            onClick={() =>
              void trigger(backfillYear ? [Number(backfillYear)] : undefined)
            }
            disabled={isRunning}
            loading={isTriggering}
          >
            Run refresh
          </Button>
          {isRunning && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void cancel()}
              loading={isCancelling}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Notification status={{ type: "error", message: error }} />
      )}

      {!job && !error && (
        <Card className="text-center py-12">
          <p className="text-letterboxd-text-secondary">
            No active refresh job. Click "Run refresh" to start one.
          </p>
        </Card>
      )}

      {job && <JobProgress job={job} phases={REFRESH_PHASES} />}
    </div>
  );
};

export default AdminRefresh;
