import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import type { Tx } from "../wrapped/base";
import * as rankings from "../wrapped/rankings";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";
import { WRAPPED_YEAR, seedRatedFilms } from "./helpers/wrappedSeed";

const run = <T>(metric: (tx: Tx, year: number) => Promise<T>) =>
  db.transaction((tx) => metric(tx, WRAPPED_YEAR));
const same = (n: number, rating: number) => Array<number>(n).fill(rating);

describe("wrapped ranked film metrics", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await seedRatedFilms([
      { slug: "d1", ratings: [1, 1, 1, 5, 5, 5, 3, 3, 3, 3] },
      { slug: "d2", ratings: [1, ...same(9, 5)] },
      { slug: "d3", ratings: [1, 1, 1, 1, 5, 5, 5, 5, 5] },
      { slug: "l1", ratings: same(15, 4), lbRating: 3 },
      { slug: "l2", ratings: same(15, 2), lbRating: 3.5 },
      { slug: "l3", ratings: same(14, 4), lbRating: 2 },
      { slug: "l4", ratings: same(15, 4), lbRating: 0 },
      { slug: "old", ratings: same(20, 5), releaseYear: 2025 },
      { slug: "r1", ratings: same(10, 5) },
      { slug: "r2", ratings: same(20, 5) },
    ]);
  });
  afterAll(async () => {
    await cleanDatabase();
    await closeDatabase();
  });

  it("divisive ranks by the smaller camp share and needs 10 raters", async () => {
    const d = await run(rankings.divisive);
    expect(d.slice(0, 2).map((f) => f.slug)).toEqual(["d1", "d2"]);
    expect(d[0].ratings).toEqual([1, 1, 1, 3, 3, 3, 3, 5, 5, 5]);
    expect(d.some((f) => f.slug === "d3")).toBe(false);
  });

  it("lb needs 15 raters and a Letterboxd average, and splits by direction", async () => {
    const lb = await run(rankings.lb);
    expect(lb.films).toBe(2);
    expect(lb.below).toBe(1);
    expect(lb.more).toEqual([{ slug: "l1", title: "L1", poster: null, ours: 4, letterboxd: 3 }]);
    expect(lb.less).toEqual([{ slug: "l2", title: "L2", poster: null, ours: 2, letterboxd: 3.5 }]);
  });

  it("hater and foty need a release in the year", async () => {
    const [hater, foty] = await db.transaction(async (tx) => [
      await rankings.hater(tx, WRAPPED_YEAR),
      await rankings.foty(tx, WRAPPED_YEAR),
    ]);
    expect(hater.some((f) => f.slug === "old")).toBe(false);
    expect(foty.some((f) => f.slug === "old")).toBe(false);
  });

  it("foty rewards reach between equal averages", async () => {
    const foty = await run(rankings.foty);
    expect(foty.slice(0, 2).map((f) => [f.slug, f.members, f.avg])).toEqual([
      ["r2", 20, 5],
      ["r1", 10, 5],
    ]);
  });

  it("hater puts the winner first, then the rest by average", async () => {
    const hater = await run(rankings.hater);
    expect(hater[0].slug).toBe("l2");
    const rest = hater.slice(1).map((f) => f.avg);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
  });
});
