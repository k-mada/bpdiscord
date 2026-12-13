import { useMemo } from "react";
import { Link } from "react-router-dom";

import Spinner from "../Spinner";
import { DataTable } from "../DataTable/DataTable";
import { mflNewStandingsColumns } from "../DataTable/columns";
import { useMflNewStandings } from "../../hooks/useMflNewStandings";
import { useAuth } from "../../contexts/AuthContext";
import { formatMonthDay } from "../../utilities";

export const vultureUpdateLabel = (isoDate: string) =>
  `Vulture update ${formatMonthDay(isoDate)}`;

const MflNewPage = () => {
  const { data, loading, error } = useMflNewStandings();
  const { user } = useAuth();

  const showSpinner = loading && !data;
  const columns = useMemo(
    () =>
      mflNewStandingsColumns(
        data?.boxOfficeThrough ? Math.max(0, ...data.rows.map((r) => r.officialTotal)) : null,
      ),
    [data],
  );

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
          <p className="text-letterboxd-text-secondary mb-4">
            Scored through {formatMonthDay(data.snapshot.scoreCutoff)}
          </p>
          <div className="overflow-x-auto max-h-[50vh]">
            <DataTable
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
