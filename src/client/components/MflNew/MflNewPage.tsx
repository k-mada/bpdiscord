import Spinner from "../Spinner";
import { DataTable } from "../DataTable/DataTable";
import { mflNewStandingsColumns } from "../DataTable/columns";
import MflNewAdminPanel from "./MflNewAdminPanel";
import { useMflNewStandings } from "../../hooks/useMflNewStandings";
import { formatPlainDate } from "../../utilities";
import type { MFLNewSnapshot } from "../../types";

const MONTH_DAY = { month: "short", day: "numeric" } as const;

export const vultureUpdateLabel = (isoDate: string) =>
  `Vulture update ${formatPlainDate(isoDate, MONTH_DAY)}`;

const snapshotSubline = (snapshot: MFLNewSnapshot) =>
  snapshot.vultureUpdatedOn
    ? vultureUpdateLabel(snapshot.vultureUpdatedOn)
    : `Captured ${new Date(snapshot.capturedAt).toLocaleDateString("en-US", MONTH_DAY)}`;

const MflNewPage = () => {
  const { data, loading, error, refetch } = useMflNewStandings();

  const showSpinner = loading && !data;

  return (
    <div>
      <h1 className="type-h1 text-letterboxd-text-primary mb-4">
        MFL · bigpicdiscord
      </h1>

      <MflNewAdminPanel onCompleted={refetch} />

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
            {snapshotSubline(data.snapshot)}
          </p>
          <div className="overflow-x-auto max-h-[50vh]">
            <DataTable
              data={data.rows}
              columns={mflNewStandingsColumns}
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
