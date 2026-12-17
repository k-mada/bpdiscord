import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from "vitest";
import axios, { type AxiosInstance } from "axios";
import { asc, eq, inArray } from "drizzle-orm";

import { db } from "../db";
import {
  agActedIn,
  agActors,
  agFilmDirectors,
  agFilms,
  films,
  userDiaryEntries,
  users,
} from "../db/schema";
import { ensureActor, ensureMovieWithCast } from "../controllers/graphController";
import { planEnrichment } from "../scripts/enrichFilms";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const FILM = 920001;
const OTHER_FILM = 920002;
const ACTOR = 920101;
const DIRECTOR = 920201;
const CO_DIRECTOR = 920202;
const FILM_IDS = [FILM, OTHER_FILM, 920003, 920004];

const tmdbGet = vi.fn();
vi.spyOn(axios, "create").mockReturnValue({ get: tmdbGet } as unknown as AxiosInstance);

const movieResponse = (overrides: Record<string, unknown> = {}) => ({
  id: FILM,
  title: "Enriched",
  release_date: "2026-02-01",
  poster_path: null,
  overview: null,
  popularity: 1,
  vote_average: 7,
  runtime: 101,
  original_language: "ko",
  production_countries: [{ iso_3166_1: "KR" }, { iso_3166_1: "FR" }],
  genres: [{ id: 18, name: "Drama" }],
  credits: {
    cast: [{ id: ACTOR, name: "Lead", profile_path: null, popularity: 1, character: "X", order: 0 }],
    crew: [
      { id: DIRECTOR, name: "Dir One", job: "Director" },
      { id: DIRECTOR, name: "Dir One", job: "Director" },
      { id: CO_DIRECTOR, name: "Writer", job: "Screenplay" },
    ],
  },
  ...overrides,
});

const directorsOf = (tmdbId: number) =>
  db
    .select({ id: agFilmDirectors.personTmdbId, name: agFilmDirectors.name })
    .from(agFilmDirectors)
    .where(eq(agFilmDirectors.movieTmdbId, tmdbId))
    .orderBy(asc(agFilmDirectors.personTmdbId));

const filmRow = async (tmdbId: number) => {
  const [row] = await db.select().from(agFilms).where(eq(agFilms.tmdbId, tmdbId));
  return row;
};

const resetAgRows = async () => {
  await db.delete(agActedIn).where(inArray(agActedIn.movieTmdbId, FILM_IDS));
  await db.delete(agActors).where(eq(agActors.tmdbId, ACTOR));
  await db.delete(agFilms).where(inArray(agFilms.tmdbId, FILM_IDS));
};

