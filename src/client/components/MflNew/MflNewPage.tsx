import Spinner from "../Spinner";
import { DataTable } from "../DataTable/DataTable";
import { mflNewStandingsColumns } from "../DataTable/columns";
import MflNewAdminPanel from "./MflNewAdminPanel";
import { useMflNewStandings } from "../../hooks/useMflNewStandings";
import type { MflNewStandings } from "../../types";

const monthDay = (date: Date, timeZone?: string) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });

const snapshotSubline = (snapshot: NonNullable<MflNewStandings["snapshot"]>) => {
  if (snapshot.vultureUpdatedOn) {
    const [year, month, day] = snapshot.vultureUpdatedOn.split("-").map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day));
    return `Vulture update ${monthDay(date, "UTC")}`;
  }
  return `Captured ${monthDay(new Date(snapshot.capturedAt))}`;
};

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

      {!showSpinner && !error && data && !data.snapshot && (
        <p className="text-letterboxd-text-secondary">
          No Vulture snapshot captured yet.
        </p>
      )}

      {!showSpinner && !error && data?.snapshot && (
        <>
          <p className="text-letterboxd-text-secondary mb-4">
            {snapshotSubline(data.snapshot)}
          </p>
          <div className="overflow-x-auto">
            <DataTable
              data={data.rows}
              columns={mflNewStandingsColumns}
              enableSort
              initialSort={{ key: "rank", direction: "asc" }}
            />
          </div>
        </>
      )}
    </div>
  );
};

export default MflNewPage;
