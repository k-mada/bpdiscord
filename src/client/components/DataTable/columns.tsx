import { Link } from "react-router-dom";
import SplitBar from "../MflNew/SplitBar";
import type { ColumnDef } from "./types";
import type {
  MovieInCommon,
  MFLCatalogueFilm,
  MFLLeaderboardEntry,
  MFLNewStandingsRow,
  MFLNewMemberFilm,
} from "../../types";
import type { SwapFilm } from "../../../shared/types";
import StarRating from "../StarRating";
import { compareNullable, formatGain, formatReleaseDate } from "../../utilities";
import { BoxOfficeDot } from "../MovieFantasyLeague/BoxOfficeDot";

export interface SwapFilmHeaderCtx {
  rater: string;
}

export const swapFilmColumns: ColumnDef<SwapFilm, SwapFilmHeaderCtx>[] = [
  {
    key: "title",
    label: "Title",
    sortKey: "title",
    customSort: (a: SwapFilm, b: SwapFilm) => a.title.localeCompare(b.title),
    renderColumn: (data: SwapFilm) => (
      <a
        href={`https://letterboxd.com/film/${data.film_slug}`}
        target="_blank"
        rel="noreferrer"
      >
        {data.title}
      </a>
    ),
  },
  {
    key: "user_rating",
    label: "Rating",
    sortKey: "user_rating",
    // Ascending, nulls lowest; equal/both-null return 0 so the stable sort keeps
    // the server's title-ASC secondary order (alphabetical ties both directions).
    customSort: (a: SwapFilm, b: SwapFilm) => {
      if (a.user_rating === b.user_rating) return 0;
      if (a.user_rating === null) return -1;
      if (b.user_rating === null) return 1;
      return a.user_rating - b.user_rating;
    },
    renderColumn: (data: SwapFilm) =>
      data.user_rating === null ? (
        <span className="text-letterboxd-text-muted italic">not rated</span>
      ) : (
        <StarRating rating={data.user_rating} />
      ),
  },
];

export interface MoviesInCommonHeaderCtx {
  user1: string;
  user2: string;
}

export const moviesInCommonColumns: ColumnDef<
  MovieInCommon,
  MoviesInCommonHeaderCtx
>[] = [
  {
    key: "title",
    label: "Film title",
    sortKey: "title",
  },
  {
    key: "user1_rating",
    label: "User 1 rating",
    customLabel: (ctx) => ctx?.user1 ?? "User 1 rating",
    sortKey: "user1_rating",
    renderColumn: (data: MovieInCommon) => (
      <StarRating rating={data.user1_rating} />
    ),
  },
  {
    key: "user2_rating",
    label: "User 2 rating",
    customLabel: (ctx) => ctx?.user2 ?? "User 2 rating",
    sortKey: "user2_rating",
    renderColumn: (data: MovieInCommon) => (
      <StarRating rating={data.user2_rating} />
    ),
  },
];

// aria-label expands the abbreviation; without it a screen reader spells or
// mangles "TBA".
const TBA = (
  <span className="text-letterboxd-text-muted" aria-label="to be announced">
    TBA
  </span>
);

const renderReleaseDate = (releaseDate: string) => (
  <span className="flex items-center gap-2 text-letterboxd-text-muted">
    {formatReleaseDate(releaseDate)}
    <BoxOfficeDot releaseDate={releaseDate} />
  </span>
);

/** The /mfl standings: server-ranked rosters, ties sharing a rank. */
export const mflLeaderboardColumns: ColumnDef<MFLLeaderboardEntry>[] = [
  {
    key: "rank",
    label: "#",
    sortKey: "rank",
    customSort: (a, b) => a.rank - b.rank,
  },
  {
    key: "roster",
    label: "Roster",
    sortKey: "roster",
    customSort: (a, b) => a.name.localeCompare(b.name),
    renderColumn: (entry) => (
      <>
        <Link to={`/mfl/roster/${entry.rosterId}`}>{entry.name}</Link>{" "}
        <span className="text-letterboxd-text-secondary">
          ({entry.lbusername})
        </span>
      </>
    ),
  },
  {
    key: "totalPoints",
    label: "Points",
    sortKey: "totalPoints",
    customSort: (a, b) => a.totalPoints - b.totalPoints,
  },
];

export const mflPointsPerDollar = (film: MFLCatalogueFilm): number | null =>
  film.price === null || film.price <= 0 ? null : film.totalPoints / film.price;

/** The /mfl summary: no per-category breakdown. */
export const mflFilmSummaryColumns: ColumnDef<MFLCatalogueFilm>[] = [
  {
    key: "title",
    label: "Film",
    sortKey: "title",
    customSort: (a, b) => a.title.localeCompare(b.title),
    renderColumn: (film) => (
      <Link to={`/mfl/film/${film.filmSlug}`}>{film.title}</Link>
    ),
  },
  {
    key: "releaseDate",
    label: "Released",
    sortKey: "releaseDate",
    customSort: (a, b) => compareNullable(a.releaseDate, b.releaseDate),
    renderColumn: (film) =>
      film.releaseDate === null ? TBA : renderReleaseDate(film.releaseDate),
  },
  {
    key: "price",
    label: "Price",
    sortKey: "price",
    customSort: (a, b) => compareNullable(a.price, b.price),
    renderColumn: (film) => (film.price === null ? TBA : `$${film.price}`),
  },
  {
    key: "totalPoints",
    label: "Points",
    sortKey: "totalPoints",
    customSort: (a, b) => a.totalPoints - b.totalPoints,
  },
  {
    key: "pointsPerDollar",
    label: "Points/$",
    sortKey: "pointsPerDollar",
    customSort: (a, b) =>
      compareNullable(mflPointsPerDollar(a), mflPointsPerDollar(b)),
    renderColumn: (film) => {
      const value = mflPointsPerDollar(film);
      return value === null ? "—" : value.toFixed(2);
    },
  },
];

