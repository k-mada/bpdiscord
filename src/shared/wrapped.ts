export const WRAPPED_VERSION = 1;
export const ODYSSEY_SLUG = "the-odyssey-2026";

/** A film as the page shows it. `poster` is a TMDB path, or null when the film has no TMDB row. */
export interface FilmRef {
  slug: string;
  title: string;
  poster: string | null;
}

interface RankedFilm extends FilmRef {
  members: number;
  ratings: number[];
  avg: number;
}

interface GapFilm extends FilmRef {
  ours: number;
  letterboxd: number;
}

/** The generated Wrapped data file. Written by `yarn wrapped:generate`, read by `/wrapped-<year>`. */
export interface Wrapped {
  version: typeof WRAPPED_VERSION;
  year: number;
  dataThrough: string;
  intro: { posters: string[] };
  hours: { hours: number; members: number };
  ratings: { ratings: number; reviews: number; logs: number; reviewers: number; members: number };
  rewatch: { rewatches: number; logs: number; top: (FilmRef & { rewatches: number; members: number })[] };
  heat: { date: string; logs: number; members: number }[];
  when: { months: number[]; weekdays: number[] };
  days: { date: string; members: number; logs: number; film: (FilmRef & { logs: number }) | null }[];
  opening: (FilmRef & { releaseDate: string; logs: number })[];
  decades: {
    logs: { decade: number; logs: number }[];
    oldestYear: number;
    top: (FilmRef & { decade: number; logs: number })[];
  };
  genres: {
    logs: number;
    top: { genre: string; logs: number; film: FilmRef | null }[];
    highest: { genre: string; avg: number; logs: number };
    lowest: { genre: string; avg: number; logs: number };
  };
  lang: {
    logs: number;
    allLogs: number;
    films: number;
    languages: number;
    top: { code: string; logs: number; film: FilmRef & { logs: number } }[];
    other: { languages: number; logs: number; film: (FilmRef & { logs: number; code: string }) | null };
  };
  solo: { films: number; solo: number; tenPlus: number; members: number; membersWithSolo: number; medianSolo: number };
  directors: {
    names: string[];
    face: string | null;
    logs: number;
    films: number;
    members: number;
    avg: number;
    topFilm: FilmRef & { logs: number };
  }[];
  actors: {
    rank: number;
    name: string;
    face: string | null;
    logs: number;
    films: number;
    members: number;
    topFilm: FilmRef & { logs: number };
  }[];
  rate: { stars: number; count: number; ratings: number; films: number; topFilm: FilmRef & { count: number; ratings: number } };
  divisive: (FilmRef & { ratings: number[] })[];
  lb: { films: number; below: number; more: GapFilm[]; less: GapFilm[] };
  hater: RankedFilm[];
  foty: RankedFilm[];
}

const EXACT_LENGTHS: [string, (w: Wrapped) => unknown[], number][] = [
  ["intro.posters", (w) => w.intro.posters, 72],
  ["rewatch.top", (w) => w.rewatch.top, 5],
  ["when.months", (w) => w.when.months, 12],
  ["when.weekdays", (w) => w.when.weekdays, 7],
  ["days", (w) => w.days, 5],
  ["opening", (w) => w.opening, 5],
  ["genres.top", (w) => w.genres.top, 10],
  ["lang.top", (w) => w.lang.top, 7],
  ["directors", (w) => w.directors, 5],
  ["divisive", (w) => w.divisive, 5],
  ["lb.more", (w) => w.lb.more, 3],
  ["lb.less", (w) => w.lb.less, 3],
  ["hater", (w) => w.hater, 5],
  ["foty", (w) => w.foty, 5],
];
const MIN_ACTORS = 8;

function walk(value: unknown, path: string): void {
  if (value === undefined) throw new Error(`${path}: missing`);
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`${path}: not a finite number`);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if ((key === "title" || key === "slug") && child === "") throw new Error(`${childPath}: empty`);
      walk(child, childPath);
    }
  }
}

/** Throws with the failing path when the file would render a broken or short slide. */
export function assertWrapped(w: Wrapped): void {
  walk(w, "");
  for (const [path, get, expected] of EXACT_LENGTHS) {
    const got = get(w).length;
    if (got !== expected) throw new Error(`${path}: expected ${expected}, got ${got}`);
  }
  if (w.actors.length < MIN_ACTORS) {
    throw new Error(`actors: expected at least ${MIN_ACTORS}, got ${w.actors.length}`);
  }
}
