import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { agFilmDirectors, agFilms } from "../db/schema";
import { WRAPPED_RULES } from "../../shared/wrapped";
import * as breadth from "../wrapped/breadth";
import { ODYSSEY_SLUG } from "../wrapped/editions/2026";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";
import { WRAPPED_YEAR, runMetric, resetWrappedAgRows, seedPeopleFixture, seedWrappedFixture } from "./helpers/wrappedSeed";


describe("wrapped breadth and people metrics", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await resetWrappedAgRows();
    await seedWrappedFixture();
  });
  afterAll(async () => {
    await cleanDatabase();
    await resetWrappedAgRows();
    await closeDatabase();
  });

  it("decades bucket logs by release decade", async () => {
    const d = await runMetric(breadth.decades);
    expect(d.logs).toEqual([
      { decade: 1930, logs: 2 },
      { decade: 2020, logs: 4 },
    ]);
    expect(d.oldestYear).toBe(1931);
    expect(d.top.map((f) => [f.decade, f.slug, f.logs])).toEqual([
      [1930, "wf-b", 2],
      [2020, "wf-a", 3],
    ]);
  });

  it("genres count a film in each of its genres and give each film one genre", async () => {
    const g = await db.transaction((tx) => breadth.genres(tx, WRAPPED_YEAR, { ...WRAPPED_RULES, genres: { minGenreLogs: 1, minFilmRatings: 1 } }));
    expect(g.logs).toBe(8);
    expect(g.top.map((x) => [x.genre, x.logs])).toEqual([
      ["Drama", 5],
      ["Horror", 2],
    ]);
    expect(g.top[0].film?.slug).toBe("wf-a");
    expect(g.top[1].film?.slug).toBe("wf-b");
    expect(g.highest).toEqual({ genre: "Drama", avg: 2.63, logs: 5 });
    expect(g.lowest).toEqual({ genre: "Horror", avg: 1.5, logs: 2 });
  });

  it("lang counts only non-English logs against all logs, Cantonese as Chinese", async () => {
    const l = await runMetric(breadth.lang);
    expect(l).toMatchObject({ logs: 3, allLogs: 8, films: 2, languages: 2 });
    expect(l.top).toEqual([
      { code: "ja", logs: 2, film: { slug: "wf-b", title: "Film B", poster: "/b.jpg", logs: 2 } },
      { code: "zh", logs: 1, film: { slug: "wf-e", title: "Film E", poster: null, logs: 1 } },
    ]);
    expect(l.other).toEqual({ languages: 0, logs: 0, film: null });
  });

  it("lang leaves out films with no spoken language", async () => {
    await db.update(agFilms).set({ originalLanguage: "xx" }).where(eq(agFilms.tmdbId, 930002));
    const l = await runMetric(breadth.lang);
    expect(l).toMatchObject({ logs: 1, films: 1, languages: 1 });
  });

  it("solo counts films logged by exactly one member", async () => {
    expect(await runMetric(breadth.solo)).toEqual({
      films: 4, solo: 2, wide: 0, members: 3, membersWithSolo: 2, medianSolo: 1,
    });
  });

  it("solo counts wide films against the ranked minimum", async () => {
    const s = await db.transaction((tx) => breadth.solo(tx, WRAPPED_YEAR, { ...WRAPPED_RULES, rankedMinMembers: 2 }));
    expect(s.wide).toBe(2);
  });

  it("rate picks the most used star value, higher value on a tie", async () => {
    expect(await runMetric(breadth.rate)).toEqual({
      stars: 4.5,
      count: 1,
      ratings: 4,
      films: 1,
      topFilm: { slug: "wf-a", title: "Film A", poster: "/a.jpg", count: 1, ratings: 2 },
    });
  });

  describe("people", () => {
    beforeEach(seedPeopleFixture);

    it("directors with identical film sets merge into one row", async () => {
      const d = await runMetric(breadth.directors);
      expect(d[0]).toMatchObject({ names: ["Dir One", "Dir Two"], personIds: [950001, 950002], logs: 3, films: 1, members: 2 });
      expect(d[0].topFilm).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", logs: 3 });
      expect(d[1].names).toEqual(["Dir Three"]);
    });

    it("a director spelled two ways across films is one row", async () => {
      await db.insert(agFilmDirectors).values({ movieTmdbId: 930002, personTmdbId: 950001, name: "Dir 1" });
      const d = await runMetric(breadth.directors);
      expect(d.filter((x) => x.personIds.includes(950001))).toHaveLength(1);
    });

    it("actors exclude the listed films and billing past 15, and keep ties", async () => {
      const rules = { ...WRAPPED_RULES, actorExcludedSlugs: [ODYSSEY_SLUG] };
      const a = await db.transaction((tx) => breadth.actors(tx, WRAPPED_YEAR, rules));
      expect(a.map((x) => [x.rank, x.name])).toEqual([
        [1, "Actor Five"],
        [1, "Actor One"],
        [3, "Actor Three"],
      ]);
      expect(a[1]).toMatchObject({ face: "/1.jpg", logs: 3, films: 1, members: 2 });
      expect(a[1].topFilm).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", logs: 3 });
    });

    it("actors count every film when nothing is excluded", async () => {
      const a = await runMetric(breadth.actors);
      expect(a[0]).toMatchObject({ rank: 1, name: "Odyssey Only", logs: 4 });
    });
  });
});