describe("film enrichment", () => {
  beforeAll(() => {
    assertTestEnvironment();
    process.env.TMDB_READ_API_TOKEN ??= "test-token";
  });
  beforeEach(async () => {
    tmdbGet.mockReset();
    await cleanDatabase();
    await resetAgRows();
  });
  afterAll(async () => {
    await cleanDatabase();
    await resetAgRows();
    await closeDatabase();
  });

  describe("ensureMovieWithCast", () => {
    it("stores runtime, language, countries and deduped directors on a full fetch", async () => {
      tmdbGet.mockResolvedValueOnce({ data: movieResponse() });

      await ensureMovieWithCast(FILM);

      expect(await filmRow(FILM)).toMatchObject({
        runtimeMin: 101,
        originalLanguage: "ko",
        countries: ["KR", "FR"],
        castFullyFetched: true,
        detailsFetched: true,
      });
      expect(await directorsOf(FILM)).toEqual([{ id: DIRECTOR, name: "Dir One" }]);
    });

    it("stores TMDB's runtime 0 and empty language as NULL", async () => {
      tmdbGet.mockResolvedValueOnce({
        data: movieResponse({ runtime: 0, original_language: "", production_countries: undefined }),
      });

      await ensureMovieWithCast(FILM);

      expect(await filmRow(FILM)).toMatchObject({
        runtimeMin: null,
        originalLanguage: null,
        countries: [],
        detailsFetched: true,
      });
    });

    it("refetches a cast-only film once to add details, then serves it from the DB", async () => {
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old", castFullyFetched: true });
      tmdbGet.mockResolvedValueOnce({ data: movieResponse() });

      await ensureMovieWithCast(FILM);
      expect(await filmRow(FILM)).toMatchObject({ title: "Enriched", detailsFetched: true });

      await ensureMovieWithCast(FILM);
      expect(tmdbGet).toHaveBeenCalledTimes(1);
    });

    it("serves a cast-only film from the DB when the TMDB refetch fails", async () => {
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old", castFullyFetched: true });
      tmdbGet.mockRejectedValueOnce(new Error("TMDB down"));
      const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      const movie = await ensureMovieWithCast(FILM);

      expect(movie).toMatchObject({ title: "Old", detailsFetched: false, cast: [] });
      consoleSpy.mockRestore();
    });

    it("throws for a cast-only film when the caller opts out of the cache fallback", async () => {
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old", castFullyFetched: true });
      tmdbGet.mockRejectedValueOnce(new Error("TMDB down"));

      await expect(ensureMovieWithCast(FILM, { fallbackToCache: false })).rejects.toThrow("TMDB down");
    });

    it("still throws when TMDB fails for a film with no cached cast", async () => {
      tmdbGet.mockRejectedValueOnce(new Error("TMDB down"));
      await expect(ensureMovieWithCast(FILM)).rejects.toThrow("TMDB down");
    });

    it("tolerates directors written by a concurrent fetch the SELECT did not see", async () => {
      tmdbGet.mockImplementationOnce(async () => {
        await db.insert(agFilms).values({ tmdbId: FILM, title: "Racer" });
        await db.insert(agFilmDirectors).values({ movieTmdbId: FILM, personTmdbId: DIRECTOR, name: "Dir One" });
        return { data: movieResponse() };
      });

      await ensureMovieWithCast(FILM);

      expect(await directorsOf(FILM)).toEqual([{ id: DIRECTOR, name: "Dir One" }]);
    });

    it("replaces the director set on a refetch", async () => {
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old" });
      await db.insert(agFilmDirectors).values({ movieTmdbId: FILM, personTmdbId: CO_DIRECTOR, name: "Stale" });
      tmdbGet.mockResolvedValueOnce({ data: movieResponse() });

      await ensureMovieWithCast(FILM);

      expect(await directorsOf(FILM)).toEqual([{ id: DIRECTOR, name: "Dir One" }]);
    });

    it("clears all directors when TMDB lists none", async () => {
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old" });
      await db.insert(agFilmDirectors).values({ movieTmdbId: FILM, personTmdbId: CO_DIRECTOR, name: "Stale" });
      tmdbGet.mockResolvedValueOnce({ data: movieResponse({ credits: { cast: [], crew: [] } }) });

      await ensureMovieWithCast(FILM);

      expect(await directorsOf(FILM)).toEqual([]);
    });

    it("keeps details when a later lightweight actor upsert touches the film", async () => {
      tmdbGet.mockResolvedValueOnce({ data: movieResponse() });
      await ensureMovieWithCast(FILM);
      await db.update(agActors).set({ fullyFetched: false }).where(eq(agActors.tmdbId, ACTOR));

      tmdbGet.mockResolvedValueOnce({
        data: {
          id: ACTOR,
          name: "Lead",
          profile_path: null,
          popularity: 1,
          birthday: null,
          biography: null,
          place_of_birth: null,
          movie_credits: { cast: [{ id: FILM, title: "Enriched", release_date: "2026-02-01", order: 0 }] },
        },
      });
      await ensureActor(ACTOR);

      expect(await filmRow(FILM)).toMatchObject({
        runtimeMin: 101,
        countries: ["KR", "FR"],
        detailsFetched: true,
      });
      expect(await directorsOf(FILM)).toHaveLength(1);
    });
  });

  describe("planEnrichment", () => {
    beforeEach(async () => {
      await db.insert(users).values([
        { lbusername: "member" },
        { lbusername: "outsider", isDiscord: false },
      ]);
      await db.insert(films).values([
        { filmSlug: "needs-details", tmdbLink: `https://www.themoviedb.org/movie/${FILM}/` },
        { filmSlug: "needs-details-dupe", tmdbLink: `https://www.themoviedb.org/movie/${FILM}/` },
        { filmSlug: "enriched", tmdbLink: `https://www.themoviedb.org/movie/${OTHER_FILM}/` },
        { filmSlug: "series", tmdbLink: "https://www.themoviedb.org/tv/1399/" },
        { filmSlug: "outsider-only", tmdbLink: "https://www.themoviedb.org/movie/920003/" },
        { filmSlug: "last-year", tmdbLink: "https://www.themoviedb.org/movie/920004/" },
      ]);
      await db.insert(agFilms).values([
        { tmdbId: FILM, title: "Cast only", castFullyFetched: true },
        { tmdbId: OTHER_FILM, title: "Done", castFullyFetched: true, detailsFetched: true },
      ]);
      const entry = (viewingId: number, filmSlug: string, watchedOn = "2026-06-01", lbusername = "member") => ({
        viewingId,
        lbusername,
        filmSlug,
        watchedOn,
      });
      await db.insert(userDiaryEntries).values([
        entry(1, "needs-details"),
        entry(2, "needs-details", "2026-12-31"),
        entry(3, "needs-details-dupe"),
        entry(4, "enriched"),
        entry(5, "series"),
        entry(6, "no-films-row"),
        entry(7, "outsider-only", "2026-06-01", "outsider"),
        entry(8, "last-year", "2025-12-31"),
      ]);
    });

    it("selects each member-logged movie of the year once and counts the rest", async () => {
      expect(await planEnrichment(2026)).toEqual({
        tmdbIds: [FILM],
        alreadyEnriched: 1,
        noTmdbId: 2,
      });
    });

    it("includes films with no ag_films row yet", async () => {
      expect((await planEnrichment(2025)).tmdbIds).toEqual([920004]);
    });
  });
});
