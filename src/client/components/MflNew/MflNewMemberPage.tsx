import { useParams } from "react-router-dom";
import { DataTable } from "../DataTable/DataTable";
import { mflNewRosterColumns } from "../DataTable/columns";
import MflNewDetailShell from "./MflNewDetailShell";
import { useMflNewMember } from "../../hooks/useMflNewMember";
import { vultureUpdateLabel } from "./MflNewPage";
import type { MFLNewMemberRoster } from "../../types";

const subline = ({ officialTotal, snapshot }: MFLNewMemberRoster) => {
  const total = `Official total ${officialTotal.toLocaleString()}`;
  return snapshot.vultureUpdatedOn
    ? `${total} · ${vultureUpdateLabel(snapshot.vultureUpdatedOn)}`
    : total;
};

const MflNewMemberPage = () => {
  const { playerId = "" } = useParams<{ playerId: string }>();

  return (
    <MflNewDetailShell {...useMflNewMember(playerId)}>
      {(data) => (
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
    </MflNewDetailShell>
  );
};

export default MflNewMemberPage;
