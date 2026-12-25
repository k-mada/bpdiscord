import { inArray } from "drizzle-orm";

import { db } from "../../db";
import { agFilms, films, mflFilms, userDiaryEntries, users } from "../../db/schema";

export const WRAPPED_YEAR = 2026;
export const WRAPPED_AG_IDS = [930001, 930002, 930003, 930005];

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
    throw new Error(`Wrapped seed failed: ${label}: ${(error as Error).message}`);
  }
}

export async function resetWrappedAgRows(): Promise<void> {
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
      { tmdbId: 930001, title: "Film A", posterPath: "/a.jpg", runtimeMin: 120, releaseYear: 2026 },
      { tmdbId: 930002, title: "Film B", posterPath: "/b.jpg", runtimeMin: 90, releaseYear: 2026 },
      { tmdbId: 930003, title: "Film C", posterPath: "/c.jpg", runtimeMin: 100, releaseYear: 2025 },
      { tmdbId: 930005, title: "Film E", posterPath: null, runtimeMin: null, releaseYear: 2026 },
    ]),
  );
  await seed("Films", () =>
    db.insert(films).values([
      { filmSlug: "wf-a", title: "Film A", tmdbLink: movieLink(930001), releaseYear: 2026 },
      { filmSlug: "wf-b", title: "Film B", tmdbLink: movieLink(930002), releaseYear: 2026 },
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
