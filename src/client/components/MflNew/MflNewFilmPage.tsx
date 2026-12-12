import { Link, useParams } from "react-router-dom";
import Spinner from "../Spinner";
import { useMflNewFilm } from "../../hooks/useMflNewFilm";
import { formatPlainDate } from "../../utilities";
import type { MFLNewBoxOfficeFigures, MFLNewFilmDetail } from "../../types";

const MONTH_DAY = { month: "short", day: "numeric" } as const;

const gross = (usd: number) => `$${(usd / 1_000_000).toFixed(1)}M`;

const figures = ({ gross: usd, no1Weekends, points }: MFLNewBoxOfficeFigures) =>
  `${gross(usd)} · ${no1Weekends} No. 1 weekend${no1Weekends === 1 ? "" : "s"} · ${points} pts`;

const summary = ({ official, split, thisWeek }: MFLNewFilmDetail) => {
  const parts: string[] = [];
  if (official !== null) parts.push(`Official ${official}`);
  if (split) {
    parts.push(`Box office ${split.boxOffice}`);
    if (split.awards !== null) parts.push(`Awards ${split.awards}`);
  }
  if (thisWeek) parts.push(`This week ${thisWeek > 0 ? "+" : ""}${thisWeek}`);
  return parts.join(" · ");
};

const BoxOffice = ({ film }: { film: MFLNewFilmDetail }) => {
  const { atCutoff, now } = film.boxOffice;
  if (!atCutoff && !now) {
    return <p className="text-letterboxd-text-secondary">No box office yet</p>;
  }
  return (
    <ul className="text-letterboxd-text-secondary space-y-1">
      {atCutoff && film.snapshot && (
        <li>
          Through {formatPlainDate(film.snapshot.scoreCutoff, MONTH_DAY)}: {figures(atCutoff)}
        </li>
      )}
      {now && (
        <li>
          Now (through {formatPlainDate(now.through, MONTH_DAY)}): {figures(now)}
        </li>
      )}
    </ul>
  );
};

const MflNewFilmPage = () => {
  const { filmSlug = "" } = useParams<{ filmSlug: string }>();
  const { data, loading, error } = useMflNewFilm(filmSlug);
  const line = data ? summary(data) : "";

  return (
    <div>
      <p className="text-letterboxd-text-secondary mb-4">
        <Link to="/mfl-new" className="underline hover:no-underline">
          Back to standings
        </Link>
      </p>

      {loading && <Spinner />}

      {!loading && error && <p className="text-letterboxd-text-secondary">{error}</p>}

      {!loading && !error && data && (
        <>
          <h1 className="type-h1 text-letterboxd-text-primary mb-1">{data.title}</h1>
          {line && <p className="text-letterboxd-text-secondary mb-4">{line}</p>}
          <h2 className="type-h3 text-letterboxd-text-primary mb-2">Box office</h2>
          <div className="mb-4">
            <BoxOffice film={data} />
          </div>
          <h2 className="type-h3 text-letterboxd-text-primary mb-2">Owned by</h2>
          {data.owners.length === 0 ? (
            <p className="text-letterboxd-text-secondary">No one in the league owns this film.</p>
          ) : (
            <ul className="space-y-1">
              {data.owners.map((o) => (
                <li key={o.playerId}>
                  <Link to={`/mfl-new/member/${o.playerId}`}>{o.displayName}</Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

export default MflNewFilmPage;
