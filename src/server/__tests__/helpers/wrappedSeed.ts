import { inArray } from "drizzle-orm";

import { db } from "../../db";
import {
  agActedIn,
  agActors,
  agFilmDirectors,
  agFilms,
  films,
  mflFilms,
  userDiaryEntries,
  users,
} from "../../db/schema";
import { WRAPPED_RULES, type WrappedRules } from "../../../shared/wrapped";
import { ODYSSEY_SLUG } from "../../wrapped/editions/2026";
import type { Tx } from "../../wrapped/base";

export const WRAPPED_YEAR = 2026;

export const runMetric = <T>(metric: (tx: Tx, year: number, rules: WrappedRules) => Promise<T>): Promise<T> =>
  db.transaction((tx) => metric(tx, WRAPPED_YEAR, WRAPPED_RULES));
export const WRAPPED_AG_IDS = [930001, 930002, 930003, 930005, 930010];
export const WRAPPED_PEOPLE_IDS = [940001, 940002, 940003, 940004, 940005, 950001, 950002, 950003];

const movieLink = (id: number) => `https://www.themoviedb.org/movie/${id}/`;

type Entry = typeof userDiaryEntries.$inferInsert;
let nextViewing = 1;
const log = (lbusername: string, filmSlug: string, watchedOn: string, extra: Partial<Entry> = {}): Entry => ({
  viewingId: nextViewing++,
  lbusername,
  filmSlug,
  watchedOn,
  ...extra,
});

async function seed(label: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error) error.message = `Wrapped seed failed: ${label}: ${error.message}`;
    throw error;
  }
}

export async function resetWrappedAgRows(): Promise<void> {
  await db.delete(agActedIn).where(inArray(agActedIn.movieTmdbId, WRAPPED_AG_IDS));
  await db.delete(agActors).where(inArray(agActors.tmdbId, WRAPPED_PEOPLE_IDS));
  await db.delete(agFilms).where(inArray(agFilms.tmdbId, WRAPPED_AG_IDS));
}

/**
 * Members wm1–wm3 are Discord, wnd is not. wf-d has no TMDB row, wf-e has no runtime, wf-tv is TV.
 * The activity tests' expected numbers are derived from exactly these rows.
 */
export async function seedWrappedFixture(): Promise<void> {
  nextViewing = 1;
  await seed("users", () =>
    db.insert(users).values([
      { lbusername: "wm1" },
      { lbusername: "wm2" },
      { lbusername: "wm3" },
      { lbusername: "wnd", isDiscord: false },
    ]),
  );
  await seed("ag_films", () =>
    db.insert(agFilms).values([
      { tmdbId: 930001, title: "Film A", posterPath: "/a.jpg", runtimeMin: 120, releaseYear: 2026, genres: ["Drama"], originalLanguage: "en" },
      { tmdbId: 930002, title: "Film B", posterPath: "/b.jpg", runtimeMin: 90, releaseYear: 1931, genres: ["Drama", "Horror"], originalLanguage: "ja" },
      { tmdbId: 930003, title: "Film C", posterPath: "/c.jpg", runtimeMin: 100, releaseYear: 2025, originalLanguage: "zh" },
      { tmdbId: 930005, title: "Film E", posterPath: null, runtimeMin: null, releaseYear: 2026, originalLanguage: "cn" },
    ]),
  );
  await seed("Films", () =>
    db.insert(films).values([
      { filmSlug: "wf-a", title: "Film A", tmdbLink: movieLink(930001), releaseYear: 2026 },
      { filmSlug: "wf-b", title: "Film B", tmdbLink: movieLink(930002), releaseYear: 1931 },
      { filmSlug: "wf-c", title: "Film C", tmdbLink: movieLink(930003), releaseYear: 2025 },
      { filmSlug: "wf-e", title: "Film E", tmdbLink: movieLink(930005), releaseYear: 2026 },
      { filmSlug: "wf-tv", title: "A Show", tmdbLink: "https://www.themoviedb.org/tv/12/" },
    ]),
  );
  await seed("MFLFilms", () =>
    db.insert(mflFilms).values([{ filmSlug: "wf-a", title: "Film A", releaseDate: "2026-07-17" }]),
  );
  await seed("diary", () =>
    db.insert(userDiaryEntries).values([
      log("wm1", "wf-a", "2026-02-14", { rating: 4, hasReview: true }),
      log("wm1", "wf-a", "2026-07-18", { rating: 4.5, rewatch: true }),
      log("wm1", "wf-b", "2026-02-14", { rating: 2 }),
      log("wm1", "wf-c", "2025-12-31", { rating: 5 }),
      log("wm2", "wf-a", "2026-02-14", { rating: 3 }),
      log("wm2", "wf-d", "2026-03-01"),
      log("wm2", "wf-d", "2026-03-02", { rewatch: true }),
      log("wm2", "wf-tv", "2026-03-01", { rating: 5 }),
      log("wm3", "wf-b", "2026-07-18", { rating: 1, hasReview: true }),
      log("wm3", "wf-e", "2026-12-23"),
      log("wnd", "wf-a", "2026-02-14", { rating: 0.5 }),
    ]),
  );
}

