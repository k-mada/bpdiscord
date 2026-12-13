import { Link, useParams } from "react-router-dom";
import MflNewDetailShell from "./MflNewDetailShell";
import { useMflNewFilm } from "../../hooks/useMflNewFilm";
import { vultureUpdateLabel } from "./MflNewPage";
import {
  formatGain,
  formatGross,
  formatMonthDay,
  isBoxOfficeEligible,
} from "../../utilities";
import type { MFLNewBoxOfficeFigures, MFLNewFilmDetail } from "../../types";

const figures = ({ gross, no1Weekends, points }: MFLNewBoxOfficeFigures) =>
  `${formatGross(gross)} · ${no1Weekends} No. 1 weekend${no1Weekends === 1 ? "" : "s"} · ${points.toLocaleString()} pts`;

const summary = ({ official, split, thisWeek, snapshot }: MFLNewFilmDetail) => {
  const parts: string[] = [];
  if (official !== null) parts.push(`Official ${official.toLocaleString()}`);
  if (split) {
    parts.push(`Box office ${split.boxOffice.toLocaleString()}`);
    if (split.awards !== null) parts.push(`Awards ${split.awards.toLocaleString()}`);
  }
  if (thisWeek) parts.push(`This week ${formatGain(thisWeek)}`);
  if (snapshot?.vultureUpdatedOn) parts.push(vultureUpdateLabel(snapshot.vultureUpdatedOn));
  return parts.join(" · ");
};

const BoxOffice = ({ film }: { film: MFLNewFilmDetail }) => {
  const { atCutoff, now } = film.boxOffice;
  if (!atCutoff && !now) {
    return (
      <p className="text-letterboxd-text-secondary">
        {film.releaseDate && !isBoxOfficeEligible(film.releaseDate)
          ? "Released before the season: no box-office points"
          : "No box office yet"}
      </p>
    );
  }
  return (
    <ul className="text-letterboxd-text-secondary space-y-1">
      {atCutoff && film.snapshot && (
        <li>
          Through {formatMonthDay(film.snapshot.scoreCutoff)}: {figures(atCutoff)}
        </li>
      )}
      {now && (
        <li>
          Now (through {formatMonthDay(now.through)}): {figures(now)}
        </li>
      )}
    </ul>
  );
};

const FilmBody = ({ film }: { film: MFLNewFilmDetail }) => {
  const line = summary(film);
  return (
    <>
      <h1 className="type-h1 text-letterboxd-text-primary mb-1">{film.title}</h1>
      {line && <p className="text-letterboxd-text-secondary mb-4">{line}</p>}
      <h2 className="type-h3 text-letterboxd-text-primary mb-2">Box office</h2>
      <div className="mb-4">
        <BoxOffice film={film} />
      </div>
      <h2 className="type-h3 text-letterboxd-text-primary mb-2">Owned by</h2>
      {film.owners.length === 0 ? (
        <p className="text-letterboxd-text-secondary">No one in the league owns this film.</p>
      ) : (
        <ul className="space-y-1">
          {film.owners.map((o) => (
            <li key={o.playerId}>
              <Link to={`/mfl-new/member/${o.playerId}`}>{o.displayName}</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

const MflNewFilmPage = () => {
  const { filmSlug = "" } = useParams<{ filmSlug: string }>();
  return (
    <MflNewDetailShell {...useMflNewFilm(filmSlug)}>
      {(film) => <FilmBody film={film} />}
    </MflNewDetailShell>
  );
};

export default MflNewFilmPage;
