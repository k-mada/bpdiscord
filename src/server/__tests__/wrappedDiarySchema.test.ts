import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { inArray, sql } from "drizzle-orm";

import { db } from "../db";
import {
  agFilmDirectors,
  agFilms,
  films,
  userDiaryEntries,
  userDiarySyncs,
  users,
} from "../db/schema";

import { failure, pgCode } from "./helpers/pgErrors";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const AG_IDS = [910001, 910002];

const entry = (
  viewingId: number,
  filmSlug: string,
  overrides: Partial<typeof userDiaryEntries.$inferInsert> = {}
) => ({
  viewingId,
  lbusername: "diary_member",
  filmSlug,
  watchedOn: "2026-03-14",
  ...overrides,
});

const missingFilms = async (lbusername?: string) => {
  const call = lbusername ? sql`get_missing_films_for_user(${lbusername})` : sql`get_missing_films()`;
  const [row] = await db.execute<{ slugs: string[] }>(sql`SELECT ${call} AS slugs`);
  return [...row.slugs].sort();
};

const resetAgRows = async () => {
  await db.delete(agFilmDirectors).where(inArray(agFilmDirectors.movieTmdbId, AG_IDS));
  await db.delete(agFilms).where(inArray(agFilms.tmdbId, AG_IDS));
};

