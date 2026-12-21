import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import {
  type BoxOfficeRule,
  boxOfficePoints,
  dbBoxOfficeAt as dbBoxOfficeAtRules,
  dbBoxOfficeRules,
  dbBoxOfficeThrough,
  dbBoxOfficeWindow,
  scoreCutoff,
  splitOfficial,
  updateDay,
} from "../controllers/mflvBoxOffice";
import { seedDaily, seedOverride, seedRelease, seedWeekendTop } from "./helpers/bomSeed";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const at = (vultureUpdatedOn: string | null, capturedAt = "2026-12-04T15:00:00Z") => ({
  scoreCutoff: null,
  vultureUpdatedOn,
  capturedAt: new Date(capturedAt),
});

describe("mflvBoxOffice", () => {
  let rules: BoxOfficeRule[];

  beforeAll(async () => {
    assertTestEnvironment();
    rules = await dbBoxOfficeRules();
  });
  const dbBoxOfficeAt = (date: string) => dbBoxOfficeAtRules(date, rules);
  beforeEach(cleanDatabase);
  afterAll(closeDatabase);

  it("updateDay is Vulture's update day, else captured_at in New York", () => {
    expect(updateDay(at("2026-12-11"))).toBe("2026-12-11");
    expect(updateDay(at(null, "2026-12-12T03:00:00Z"))).toBe("2026-12-11");
  });

  it("boxOfficePoints matches Vulture for Hunger Games", () => {
    expect(boxOfficePoints(231_195_915, 2, rules)).toBe(401);
    expect(boxOfficePoints(17_670_000, 0, rules)).toBe(17);
    expect(boxOfficePoints(24_999_999, 0, rules)).toBe(24);
    expect(boxOfficePoints(25_000_000, 0, rules)).toBe(35);
  });

  it("scoreCutoff defaults to the Sunday before the update day", () => {
    expect(scoreCutoff(at("2026-12-04"))).toBe("2026-11-29");
    expect(scoreCutoff(at("2026-11-30"))).toBe("2026-11-29");
    expect(scoreCutoff(at("2026-11-29"))).toBe("2026-11-22");
  });

  it("scoreCutoff falls back to captured_at in New York", () => {
    expect(scoreCutoff(at(null, "2026-12-01T03:00:00Z"))).toBe("2026-11-29");
  });

  it("a manual score_cutoff wins", () => {
    expect(scoreCutoff({ ...at("2026-12-04"), scoreCutoff: "2026-11-30" })).toBe("2026-11-30");
  });

  describe("dbBoxOfficeAt", () => {
    beforeEach(async () => {
      await db.insert(mflFilms).values([
        { filmSlug: "hunger", title: "The Hunger Games: Sunrise on the Reaping" },
        { filmSlug: "ebenezer", title: "Ebenezer: A Christmas Carol", bomTitle: "Ebenezer" },
        { filmSlug: "spidey", title: "Spider-Man: Brand New Day" },
        {
          filmSlug: "cliff",
          title: "The Adventures of Cliff Booth",
          vultureTitle: "The Further Misadventures of Cliff Booth",
        },
      ]);
      await seedRelease("rl1", "The Hunger Games: Sunrise on the Reaping", "2026-11-20");
    });

    it("gross carries forward when the film is missing from the cutoff day", async () => {
      await seedDaily("rl1", "2026-11-27", 200_000_000);

      const film = (await dbBoxOfficeAt("2026-11-29")).get(
        "The Hunger Games: Sunrise on the Reaping",
      );

      expect(film).toMatchObject({ filmSlug: "hunger", gross: 200_000_000, points: 330 });
    });

    it("an override beats the fact on its date and later facts beat the override", async () => {
      await seedDaily("rl1", "2026-11-28", 100_000_000);
      await seedOverride("hunger", "2026-11-28", 90_000_000);
      await seedDaily("rl1", "2026-11-29", 120_000_000);

      const title = "The Hunger Games: Sunrise on the Reaping";
      expect((await dbBoxOfficeAt("2026-11-28")).get(title)?.gross).toBe(90_000_000);
      expect((await dbBoxOfficeAt("2026-11-29")).get(title)?.gross).toBe(120_000_000);
    });

    it("a pre-season release with the same title scores nothing", async () => {
      await seedRelease("rl2", "Spider-Man: Brand New Day", "2026-07-31");
      await seedDaily("rl2", "2026-11-29", 959_000_000);

      expect((await dbBoxOfficeAt("2026-11-29")).has("Spider-Man: Brand New Day")).toBe(false);
    });

    it("bom_title maps a differently spelt release", async () => {
      await seedRelease("rl3", "Ebenezer", "2026-11-13");
      await seedDaily("rl3", "2026-11-29", 40_000_000);

      const film = (await dbBoxOfficeAt("2026-11-29")).get("Ebenezer: A Christmas Carol");

      expect(film).toMatchObject({ filmSlug: "ebenezer", gross: 40_000_000, points: 50 });
    });

    it("keys films by their Vulture title", async () => {
      await seedRelease("rl4", "The Adventures of Cliff Booth", "2026-11-20");
      await seedDaily("rl4", "2026-11-29", 3_000_000);

      const map = await dbBoxOfficeAt("2026-11-29");

      expect(map.get("The Further Misadventures of Cliff Booth")?.filmSlug).toBe("cliff");
    });

    it("No. 1 weekends count only through the date", async () => {
      await seedDaily("rl1", "2026-11-22", 150_000_000);
      await seedWeekendTop("2026-11-22", "rl1");
      await seedWeekendTop("2026-11-29", "rl1");

      const title = "The Hunger Games: Sunrise on the Reaping";
      expect((await dbBoxOfficeAt("2026-11-28")).get(title)).toMatchObject({
        no1Weekends: 1,
        points: 150 + 90 + 20,
      });
      expect((await dbBoxOfficeAt("2026-11-29")).get(title)?.no1Weekends).toBe(2);
    });

    it("the window is null while BOM lags the cutoff", async () => {
      await seedDaily("rl1", "2026-11-26", 100_000_000);

      expect(await dbBoxOfficeWindow("2026-11-29")).toBeNull();
    });

    it("an override dated after the last BOM fact extends the window", async () => {
      await seedDaily("rl1", "2026-11-29", 100_000_000);
      await seedOverride("hunger", "2026-12-01", 110_000_000);

      const window = await dbBoxOfficeWindow("2026-11-29");

      expect(window?.through).toBe("2026-12-01");
      const title = "The Hunger Games: Sunrise on the Reaping";
      expect(window?.atThrough.get(title)?.gross).toBe(110_000_000);
    });

    it("two releases on one day resolve to the larger gross", async () => {
      await seedRelease("rl5", "The Hunger Games: Sunrise on the Reaping", "2026-11-21");
      await seedDaily("rl1", "2026-11-29", 40_000_000);
      await seedDaily("rl5", "2026-11-29", 12_000_000);

      const title = "The Hunger Games: Sunrise on the Reaping";
      expect((await dbBoxOfficeAt("2026-11-29")).get(title)?.gross).toBe(40_000_000);
    });

    it("leaves out films with no box-office row", async () => {
      expect((await dbBoxOfficeAt("2026-11-29")).size).toBe(0);
    });
  });

  it("dbBoxOfficeThrough is the latest fact date, or null", async () => {
    expect(await dbBoxOfficeThrough()).toBeNull();
    await seedRelease("rl1", "X", "2026-11-20");
    await seedDaily("rl1", "2026-11-27", 1);
    await seedDaily("rl1", "2026-11-29", 2);

    expect(await dbBoxOfficeThrough()).toBe("2026-11-29");
  });

  it("splitOfficial clamps and reports overshoot", () => {
    expect(splitOfficial(55, 57)).toEqual({ boxOffice: 55, awards: 0, overshoot: 2 });
    expect(splitOfficial(276, 136)).toEqual({ boxOffice: 136, awards: 140, overshoot: 0 });
    expect(splitOfficial(null, 12)).toEqual({ boxOffice: 12, awards: null, overshoot: 0 });
  });
});
