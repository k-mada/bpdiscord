import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import { dbGetFilm, getFilm } from "../controllers/mflNewFilmsController";
import { mockReqRes } from "./helpers/mockReqRes";
import { seedPlayer, seedSnapshot, seedSolve as solve } from "./helpers/mflvSeed";
import { seedDaily, seedRelease, seedWeekendTop } from "./helpers/bomSeed";
import { seedCategory, seedEvent, seedResult } from "./helpers/awardSeed";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const HUNGER = "The Hunger Games: Sunrise on the Reaping";

beforeAll(() => assertTestEnvironment());
beforeEach(async () => {
  await cleanDatabase();
  await db.insert(mflFilms).values([
    { filmSlug: "hunger", title: HUNGER, price: 40, releaseDate: "2026-11-20" },
    { filmSlug: "hamnet", title: "Hamnet", price: 30, releaseDate: "2026-11-27" },
    { filmSlug: "unowned", title: "Unowned", price: 5 },
  ]);
});
afterAll(() => closeDatabase());

describe("film detail", () => {
  it("returns the film with split, this week and league owners", async () => {
    await seedRelease("rl1", HUNGER, "2026-11-20");
    await seedDaily("rl1", "2026-11-29", 231_195_915);
    await seedDaily("rl1", "2026-12-06", 240_900_000);
    await seedWeekendTop("2026-11-22", "rl1");
    await seedWeekendTop("2026-11-29", "rl1");
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const bo = await seedPlayer(snap, "Bo", "bigpicdiscord", 401, [HUNGER]);
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 401, [HUNGER, "Hamnet"]);
    await seedPlayer(snap, "Out", "otherleague", 401, [HUNGER]);
    await solve(snap, { [HUNGER]: 401, Hamnet: 0 });

    const film = await dbGetFilm("hunger");

    expect(film).toEqual({
      filmSlug: "hunger",
      title: HUNGER,
      vultureTitle: HUNGER,
      price: 40,
      releaseDate: "2026-11-20",
      snapshot: { id: snap, vultureUpdatedOn: "2026-12-04", scoreCutoff: "2026-11-29" },
      official: 401,
      boxOffice: {
        atCutoff: { gross: 231_195_915, no1Weekends: 2, points: 401 },
        now: { gross: 240_900_000, no1Weekends: 2, points: 410, through: "2026-12-06" },
      },
      split: { boxOffice: 401, awards: 0 },
      thisWeek: 9,
      awardsThisWeek: 0,
      owners: [
        { playerId: ada, displayName: "Ada" },
        { playerId: bo, displayName: "Bo" },
      ],
    });
  });

  it("a film's thisWeek includes its award gain", async () => {
    await seedRelease("rl1", HUNGER, "2026-11-20");
    await seedDaily("rl1", "2026-11-29", 231_195_915);
    await seedDaily("rl1", "2026-12-06", 240_900_000);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await seedPlayer(snap, "Bo", "bigpicdiscord", 401, [HUNGER]);
    await solve(snap, { [HUNGER]: 401 });
    const event = await seedEvent("Gotham Awards", "nominations", "2026-12-05");
    await seedCategory(event, "Best Feature", 15);
    await seedResult(event, { category: "Best Feature", nominee: HUNGER, filmTitle: HUNGER });

    const film = await dbGetFilm("hunger");

    expect(film).toMatchObject({ thisWeek: 24, awardsThisWeek: 15 });
  });

  it("404 for an unknown slug", async () => {
    expect(await dbGetFilm("nope")).toBeNull();
    const { req, res, statusCalls } = mockReqRes({ params: { filmSlug: "nope" } });
    await getFilm(req, res);
    expect(statusCalls).toEqual([404]);
  });

  it("an unowned catalogue film has null official and no owners", async () => {
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await solve(snap, { Hamnet: 1 });

    const film = await dbGetFilm("unowned");

    expect(film).toMatchObject({ official: null, owners: [], split: null, thisWeek: null });
  });

  it("a film with no box office has null boxOffice blocks and split equal to awards = official", async () => {
    await seedRelease("rl1", HUNGER, "2026-11-20");
    await seedDaily("rl1", "2026-11-29", 1_000_000);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await seedPlayer(snap, "Ada", "bigpicdiscord", 30, ["Hamnet"]);
    await solve(snap, { Hamnet: 30 });

    const film = await dbGetFilm("hamnet");

    expect(film).toMatchObject({
      official: 30,
      boxOffice: { atCutoff: null, now: null },
      split: { boxOffice: 0, awards: 30 },
      thisWeek: 0,
    });
  });

  it("a film owned only outside the league still has a split", async () => {
    await seedRelease("rl1", HUNGER, "2026-11-20");
    await seedDaily("rl1", "2026-11-29", 25_000_000);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await seedPlayer(snap, "Out", "otherleague", 50, [HUNGER]);
    await solve(snap, { [HUNGER]: 50 });

    expect(await dbGetFilm("hunger")).toMatchObject({
      owners: [],
      official: 50,
      split: { boxOffice: 35, awards: 15 },
    });
  });

  it("an owned film in an unsolved snapshot has its box office and null awards", async () => {
    await seedRelease("rl1", HUNGER, "2026-11-20");
    await seedDaily("rl1", "2026-11-29", 25_000_000);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await seedPlayer(snap, "Ada", "bigpicdiscord", 50, [HUNGER]);

    expect(await dbGetFilm("hunger")).toMatchObject({
      official: null,
      split: { boxOffice: 35, awards: null },
      thisWeek: 0,
    });
  });

  it("works before any snapshot", async () => {
    expect(await dbGetFilm("hunger")).toMatchObject({
      snapshot: null,
      official: null,
      boxOffice: { atCutoff: null, now: null },
      split: null,
      owners: [],
    });
  });
});