const emptyCell = <span className="text-letterboxd-text-muted">—</span>;

/** A points gain as "+N"; a dash for none. */
export const gainOrEmpty = (n: number | null) => (n ? formatGain(n) : emptyCell);

export type StandingsMode = "official" | "current";

const movementColumn: ColumnDef<MFLNewStandingsRow> = {
  key: "movement",
  label: "Rank change",
  customLabel: () => (
    <>
      <span aria-hidden="true">Δ</span>
      <span className="sr-only">Rank change</span>
    </>
  ),
  sortKey: "movement",
  customSort: (a, b) => compareNullable(a.movement, b.movement),
  renderColumn: ({ movement }) => {
    if (!movement) return emptyCell;
    const up = movement > 0;
    return (
      <span
        role="img"
        aria-label={`${up ? "up" : "down"} ${Math.abs(movement)}`}
        className={up ? "text-letterboxd-success" : "text-letterboxd-error"}
      >
        {up ? "▲" : "▼"}
        {Math.abs(movement)}
      </span>
    );
  },
};

const memberColumn: ColumnDef<MFLNewStandingsRow> = {
  key: "displayName",
  label: "Member",
  sortKey: "displayName",
  customSort: (a, b) => a.displayName.localeCompare(b.displayName),
  renderColumn: (row) => <Link to={`/mfl-new/member/${row.playerId}`}>{row.displayName}</Link>,
};

const thisWeekColumn: ColumnDef<MFLNewStandingsRow> = {
  key: "thisWeek",
  label: "This week",
  sortKey: "thisWeek",
  customSort: (a, b) => compareNullable(a.thisWeek, b.thisWeek),
  renderColumn: ({ thisWeek }) => gainOrEmpty(thisWeek),
};

/** The rank, total and split a row shows in a mode; "current" falls back to official before box office. */
export const standingsFigures = (row: MFLNewStandingsRow, mode: StandingsMode) =>
  mode === "current" && row.currentTotal !== null
    ? {
        rank: row.currentRank ?? row.rank,
        total: row.currentTotal,
        boxOffice: row.currentBoxOffice ?? 0,
        awards: row.currentAwards ?? 0,
      }
    : { rank: row.rank, total: row.officialTotal, boxOffice: row.boxOffice ?? 0, awards: row.awards ?? 0 };

/**
 * Standings columns for a mode. The box-office columns (bars scaled to `scale`)
 * appear once box office is ingested; rank change is the official update-to-update move,
 * so "current" mode leaves it out.
 */
export const mflNewStandingsColumns = (
  scale: number | null,
  mode: StandingsMode = "official",
): ColumnDef<MFLNewStandingsRow>[] => {
  const figures = (row: MFLNewStandingsRow) => standingsFigures(row, mode);
  const rank: ColumnDef<MFLNewStandingsRow> = {
    key: "rank",
    label: "#",
    sortKey: "rank",
    customSort: (a, b) => figures(a).rank - figures(b).rank,
    renderColumn: (row) => figures(row).rank,
  };
  const total: ColumnDef<MFLNewStandingsRow> = {
    key: "total",
    label: mode === "current" ? "Current" : "Official",
    sortKey: "total",
    customSort: (a, b) => figures(a).total - figures(b).total,
    renderColumn: (row) => figures(row).total.toLocaleString(),
  };
  const base = mode === "current" ? [rank, memberColumn, total] : [rank, movementColumn, memberColumn, total];
  if (scale === null) return base;
  return [
    ...base,
    thisWeekColumn,
    {
      key: "split",
      label: "Split",
      sortKey: "split",
      customSort: (a, b) => figures(a).boxOffice - figures(b).boxOffice,
      renderColumn: (row) => {
        const { boxOffice, awards } = figures(row);
        return <SplitBar boxOffice={boxOffice} awards={awards} scale={scale} />;
      },
    },
  ];
};

const countColumn = (
  key: "points" | "boxOffice" | "awards",
  label: string,
): ColumnDef<MFLNewMemberFilm> => ({
  key,
  label,
  sortKey: key,
  customSort: (a, b) => compareNullable(a[key], b[key]),
  renderColumn: (film) => {
    const value = film[key];
    return value === null ? emptyCell : value.toLocaleString();
  },
});

export const mflNewRosterColumns: ColumnDef<MFLNewMemberFilm>[] = [
  {
    key: "vultureTitle",
    label: "Film",
    sortKey: "vultureTitle",
    customSort: (a, b) => a.vultureTitle.localeCompare(b.vultureTitle),
    renderColumn: (film) =>
      film.filmSlug ? (
        <Link to={`/mfl-new/film/${film.filmSlug}`}>{film.vultureTitle}</Link>
      ) : (
        film.vultureTitle
      ),
  },
  {
    key: "price",
    label: "Price",
    sortKey: "price",
    customSort: (a, b) => compareNullable(a.price, b.price),
    renderColumn: ({ price }) => (price === null ? emptyCell : `$${price}`),
  },
  countColumn("points", "Points"),
  countColumn("boxOffice", "Box office"),
  countColumn("awards", "Awards"),
  {
    key: "thisWeek",
    label: "This week",
    sortKey: "thisWeek",
    customSort: (a, b) => compareNullable(a.thisWeek, b.thisWeek),
    renderColumn: ({ thisWeek }) => gainOrEmpty(thisWeek),
  },
];
