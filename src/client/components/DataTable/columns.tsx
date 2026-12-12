import { Link } from "react-router-dom";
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
import { compareNullable, formatReleaseDate } from "../../utilities";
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
export const gainOrEmpty = (n: number | null) =>
  n ? `${n > 0 ? "+" : ""}${n.toLocaleString()}` : emptyCell;

const mflNewBaseColumns: ColumnDef<MFLNewStandingsRow>[] = [
  {
    key: "rank",
    label: "#",
    sortKey: "rank",
    customSort: (a, b) => a.rank - b.rank,
  },
  {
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
  },
  {
    key: "displayName",
    label: "Member",
    sortKey: "displayName",
    customSort: (a, b) => a.displayName.localeCompare(b.displayName),
    renderColumn: (row) => (
      <Link to={`/mfl-new/member/${row.playerId}`}>{row.displayName}</Link>
    ),
  },
  {
    key: "officialTotal",
    label: "Official",
    sortKey: "officialTotal",
    customSort: (a, b) => a.officialTotal - b.officialTotal,
    renderColumn: (row) => row.officialTotal.toLocaleString(),
  },
];

const pct = (value: number, of: number) => `${of > 0 ? (value / of) * 100 : 0}%`;

const SplitBar = ({ row, scale }: { row: MFLNewStandingsRow; scale: number }) => {
  const boxOffice = row.boxOffice ?? 0;
  const awards = row.awards ?? 0;
  return (
    <span
      role="img"
      aria-label={`${boxOffice} box office, ${awards} awards`}
      className="flex h-2 w-32 overflow-hidden rounded-full bg-letterboxd-bg-tertiary"
    >
      <span className="bg-letterboxd-accent" style={{ width: pct(boxOffice, scale) }} />
      <span className="bg-letterboxd-warning" style={{ width: pct(awards, scale) }} />
    </span>
  );
};

/** Standings columns; the box-office columns (bars scaled to `scale`) only once box office is ingested. */
export const mflNewStandingsColumns = (
  scale: number | null,
): ColumnDef<MFLNewStandingsRow>[] =>
  scale === null
    ? mflNewBaseColumns
    : [
        ...mflNewBaseColumns,
        {
          key: "thisWeek",
          label: "This week",
          sortKey: "thisWeek",
          customSort: (a, b) => compareNullable(a.thisWeek, b.thisWeek),
          renderColumn: ({ thisWeek }) => gainOrEmpty(thisWeek),
        },
        {
          key: "split",
          label: "Split",
          sortKey: "boxOffice",
          customSort: (a, b) => compareNullable(a.boxOffice, b.boxOffice),
          renderColumn: (row) => <SplitBar row={row} scale={scale} />,
        },
      ];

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
  {
    key: "points",
    label: "Points",
    sortKey: "points",
    customSort: (a, b) => compareNullable(a.points, b.points),
    renderColumn: ({ points }) =>
      points === null ? emptyCell : points.toLocaleString(),
  },
  {
    key: "boxOffice",
    label: "Box office",
    sortKey: "boxOffice",
    customSort: (a, b) => compareNullable(a.boxOffice, b.boxOffice),
    renderColumn: ({ boxOffice }) =>
      boxOffice === null ? emptyCell : boxOffice.toLocaleString(),
  },
  {
    key: "awards",
    label: "Awards",
    sortKey: "awards",
    customSort: (a, b) => compareNullable(a.awards, b.awards),
    renderColumn: ({ awards }) => (awards === null ? emptyCell : awards.toLocaleString()),
  },
  {
    key: "thisWeek",
    label: "This week",
    sortKey: "thisWeek",
    customSort: (a, b) => compareNullable(a.thisWeek, b.thisWeek),
    renderColumn: ({ thisWeek }) => gainOrEmpty(thisWeek),
  },
];
