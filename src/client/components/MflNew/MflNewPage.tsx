import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import Spinner from "../Spinner";
import { DataTable } from "../DataTable/DataTable";
import {
  mflNewStandingsColumns,
  standingsFigures,
  type StandingsMode,
} from "../DataTable/columns";
import { SegmentedControl } from "../ui/SegmentedControl";
import { useMflNewStandings } from "../../hooks/useMflNewStandings";
import { useAuth } from "../../contexts/AuthContext";
import { formatMonthDay } from "../../utilities";

export const vultureUpdateLabel = (isoDate: string) =>
  `Vulture update ${formatMonthDay(isoDate)}`;

const MflNewPage = () => {
  const { data, loading, error } = useMflNewStandings();
  const { user } = useAuth();

  const [mode, setMode] = useState<StandingsMode>("official");

  const showSpinner = loading && !data;
  const hasBoxOffice = Boolean(data?.boxOfficeThrough);
  const shown: StandingsMode = hasBoxOffice ? mode : "official";
  const columns = useMemo(() => {
    const rows = data?.rows ?? [];
    const scale = Math.max(0, ...rows.map((r) => standingsFigures(r, shown).total));
    return mflNewStandingsColumns(hasBoxOffice ? scale : null, shown);
  }, [data, hasBoxOffice, shown]);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <h1 className="type-h1 text-letterboxd-text-primary">MFL · bigpicdiscord</h1>
        {user?.role === "admin" && (
          <Link to="/mfl-new/admin" className="underline hover:no-underline">
            Admin
          </Link>
        )}
      </div>

      {showSpinner && <Spinner />}

      {!showSpinner && error && (
        <p className="text-letterboxd-text-secondary">{error}</p>
      )}

      {!showSpinner && !error && !data?.snapshot && (
        <p className="text-letterboxd-text-secondary">
          No Vulture snapshot captured yet.
        </p>
      )}

      {!showSpinner && !error && data?.snapshot && (
        <>
          <p className="text-letterboxd-text-secondary mb-2">
            Scored through {formatMonthDay(data.snapshot.scoreCutoff)}
          </p>
          {hasBoxOffice && (
            <SegmentedControl
              label="Score"
              className="mb-4"
              optionClassName="px-3 py-1 type-body-sm"
              options={[
                { value: "official", label: `As of ${formatMonthDay(data.snapshot.scoreCutoff)}` },
                { value: "current", label: "Including this week" },
              ]}
              value={mode}
              onChange={setMode}
            />
          )}
          <div className="overflow-x-auto max-h-[50vh]">
            <DataTable
              key={shown}
              data={data.rows}
              columns={columns}
              enableSort
              initialSort={{ key: "rank", direction: "asc" }}
              stickyHeader
            />
          </div>
        </>
      )}
    </div>
  );
};

export default MflNewPage;
