import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { eq } from "drizzle-orm";

import { db } from "../db";
import { agFilms } from "../db/schema";
import * as activity from "../wrapped/activity";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";
import { runMetric, resetWrappedAgRows, seedWrappedFixture } from "./helpers/wrappedSeed";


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
    expect(await runMetric(activity.hours)).toEqual({ hours: 9, members: 3 });
  });

  it("ratings use the latest rating per member per film", async () => {
    expect(await runMetric(activity.ratings)).toEqual({ ratings: 4, reviews: 2, logs: 8, reviewers: 2, members: 3 });
  });

  it("rewatch counts rewatch logs and breaks ties by title", async () => {
    const r = await runMetric(activity.rewatch);
    expect(r.rewatches).toBe(2);
    expect(r.logs).toBe(8);
    expect(r.top[0]).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", rewatches: 1, members: 1 });
  });

  it("a film without ag_films keeps a slug title and null poster", async () => {
    const r = await runMetric(activity.rewatch);
    expect(r.top[1]).toEqual({ slug: "wf-d", title: "wf-d", poster: null, rewatches: 1, members: 1 });
  });

  it("heat lists members and logs per date", async () => {
    const heat = await runMetric(activity.heat);
    expect(heat.find((d) => d.date === "2026-02-14")).toEqual({ date: "2026-02-14", logs: 3, members: 2 });
    expect(heat.some((d) => d.date === "2025-12-31")).toBe(false);
  });

  it("heat has a row for every day through the last log, zero days included", async () => {
    const heat = await runMetric(activity.heat);
    expect(heat).toHaveLength(357);
    expect(heat[0]).toEqual({ date: "2026-01-01", logs: 0, members: 0 });
    expect(heat.at(-1)?.date).toBe("2026-12-23");
  });

  it("when counts months and Monday-first weekdays", async () => {
    const w = await runMetric(activity.when);
    expect(w.months).toHaveLength(12);
    expect(w.months[1]).toBe(3);
    expect(w.months[6]).toBe(2);
    expect(w.weekdays[5]).toBe(5);
  });

  it("days rank by members then logs, with a film only for a unique leader of 3+ logs", async () => {
    const days = await runMetric(activity.days);
    expect(days[0]).toEqual({ date: "2026-02-14", members: 2, logs: 3, film: null });
    expect(days[1].date).toBe("2026-07-18");
  });

  const setUsDates = (dates: Partial<typeof agFilms.$inferInsert>) =>
    db.update(agFilms).set({ usLimitedDate: null, usWideDate: null, usDigitalDate: null, ...dates }).where(eq(agFilms.tmdbId, 930001));

  it("opening runs through the first Sunday for a midweek release", async () => {
    await setUsDates({ usWideDate: "2026-07-15" });
    const opening = await runMetric(activity.opening);
    expect(opening[0]).toMatchObject({ slug: "wf-a", releaseDate: "2026-07-15", logs: 1 });
  });

  it("opening starts at the earlier of the limited and wide US release", async () => {
    await setUsDates({ usLimitedDate: "2026-07-17", usWideDate: "2026-07-24" });
    expect((await runMetric(activity.opening))[0]).toMatchObject({ slug: "wf-a", releaseDate: "2026-07-17" });
  });

  it("opening falls back to the US digital release when there is no theatrical one", async () => {
    await setUsDates({ usDigitalDate: "2026-07-17" });
    expect((await runMetric(activity.opening))[0]).toMatchObject({ slug: "wf-a", releaseDate: "2026-07-17" });
  });

  it("opening leaves out a film with no US date or a US release in another year", async () => {
    await setUsDates({});
    expect(await runMetric(activity.opening)).toEqual([]);
    await setUsDates({ usWideDate: "2025-07-18" });
    expect(await runMetric(activity.opening)).toEqual([]);
  });

  it("opening counts Thursday through Sunday of the US release", async () => {
    const opening = await runMetric(activity.opening);
    expect(opening[0]).toEqual({ slug: "wf-a", title: "Film A", poster: "/a.jpg", releaseDate: "2026-07-17", logs: 1 });
  });

  it("dataThrough is the last in-scope watched_on", async () => {
    expect(await runMetric(activity.dataThrough)).toBe("2026-12-23");
  });

  it("intro lists posters of the most logged films", async () => {
    expect(await runMetric(activity.intro)).toEqual({ posters: ["/a.jpg", "/b.jpg"] });
  });
});
