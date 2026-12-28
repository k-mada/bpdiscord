export const WRAPPED_VERSION = 2;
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
  /** Members who rated it. */
  members: number;
  ours: number;
  letterboxd: number;
}

/** Thresholds the metrics apply. The generator writes them into the file, so the page states what the SQL did. */
export interface WrappedRules {
  /** A busiest day names its top film only when that film led the day outright with this many logs. */
  dayFilmMinLogs: number;
  /** Release decades before this one pool into one "Before" bucket and get no top film. */
  firstDecade: number;
  genres: { minGenreLogs: number; minFilmRatings: number };
  /** Ratings at or below `low` and at or above `high` are the two camps. */
  divisive: { minRaters: number; low: number; high: number };
  /** Members who logged a film, needed for Film of the Year, the Hater Division and `solo.wide`. */
  rankedMinMembers: number;
  lbMinRaters: number;
}

export const WRAPPED_RULES: WrappedRules = {
  dayFilmMinLogs: 3,
  firstDecade: 1920,
  genres: { minGenreLogs: 150, minFilmRatings: 8 },
  divisive: { minRaters: 10, low: 2, high: 4 },
  rankedMinMembers: 10,
  lbMinRaters: 15,
};

/** The generated Wrapped data file. Written by `yarn wrapped:generate`, read by `/wrapped-<year>`. */
export interface Wrapped {
  version: typeof WRAPPED_VERSION;
  year: number;
  dataThrough: string;
  rules: WrappedRules;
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
  /** `wide`: films logged by at least `rules.rankedMinMembers` members. */
  solo: { films: number; solo: number; wide: number; members: number; membersWithSolo: number; medianSolo: number };
  directors: {
    names: string[];
    face: string | null;
    logs: number;
    films: number;
    members: number;
    /** Null when none of the director's logs in the year carry a rating. */
    avg: number | null;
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

/** List sizes the slides are laid out for; the metrics use them as LIMITs. */
export const WRAPPED_SIZES = { introPosters: 72, top: 5, genres: 10, languages: 7, lbEachWay: 3, actors: 8 } as const;

const { introPosters, top, genres, languages, lbEachWay } = WRAPPED_SIZES;
const EXACT_LENGTHS: [string, (w: Wrapped) => unknown[], number][] = [
  ["intro.posters", (w) => w.intro.posters, introPosters],
  ["rewatch.top", (w) => w.rewatch.top, top],
  ["when.months", (w) => w.when.months, 12],
  ["when.weekdays", (w) => w.when.weekdays, 7],
  ["days", (w) => w.days, top],
  ["opening", (w) => w.opening, top],
  ["genres.top", (w) => w.genres.top, genres],
  ["lang.top", (w) => w.lang.top, languages],
  ["directors", (w) => w.directors, top],
  ["divisive", (w) => w.divisive, top],
  ["lb.more", (w) => w.lb.more, lbEachWay],
  ["lb.less", (w) => w.lb.less, lbEachWay],
  ["hater", (w) => w.hater, top],
  ["foty", (w) => w.foty, top],
];
const MIN_ACTORS = WRAPPED_SIZES.actors;

const NULLABLE_KEYS = new Set(["poster", "face", "film"]);
const isNullable = (path: string) =>
  NULLABLE_KEYS.has(path.slice(path.lastIndexOf(".") + 1)) || /^directors\[\d+\]\.avg$/.test(path);

function walk(value: unknown, path: string): void {
  if (value === undefined) throw new Error(`${path}: missing`);
  if (value === null && !isNullable(path)) {
    throw new Error(`${path}: null`);
  }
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

function assertRules(rules: WrappedRules): void {
  // The solo slide splits films into 1, 2 to (rankedMinMembers - 1) and rankedMinMembers+ members.
  if (rules.rankedMinMembers < 3) throw new Error("rules.rankedMinMembers: must be at least 3");
  // It also says the ranked slides use only those films; every rater is a member.
  if (rules.divisive.minRaters < rules.rankedMinMembers || rules.lbMinRaters < rules.rankedMinMembers) {
    throw new Error("rules: divisive.minRaters and lbMinRaters must be at least rankedMinMembers");
  }
  if (rules.divisive.low >= rules.divisive.high) throw new Error("rules.divisive: low must be below high");
  if (rules.firstDecade % 10 !== 0) throw new Error("rules.firstDecade: must be a multiple of 10");
}

/** Throws with the failing path when the file would render a broken or short slide. */
export function assertWrapped(w: Wrapped): void {
  if (w.version !== WRAPPED_VERSION) throw new Error(`version: expected ${WRAPPED_VERSION}, got ${w.version}`);
  walk(w, "");
  for (const [path, get, expected] of EXACT_LENGTHS) {
    const got = get(w).length;
    if (got !== expected) throw new Error(`${path}: expected ${expected}, got ${got}`);
  }
  assertRules(w.rules);
  if (w.actors.length < MIN_ACTORS) {
    throw new Error(`actors: expected at least ${MIN_ACTORS}, got ${w.actors.length}`);
  }
}
