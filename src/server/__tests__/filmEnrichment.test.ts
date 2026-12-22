import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from "vitest";
import axios, { AxiosError, type AxiosInstance } from "axios";
import { asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import {
  agActedIn,
  agActors,
  agFilmDirectors,
  agFilms,
  films,
  tmdbMissingMovies,
  userDiaryEntries,
  users,
} from "../db/schema";
import { ensureActor, ensureMovieWithCast, setTmdbTimeout } from "../controllers/graphController";
import { enrichOne, parseArgs, planEnrichment } from "../scripts/enrichFilms";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const FILM = 920001;
const OTHER_FILM = 920002;
const ACTOR = 920101;
const LOW_ACTOR = 920102;
const HIGH_ACTOR = 920103;
const ACTOR_IDS = [ACTOR, LOW_ACTOR, HIGH_ACTOR];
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
  await db.delete(agActors).where(inArray(agActors.tmdbId, ACTOR_IDS));
  await db.delete(agFilms).where(inArray(agFilms.tmdbId, FILM_IDS));
  await db.delete(tmdbMissingMovies).where(inArray(tmdbMissingMovies.tmdbId, FILM_IDS));
};

const notFound = () => Object.assign(new AxiosError("Not Found"), { response: { status: 404 } });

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

    const castMember = (id: number, order: number) => ({
      id, name: `Actor ${id}`, profile_path: null, popularity: 1, character: null, order,
    });
    const lockWaiters = async () => {
      const [row] = await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock'`,
      );
      return row.n;
    };

    it("upserts cast in id order, so a transaction holding a lower id cannot deadlock it", async () => {
      await db.insert(agActors).values([
        { tmdbId: LOW_ACTOR, name: "Low" },
        { tmdbId: HIGH_ACTOR, name: "High" },
      ]);
      tmdbGet.mockResolvedValueOnce({
        data: movieResponse({ credits: { cast: [castMember(HIGH_ACTOR, 0), castMember(LOW_ACTOR, 1)], crew: [] } }),
      });
      let fetch: Promise<unknown> | undefined;
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1 FROM ag_actors WHERE tmdb_id = ${LOW_ACTOR} FOR UPDATE`);
        fetch = ensureMovieWithCast(FILM);
        await vi.waitFor(async () => expect(await lockWaiters()).toBeGreaterThan(0), { timeout: 5000 });
        await tx.execute(sql`UPDATE ag_actors SET name = 'High 2' WHERE tmdb_id = ${HIGH_ACTOR}`);
      });

      await expect(fetch).resolves.toMatchObject({ tmdbId: FILM });
    });

    it("locks cast before the film, the same order as an actor fetch, so the two cannot deadlock", async () => {
      await db.insert(agActors).values({ tmdbId: LOW_ACTOR, name: "Low" });
      await db.insert(agFilms).values({ tmdbId: FILM, title: "Old" });
      tmdbGet.mockResolvedValueOnce({
        data: movieResponse({ credits: { cast: [castMember(LOW_ACTOR, 0)], crew: [] } }),
      });

      let fetch: Promise<unknown> | undefined;
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT 1 FROM ag_actors WHERE tmdb_id = ${LOW_ACTOR} FOR UPDATE`);
        fetch = ensureMovieWithCast(FILM);
        await vi.waitFor(async () => expect(await lockWaiters()).toBeGreaterThan(0), { timeout: 5000 });
        await tx.execute(sql`UPDATE ag_films SET title = 'Old 2' WHERE tmdb_id = ${FILM}`);
      });

      await expect(fetch).resolves.toMatchObject({ tmdbId: FILM });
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
        notOnTmdb: 0,
      });
    });

    it("skips ids TMDB answered 404 for unless asked to retry them", async () => {
      await db.insert(tmdbMissingMovies).values({ tmdbId: FILM });

      expect(await planEnrichment(2026)).toMatchObject({ tmdbIds: [], notOnTmdb: 1 });
      expect((await planEnrichment(2026, { retryMissing: true })).tmdbIds).toEqual([FILM]);
    });

    it("keeps a slug that is only digits apart from the film with that TMDB id", async () => {
      await db.insert(userDiaryEntries).values({
        viewingId: 9,
        lbusername: "member",
        filmSlug: String(FILM),
        watchedOn: "2026-06-01",
      });
      expect(await planEnrichment(2026)).toMatchObject({ tmdbIds: [FILM], noTmdbId: 3 });
    });

    it("includes films with no ag_films row yet", async () => {
      expect((await planEnrichment(2025)).tmdbIds).toEqual([920004]);
    });
  });

  describe("enrichOne", () => {
    it("uses the timeout a batch script sets, not the request path's", async () => {
      setTmdbTimeout(20_000);
      try {
        tmdbGet.mockResolvedValueOnce({ data: movieResponse() });
        await enrichOne(FILM);
        expect(vi.mocked(axios.create).mock.lastCall?.[0]).toMatchObject({ timeout: 20_000 });
      } finally {
        setTmdbTimeout(5_000);
      }
    });

    const missingIds = async () =>
      (await db.select().from(tmdbMissingMovies)).map((r) => r.tmdbId);

    it("records a TMDB 404 instead of failing, and clears it once the id resolves", async () => {
      tmdbGet.mockRejectedValueOnce(notFound());
      expect(await enrichOne(FILM)).toBe("not_on_tmdb");
      expect(await missingIds()).toEqual([FILM]);

      tmdbGet.mockResolvedValueOnce({ data: movieResponse() });
      expect(await enrichOne(FILM, { retryMissing: true })).toBe("enriched");
      expect(await missingIds()).toEqual([]);
    });

    it("fails a film whose write does not show in the database", async () => {
      await db.execute(sql`
        CREATE FUNCTION public.test_drop_details() RETURNS trigger LANGUAGE plpgsql AS
          $$ BEGIN NEW.details_fetched := false; RETURN NEW; END $$`);
      await db.execute(sql`
        CREATE TRIGGER drop_details BEFORE INSERT OR UPDATE ON ag_films
          FOR EACH ROW EXECUTE FUNCTION public.test_drop_details()`);
      try {
        tmdbGet.mockResolvedValueOnce({ data: movieResponse() });
        await expect(enrichOne(FILM)).rejects.toThrow(
          /write did not persist: returned details_fetched=false .*stored details_fetched=false/,
        );
      } finally {
        await db.execute(sql`DROP TRIGGER drop_details ON ag_films`);
        await db.execute(sql`DROP FUNCTION public.test_drop_details()`);
      }
    });

    it("still throws other errors", async () => {
      tmdbGet.mockRejectedValueOnce(new Error("TMDB down"));
      await expect(enrichOne(FILM)).rejects.toThrow("TMDB down");
      expect(await missingIds()).toEqual([]);
    });
  });

  describe("parseArgs", () => {
    it("asks for confirmation unless --yes, so the diary backfill can chain it", () => {
      expect(parseArgs(["--year", "2026"])).toMatchObject({ year: 2026, yes: false });
      expect(parseArgs(["--year", "2026", "--yes"]).yes).toBe(true);
      expect(parseArgs(["-y"]).yes).toBe(true);
    });
  });
});
