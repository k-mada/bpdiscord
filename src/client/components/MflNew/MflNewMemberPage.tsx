import { Link, useParams } from "react-router-dom";
import Spinner from "../Spinner";
import { DataTable } from "../DataTable/DataTable";
import { mflNewRosterColumns } from "../DataTable/columns";
import { useMflNewMember } from "../../hooks/useMflNewMember";
import { formatPlainDate } from "../../utilities";
import type { MFLNewMemberRoster } from "../../types";

const subline = ({ officialTotal, snapshot }: MFLNewMemberRoster) => {
  const total = `Official total ${officialTotal.toLocaleString()}`;
  if (!snapshot.vultureUpdatedOn) return total;
  const updated = formatPlainDate(snapshot.vultureUpdatedOn, {
    month: "short",
    day: "numeric",
  });
  return `${total} · Vulture update ${updated}`;
};

const MflNewMemberPage = () => {
  const { playerId = "" } = useParams<{ playerId: string }>();
  const { data, loading, error } = useMflNewMember(playerId);

  return (
    <div>
      <p className="text-letterboxd-text-secondary mb-4">
        <Link to="/mfl-new" className="underline hover:no-underline">
          Back to standings
        </Link>
      </p>

      {loading && <Spinner />}

      {!loading && error && (
        <p className="text-letterboxd-text-secondary">{error}</p>
      )}

      {!loading && !error && data && (
        <>
          <h1 className="type-h1 text-letterboxd-text-primary mb-1">
            {data.displayName}
          </h1>
          <p className="text-letterboxd-text-secondary mb-4">{subline(data)}</p>
          {!data.pointsAvailable && (
            <p className="text-letterboxd-text-secondary mb-4">
              Per-film points aren&apos;t available for this update.
            </p>
          )}
          <div className="overflow-x-auto">
            <DataTable
              data={data.films}
              columns={mflNewRosterColumns}
              enableSort
              initialSort={{ key: "points", direction: "desc" }}
            />
          </div>
        </>
      )}
    </div>
  );
};

export default MflNewMemberPage;
