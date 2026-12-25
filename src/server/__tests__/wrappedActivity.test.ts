import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import type { Tx } from "../wrapped/base";
import * as activity from "../wrapped/activity";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";
import { WRAPPED_YEAR, resetWrappedAgRows, seedWrappedFixture } from "./helpers/wrappedSeed";

const run = <T>(metric: (tx: Tx, year: number) => Promise<T>) =>
  db.transaction((tx) => metric(tx, WRAPPED_YEAR));

describe("wrapped activity metrics", () => {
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

  it("hours counts 2026 Discord logs with a runtime", async () => {
    expect(await run(activity.hours)).toEqual({ hours: 9, members: 3 });
  });

  it("ratings use the latest rating per member per film", async () => {
    expect(await run(activity.ratings)).toEqual({ ratings: 4, reviews: 2, logs: 8, reviewers: 2, members: 3 });
  });

  it("rewatch counts rewatch logs and breaks ties by title", async () => {
    const r = await run(activity.rewatch);
    expect(r.rewatches).toBe(2);
    expect(r.logs).toBe(8);
    expect(r.top[0]).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", rewatches: 1, members: 1 });
  });

  it("a film without ag_films keeps a slug title and null poster", async () => {
    const r = await run(activity.rewatch);
    expect(r.top[1]).toEqual({ slug: "wf-d", title: "wf-d", poster: null, rewatches: 1, members: 1 });
  });

  it("heat lists members and logs per date", async () => {
    const heat = await run(activity.heat);
    expect(heat.find((d) => d.date === "2026-02-14")).toEqual({ date: "2026-02-14", logs: 3, members: 2 });
    expect(heat.some((d) => d.date === "2025-12-31")).toBe(false);
  });

  it("when counts months and Monday-first weekdays", async () => {
    const w = await run(activity.when);
    expect(w.months).toHaveLength(12);
    expect(w.months[1]).toBe(3);
    expect(w.months[6]).toBe(2);
    expect(w.weekdays[5]).toBe(5);
  });

  it("days rank by members then logs, with a film only for a unique leader of 3+ logs", async () => {
    const days = await run(activity.days);
    expect(days[0]).toEqual({ date: "2026-02-14", members: 2, logs: 3, film: null });
    expect(days[1].date).toBe("2026-07-18");
  });

  it("opening counts Thursday through Sunday of the US release", async () => {
    const opening = await run(activity.opening);
    expect(opening[0]).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", releaseDate: "2026-07-17", logs: 1 });
  });

  it("dataThrough is the last in-scope watched_on", async () => {
    expect(await run(activity.dataThrough)).toBe("2026-12-23");
  });

  it("intro lists posters of the most logged films", async () => {
    expect(await run(activity.intro)).toEqual({ posters: ["/a.jpg", "/b.jpg"] });
  });
});
