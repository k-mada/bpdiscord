import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Spinner from "../Spinner";

/** Back link plus the loading and error states shared by `/mfl-new` detail pages. */
const MflNewDetailShell = <T,>({
  data,
  loading,
  error,
  children,
}: {
  data: T | null;
  loading: boolean;
  error: string | null;
  children: (data: T) => ReactNode;
}) => (
  <div>
    <p className="text-letterboxd-text-secondary mb-4">
      <Link to="/mfl-new" className="underline hover:no-underline">
        Back to standings
      </Link>
    </p>
    {loading && <Spinner />}
    {!loading && error && <p className="text-letterboxd-text-secondary">{error}</p>}
    {!loading && !error && data && children(data)}
  </div>
);

export default MflNewDetailShell;