describe("wrapped diary and TMDB schema", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await resetAgRows();
    await db.insert(users).values([{ lbusername: "diary_member" }, { lbusername: "other_member" }]);
  });
  afterAll(async () => {
    await cleanDatabase();
    await resetAgRows();
    await closeDatabase();
  });

  describe("user_diary_entries", () => {
    it("accepts half-star ratings and NULL, rejects the 0 sentinel", async () => {
      await db.insert(userDiaryEntries).values([
        entry(1, "film-a", { rating: 0.5 }),
        entry(2, "film-a", { rating: 5, rewatch: true }),
        entry(3, "film-b", { rating: null }),
      ]);

      const err = await failure(db.insert(userDiaryEntries).values(entry(4, "film-c", { rating: 0 })));
      expect(pgCode(err)).toBe("23514");
    });

    it("rejects a member that is not in Users", async () => {
      const err = await failure(
        db.insert(userDiaryEntries).values(entry(1, "film-a", { lbusername: "nobody" }))
      );
      expect(pgCode(err)).toBe("23503");
    });

    it("follows a profile rename and goes with a profile delete", async () => {
      await db.insert(userDiaryEntries).values(entry(1, "film-a"));
      await db.insert(userDiarySyncs).values({ lbusername: "diary_member", year: 2026, status: "complete" });

      await db.execute(sql`UPDATE "Users" SET lbusername = 'renamed_member' WHERE lbusername = 'diary_member'`);
      const renamed = await db.execute<{ e: string; s: string }>(sql`
        SELECT (SELECT lbusername FROM user_diary_entries) AS e,
               (SELECT lbusername FROM user_diary_syncs) AS s`);
      expect(renamed[0]).toEqual({ e: "renamed_member", s: "renamed_member" });

      await db.execute(sql`DELETE FROM "Users" WHERE lbusername = 'renamed_member'`);
      const [left] = await db.execute<{ e: number; s: number }>(sql`
        SELECT (SELECT count(*)::int FROM user_diary_entries) AS e,
               (SELECT count(*)::int FROM user_diary_syncs) AS s`);
      expect(left).toEqual({ e: 0, s: 0 });
    });
  });

  describe("user_diary_syncs", () => {
    it("rejects an unknown status", async () => {
      const err = await failure(
        db.insert(userDiarySyncs).values({ lbusername: "diary_member", year: 2026, status: "done" })
      );
      expect(pgCode(err)).toBe("23514");
    });

    it("accepts a backdated pre-2000 diary year", async () => {
      await db.insert(userDiarySyncs).values({ lbusername: "diary_member", year: 1998, status: "complete" });
      const rows = await db.select().from(userDiarySyncs);
      expect(rows.map((r) => r.year)).toEqual([1998]);
    });
  });

  describe("missing films", () => {
    it("includes diary slugs with no Films row", async () => {
      await db.insert(films).values({ filmSlug: "scraped-film", title: "Scraped" });
      await db.execute(sql`
        INSERT INTO "UserFilms" (lbusername, film_slug) VALUES ('diary_member', 'grid-only')`);
      await db.insert(userDiaryEntries).values([
        entry(1, "scraped-film"),
        entry(2, "diary-only"),
        entry(3, "grid-only"),
      ]);

      expect(await missingFilms()).toEqual(["diary-only", "grid-only"]);
    });

    it("scopes the per-user variant to that member's grid and diary", async () => {
      await db.insert(userDiaryEntries).values([
        entry(1, "mine"),
        entry(2, "theirs", { lbusername: "other_member" }),
      ]);

      expect(await missingFilms("diary_member")).toEqual(["mine"]);
    });
  });

  describe("upsert_film_and_merge_duplicates", () => {
    it("moves diary rows from a merged slug to the canonical slug", async () => {
      const link = "https://www.themoviedb.org/movie/12345/";
      await db.insert(films).values([
        { filmSlug: "old-slug", title: "Film", tmdbLink: link },
        { filmSlug: "unrelated", title: "Other", tmdbLink: "https://www.themoviedb.org/movie/999/" },
      ]);
      await db.insert(userDiaryEntries).values([
        entry(1, "old-slug"),
        entry(2, "old-slug", { lbusername: "other_member", rewatch: true }),
        entry(3, "unrelated"),
      ]);

      const [merged] = await db.execute<{ n: number }>(sql`
        SELECT upsert_film_and_merge_duplicates(
          'new-slug', 'Film', 3.5::real, NULL, ${link}, NULL, NULL, 2020) AS n`);
      expect(merged.n).toBe(1);

      const rows = await db
        .select({ id: userDiaryEntries.viewingId, slug: userDiaryEntries.filmSlug })
        .from(userDiaryEntries)
        .orderBy(userDiaryEntries.viewingId);
      expect(rows).toEqual([
        { id: 1, slug: "new-slug" },
        { id: 2, slug: "new-slug" },
        { id: 3, slug: "unrelated" },
      ]);
    });
  });

  describe("Films.tmdb_id", () => {
    it("parses movie links and stays NULL for TV, the /tv/0 placeholder and missing links", async () => {
      await db.insert(films).values([
        { filmSlug: "movie", tmdbLink: "https://www.themoviedb.org/movie/603/" },
        { filmSlug: "movie-no-slash", tmdbLink: "https://www.themoviedb.org/movie/604" },
        { filmSlug: "series", tmdbLink: "https://www.themoviedb.org/tv/1399/" },
        { filmSlug: "placeholder", tmdbLink: "https://www.themoviedb.org/tv/0/" },
        { filmSlug: "unlinked" },
      ]);

      const rows = await db
        .select({ slug: films.filmSlug, tmdbId: films.tmdbId })
        .from(films)
        .orderBy(films.filmSlug);
      expect(rows).toEqual([
        { slug: "movie", tmdbId: 603 },
        { slug: "movie-no-slash", tmdbId: 604 },
        { slug: "placeholder", tmdbId: null },
        { slug: "series", tmdbId: null },
        { slug: "unlinked", tmdbId: null },
      ]);
    });
  });

  describe("ag_films details and directors", () => {
    it("starts unfetched with no countries, and drops directors with the film", async () => {
      await db.insert(agFilms).values({ tmdbId: AG_IDS[0], title: "Film" });
      await db.insert(agFilmDirectors).values({ movieTmdbId: AG_IDS[0], personTmdbId: 525, name: "Director" });

      const [film] = await db.select().from(agFilms).where(inArray(agFilms.tmdbId, AG_IDS));
      expect(film).toMatchObject({ detailsFetched: false, countries: [], runtimeMin: null });

      await db.delete(agFilms).where(inArray(agFilms.tmdbId, AG_IDS));
      const left = await db.select().from(agFilmDirectors).where(inArray(agFilmDirectors.movieTmdbId, AG_IDS));
      expect(left).toEqual([]);
    });

    it("rejects a zero runtime, which TMDB uses for unknown", async () => {
      const err = await failure(db.insert(agFilms).values({ tmdbId: AG_IDS[1], title: "Film", runtimeMin: 0 }));
      expect(pgCode(err)).toBe("23514");
    });
  });
});