/**
 * Adds directors 950001 + 950002 (a team on wf-a only) and 950003 (wf-b), and actors: 940001 and
 * 940005 tie on wf-a, 940002 is billed 16th, 940003 is on wf-b, 940004 is only in the Odyssey.
 */
export async function seedPeopleFixture(): Promise<void> {
  await seed("odyssey", async () => {
    await db.insert(agFilms).values({ tmdbId: 930010, title: "The Odyssey", posterPath: "/o.jpg", releaseYear: 2026 });
    await db.insert(films).values({ filmSlug: ODYSSEY_SLUG, title: "The Odyssey", tmdbLink: movieLink(930010), releaseYear: 2026 });
    await db.insert(userDiaryEntries).values([
      log("wm1", ODYSSEY_SLUG, "2026-07-17"),
      log("wm2", ODYSSEY_SLUG, "2026-07-17"),
      log("wm3", ODYSSEY_SLUG, "2026-07-17"),
      log("wm3", ODYSSEY_SLUG, "2026-07-20", { rewatch: true }),
    ]);
  });
  await seed("directors", () =>
    db.insert(agFilmDirectors).values([
      { movieTmdbId: 930001, personTmdbId: 950001, name: "Dir One" },
      { movieTmdbId: 930001, personTmdbId: 950002, name: "Dir Two" },
      { movieTmdbId: 930002, personTmdbId: 950003, name: "Dir Three" },
    ]),
  );
  await seed("actors", async () => {
    await db.insert(agActors).values([
      { tmdbId: 940001, name: "Actor One", profilePath: "/1.jpg" },
      { tmdbId: 940002, name: "Actor Billed Late" },
      { tmdbId: 940003, name: "Actor Three" },
      { tmdbId: 940004, name: "Odyssey Only" },
      { tmdbId: 940005, name: "Actor Five" },
    ]);
    await db.insert(agActedIn).values([
      { actorTmdbId: 940001, movieTmdbId: 930001, billingOrder: 0 },
      { actorTmdbId: 940005, movieTmdbId: 930001, billingOrder: 2 },
      { actorTmdbId: 940002, movieTmdbId: 930001, billingOrder: 15 },
      { actorTmdbId: 940003, movieTmdbId: 930002, billingOrder: 1 },
      { actorTmdbId: 940004, movieTmdbId: 930010, billingOrder: 0 },
    ]);
  });
}

export interface RatedFilm {
  slug: string;
  ratings: number[];
  releaseYear?: number;
  lbRating?: number;
}

/** One log per rating, each by a different Discord member r01, r02, …; no TMDB rows. */
export async function seedRatedFilms(list: RatedFilm[]): Promise<void> {
  nextViewing = 1;
  const raters = Math.max(...list.map((f) => f.ratings.length));
  const rater = (i: number) => `r${String(i + 1).padStart(2, "0")}`;
  await seed("raters", () => db.insert(users).values(Array.from({ length: raters }, (_, i) => ({ lbusername: rater(i) }))));
  await seed("rated Films", () =>
    db.insert(films).values(
      list.map((f) => ({ filmSlug: f.slug, title: f.slug.toUpperCase(), releaseYear: f.releaseYear ?? 2026, lbRating: f.lbRating })),
    ),
  );
  await seed("rated diary", () =>
    db.insert(userDiaryEntries).values(
      list.flatMap((f) => f.ratings.map((rating, i) => log(rater(i), f.slug, "2026-05-01", { rating }))),
    ),
  );
}
