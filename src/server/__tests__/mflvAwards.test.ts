import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import {
  awardGain,
  awardPointsAt,
  dbAwardLines,
  dbAwardsWindow,
} from "../controllers/mflvAwards";
import { seedCategory, seedEvent, seedResult, seedSuppression } from "./helpers/awardSeed";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const THROUGH = "2027-03-31";

const seedFilm = (filmSlug: string, title: string, awardTitle: string | null = null) =>
  db.insert(mflFilms).values({ filmSlug, title, awardTitle });

const linesOf = async (slug: string) => (await dbAwardLines(THROUGH)).get(slug) ?? [];

describe("mflvAwards", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await seedFilm("hamnet", "Hamnet");
    await seedFilm("sinners", "Sinners");
  });
  afterAll(closeDatabase);

  it("a nominations event scores every nominee row, a winners event only wins", async () => {
    const noms = await seedEvent("Gotham Awards", "nominations", "2026-10-27");
    await seedCategory(noms, "Best Feature", 15);
    await seedResult(noms, { category: "Best Feature", nominee: "Hamnet", filmTitle: "Hamnet" });
    const wins = await seedEvent("Gotham Awards", "winners", "2026-11-30");
    await seedCategory(wins, "Best Feature", 25);
    await seedResult(wins, { category: "Best Feature", nominee: "Hamnet", filmTitle: "Hamnet" });
    await seedResult(wins, {
      category: "Best Feature",
      nominee: "Sinners",
      filmTitle: "Sinners",
      isWin: true,
    });

    const lines = await dbAwardLines(THROUGH);

    expect(lines.get("hamnet")?.map((l) => [l.kind, l.points, l.via])).toEqual([
      ["nominations", 15, "label"],
    ]);
    expect(lines.get("sinners")?.map((l) => [l.kind, l.points, l.isWin])).toEqual([
      ["winners", 25, true],
    ]);
  });

  it("two nominees from one film in one category score twice", async () => {
    const e = await seedEvent("Golden Globe Awards", "nominations", "2026-12-07");
    await seedCategory(e, "Best Supporting Actress", 15);
    for (const nominee of ["Actor A – Hamnet", "Actor B – Hamnet"]) {
      await seedResult(e, { category: "Best Supporting Actress", nominee, filmTitle: "Hamnet" });
    }

    expect(awardPointsAt(await linesOf("hamnet"), THROUGH)).toBe(30);
  });

  it("an unmatched category falls back to the catch-all", async () => {
    const e = await seedEvent("AARP Movies for Grownups Awards", "nominations", "2026-11-23");
    await seedCategory(e, "Best Movie for Grown-ups", 10);
    await seedCategory(e, "*", 5);
    await seedResult(e, { category: "Best Actress", nominee: "X – Hamnet", filmTitle: "Hamnet" });

    expect((await linesOf("hamnet")).map((l) => [l.points, l.via])).toEqual([[5, "catchAll"]]);
  });

  it("an unmatched category with no catch-all scores 0", async () => {
    const e = await seedEvent("Gotham Awards", "nominations", "2026-10-27");
    await seedCategory(e, "Best Feature", 15);
    await seedResult(e, { category: "Best Ensemble", nominee: "Hamnet", filmTitle: "Hamnet" });

    expect((await linesOf("hamnet")).map((l) => [l.points, l.via])).toEqual([[0, "none"]]);
  });

  it("a wiki_categories alias maps one label to two Wikipedia categories", async () => {
    const e = await seedEvent("Golden Globe Awards", "nominations", "2026-12-07");
    await seedCategory(e, "Best Picture (Drama, Musical/Comedy)", 20, [
      "Best Motion Picture – Drama",
      "Best Motion Picture – Musical or Comedy",
    ]);
    await seedResult(e, {
      category: "Best Motion Picture – Drama",
      nominee: "Hamnet",
      filmTitle: "Hamnet",
    });
    await seedResult(e, {
      category: "Best Motion Picture – Musical or Comedy",
      nominee: "Sinners",
      filmTitle: "Sinners",
    });

    const lines = await dbAwardLines(THROUGH);
    expect(lines.get("hamnet")?.[0].points).toBe(20);
    expect(lines.get("sinners")?.[0].points).toBe(20);
  });

  it("film_link matches when the display text differs", async () => {
    await seedFilm("ebenezer", "Ebenezer: A Christmas Carol");
    const e = await seedEvent("Critics' Choice Awards", "nominations", "2026-12-04");
    await seedCategory(e, "Best Picture", 15);
    await seedResult(e, {
      category: "Best Picture",
      nominee: "Ebenezer",
      filmTitle: "Ebenezer",
      filmLink: "Ebenezer: A Christmas Carol",
    });

    expect((await linesOf("ebenezer")).length).toBe(1);
  });

  it("a row whose title and link match two films scores only the link's film", async () => {
    await seedFilm("frank", "Frank");
    await seedFilm("frankenstein", "Frankenstein");
    const e = await seedEvent("Critics' Choice Awards", "nominations", "2026-12-04");
    await seedCategory(e, "Best Picture", 15);
    await seedResult(e, {
      category: "Best Picture",
      nominee: "Frank",
      filmTitle: "Frank",
      filmLink: "Frankenstein",
    });

    const lines = await dbAwardLines(THROUGH);
    expect(lines.get("frank")).toBeUndefined();
    expect(lines.get("frankenstein")?.length).toBe(1);
  });

  it("a manual row with no link, or a row with only a link, still matches", async () => {
    const e = await seedEvent("New York Film Critics Circle Awards", "winners", "2026-12-01");
    await seedCategory(e, "Best Film", 20);
    await seedResult(e, {
      category: "Best Film",
      nominee: "Hamnet",
      filmTitle: "Hamnet",
      isWin: true,
      source: "manual",
    });
    await seedResult(e, {
      category: "Best Film",
      nominee: "Sinners",
      filmTitle: null,
      filmLink: "Sinners",
      isWin: true,
    });

    const lines = await dbAwardLines(THROUGH);
    expect(lines.get("hamnet")?.length).toBe(1);
    expect(lines.get("sinners")?.length).toBe(1);
  });

  it("a label wins over another label's alias that normalises the same", async () => {
    const e = await seedEvent("BAFTA Awards", "nominations", "2027-01-19");
    await seedCategory(e, "Craft", 10, ["Best Picture"]);
    await seedCategory(e, "Best Picture", 20);
    await seedResult(e, { category: "Best Picture", nominee: "Hamnet", filmTitle: "Hamnet" });

    expect((await linesOf("hamnet")).map((l) => l.points)).toEqual([20]);
  });

  it("award_title maps a differently spelt film", async () => {
    await seedFilm("wild-horse-9", "Wild Horse 9", "Wild Horse Nine");
    const e = await seedEvent("Critics' Choice Awards", "nominations", "2026-12-04");
    await seedCategory(e, "Best Picture", 15);
    await seedResult(e, {
      category: "Best Picture",
      nominee: "Wild Horse Nine",
      filmTitle: "wild horse nine",
    });

    expect((await linesOf("wild-horse-9")).length).toBe(1);
  });

  it("a suppressed result does not score; a manual row does", async () => {
    const e = await seedEvent("Critics' Choice Awards", "nominations", "2026-12-04");
    await seedCategory(e, "Best Director", 15);
    await seedResult(e, { category: "Best Director", nominee: "Zhao – Hamnet", filmTitle: "Hamnet" });
    await seedSuppression(e, "Best Director", "Zhao – Hamnet");
    await seedResult(e, {
      category: "Best Director",
      nominee: "Coogler – Sinners",
      filmTitle: "Sinners",
      source: "manual",
    });

    const lines = await dbAwardLines(THROUGH);
    expect(lines.get("hamnet")).toBeUndefined();
    expect(lines.get("sinners")?.map((l) => l.source)).toEqual(["manual"]);
  });

  it("a suppression does not hide a manual row with the same text", async () => {
    const e = await seedEvent("Critics' Choice Awards", "nominations", "2026-12-04");
    await seedCategory(e, "Best Director", 15);
    const row = { category: "Best Director", nominee: "Zhao – Hamnet", filmTitle: "Hamnet" };
    await seedResult(e, row);
    await seedResult(e, { ...row, source: "manual" });
    await seedSuppression(e, "Best Director", "Zhao – Hamnet");

    expect((await linesOf("hamnet")).map((l) => l.source)).toEqual(["manual"]);
  });

  it("awardGain counts only events after the cutoff through today", async () => {
    for (const [on, points] of [
      ["2026-12-06", 15],
      ["2026-12-07", 10],
      ["2026-12-11", 5],
    ] as const) {
      const e = await seedEvent(`Event ${on}`, "nominations", on);
      await seedCategory(e, "*", points);
      await seedResult(e, { category: "Any", nominee: "Hamnet", filmTitle: "Hamnet" });
    }

    const w = await dbAwardsWindow("2026-12-06", "2026-12-10");

    expect(awardGain(["hamnet", "sinners"], w)).toBe(10);
    expect(awardGain(["hamnet", "hamnet"], w)).toBe(10);
    expect(awardPointsAt(w.byFilm.get("hamnet") ?? [], w.cutoff)).toBe(15);
  });

  it("an event after the cutoff with no results adds nothing", async () => {
    const e = await seedEvent("Directors Guild Awards", "nominations", "2026-12-08");
    await seedCategory(e, "*", 15);

    const w = await dbAwardsWindow("2026-12-06", "2026-12-10");

    expect(awardGain(["hamnet"], w)).toBe(0);
  });
});
