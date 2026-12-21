/**
 * Integration tests for the /mfl-new standings query over the mflv_* tables.
 *
 * Run with: NODE_ENV=test yarn test
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { dbGetLeagueStandings, getStandings } from "../controllers/mflNewController";
import { mockReqRes } from "./helpers/mockReqRes";
import { addToSnapshot, seedPlayer, seedSnapshot } from "./helpers/mflvSeed";
import { seedDaily, seedRelease } from "./helpers/bomSeed";
import { seedCategory, seedEvent, seedResult } from "./helpers/awardSeed";
import { db } from "../db";
import { mflFilms, mflvSnapshots } from "../db/schema";
import { eq } from "drizzle-orm";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

describe("league standings", () => {
  beforeAll(() => assertTestEnvironment());
  beforeEach(() => cleanDatabase());
  afterAll(() => closeDatabase());

  it("returns null snapshot and no rows when nothing is captured", async () => {
    expect(await dbGetLeagueStandings()).toEqual({
      league: "bigpicdiscord",
      snapshot: null,
      boxOfficeThrough: null,
      rows: [],
    });
  });

  it("uses the latest complete snapshot by last_seen_at", async () => {
    await seedSnapshot("2026-11-25T12:00:00Z");
    const latest = await seedSnapshot("2026-12-03T12:00:00Z");
    await seedSnapshot("2026-12-04T12:00:00Z", "loading");

    const { snapshot } = await dbGetLeagueStandings();

    expect(snapshot?.id).toBe(latest);
    expect(snapshot?.capturedAt).toBe("2026-12-03T12:00:00.000Z");
    expect(snapshot?.source).toBe("live");
  });

  it("includes only the league, trimming whitespace but not folding case", async () => {
    const snap = await seedSnapshot("2026-12-03T12:00:00Z");
    await seedPlayer(snap, "exact", "bigpicdiscord", 10);
    await seedPlayer(snap, "padded", " bigpicdiscord ", 20);
    await seedPlayer(snap, "cased", "BigPicDiscord", 30);
    await seedPlayer(snap, "none", null, 40);

    const { rows } = await dbGetLeagueStandings();

    expect(rows.map((r) => r.displayName)).toEqual(["padded", "exact"]);
  });

  it("ranks by score desc with competition ties, then name asc", async () => {
    const snap = await seedSnapshot("2026-12-03T12:00:00Z");
    await seedPlayer(snap, "b", "bigpicdiscord", 900);
    await seedPlayer(snap, "a", "bigpicdiscord", 900);
    await seedPlayer(snap, "c", "bigpicdiscord", 800);

    const { rows } = await dbGetLeagueStandings();

    expect(rows.map((r) => [r.rank, r.displayName, r.officialTotal])).toEqual([
      [1, "a", 900],
      [1, "b", 900],
      [3, "c", 800],
    ]);
    expect(typeof rows[0]?.rank).toBe("number");
  });

  it("orders snapshots by last_seen_at, so a reverted feed is latest", async () => {
    const a = await seedSnapshot("2026-12-01T12:00:00Z", "complete", "2026-12-05T12:00:00Z");
    await seedSnapshot("2026-12-03T12:00:00Z");

    expect((await dbGetLeagueStandings()).snapshot?.id).toBe(a);
  });

  it("movement is previous rank minus current rank", async () => {
    const prev = await seedSnapshot("2026-12-01T12:00:00Z");
    const ada = await seedPlayer(prev, "Ada", "bigpicdiscord", 200);
    const bo = await seedPlayer(prev, "Bo", "bigpicdiscord", 100);
    const latest = await seedSnapshot("2026-12-03T12:00:00Z");
    await addToSnapshot(latest, ada, "Ada", "bigpicdiscord", 250);
    await addToSnapshot(latest, bo, "Bo", "bigpicdiscord", 300);

    const { rows } = await dbGetLeagueStandings();

    expect(rows.map((r) => [r.displayName, r.movement])).toEqual([
      ["Bo", 1],
      ["Ada", -1],
    ]);
  });

  it("movement skips snapshots where no league score changed", async () => {
    const prev = await seedSnapshot("2026-12-01T12:00:00Z");
    const ada = await seedPlayer(prev, "Ada", "bigpicdiscord", 200);
    const bo = await seedPlayer(prev, "Bo", "bigpicdiscord", 100);
    const update = await seedSnapshot("2026-12-03T12:00:00Z");
    await addToSnapshot(update, ada, "Ada", "bigpicdiscord", 250);
    await addToSnapshot(update, bo, "Bo", "bigpicdiscord", 300);
    const renameElsewhere = await seedSnapshot("2026-12-03T13:00:00Z");
    await addToSnapshot(renameElsewhere, ada, "Ada", "bigpicdiscord", 250);
    await addToSnapshot(renameElsewhere, bo, "Bo", "bigpicdiscord", 300);

    const { snapshot, rows } = await dbGetLeagueStandings();

    expect(snapshot?.id).toBe(renameElsewhere);
    expect(rows.map((r) => [r.displayName, r.movement])).toEqual([
      ["Bo", 1],
      ["Ada", -1],
    ]);
  });

  it("movement is null with one snapshot", async () => {
    const snap = await seedSnapshot("2026-12-03T12:00:00Z");
    await seedPlayer(snap, "Ada", "bigpicdiscord", 200);

    const { rows } = await dbGetLeagueStandings();

    expect(rows.map((r) => r.movement)).toEqual([null]);
  });

  it("movement is null for a player who was not in the league before", async () => {
    const prev = await seedSnapshot("2026-12-01T12:00:00Z");
    const ada = await seedPlayer(prev, "Ada", "bigpicdiscord", 200);
    const cy = await seedPlayer(prev, "Cy", null, 900);
    const latest = await seedSnapshot("2026-12-03T12:00:00Z");
    await addToSnapshot(latest, ada, "Ada", "bigpicdiscord", 200);
    await addToSnapshot(latest, cy, "Cy", "bigpicdiscord", 100);

    const { rows } = await dbGetLeagueStandings();

    expect(rows.map((r) => [r.displayName, r.movement])).toEqual([
      ["Ada", 0],
      ["Cy", null],
    ]);
  });

  it("getStandings wraps the standings in { data }", async () => {
    const { req, res, jsonCalls } = mockReqRes();

    await getStandings(req, res);

    expect(jsonCalls).toEqual([
      { data: { league: "bigpicdiscord", snapshot: null, boxOfficeThrough: null, rows: [] } },
    ]);
  });

  describe("box-office split", () => {
    beforeEach(async () => {
      await db.insert(mflFilms).values([
        { filmSlug: "x", title: "Film X" },
        { filmSlug: "y", title: "Film Y" },
      ]);
      await seedRelease("rlx", "Film X", "2026-11-06");
    });

    it("rows carry box office, awards and this week", async () => {
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      await seedDaily("rlx", "2026-12-06", 40_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Ada", "bigpicdiscord", 100, ["Film X", "Film Y"]);

      const standings = await dbGetLeagueStandings();

      expect(standings.boxOfficeThrough).toBe("2026-12-06");
      expect(standings.rows[0]).toMatchObject({ boxOffice: 40, awards: 60, thisWeek: 10 });
    });

    it("rows carry the current total, box office and rank with this week's gains", async () => {
      await seedRelease("rly", "Film Y", "2026-11-06");
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      await seedDaily("rlx", "2026-12-06", 50_000_000);
      await seedDaily("rly", "2026-11-29", 30_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Ada", "bigpicdiscord", 100, ["Film Y"]);
      await seedPlayer(snap, "Bo", "bigpicdiscord", 90, ["Film X"]);
      await seedPlayer(snap, "Cy", "bigpicdiscord", 80, []);

      const rows = (await dbGetLeagueStandings()).rows;

      expect(rows.map(({ displayName, rank, currentTotal, currentRank, currentBoxOffice }) => ({
        displayName, rank, currentTotal, currentRank, currentBoxOffice,
      }))).toEqual([
        { displayName: "Ada", rank: 1, currentTotal: 100, currentRank: 2, currentBoxOffice: 40 },
        { displayName: "Bo", rank: 2, currentTotal: 125, currentRank: 1, currentBoxOffice: 75 },
        { displayName: "Cy", rank: 3, currentTotal: 80, currentRank: 3, currentBoxOffice: 0 },
      ]);
    });

    it("member box office never exceeds the official total", async () => {
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Ada", "bigpicdiscord", 38, ["Film X"]);

      const [row] = (await dbGetLeagueStandings()).rows;

      expect(row).toMatchObject({ boxOffice: 38, awards: 0, thisWeek: 0 });
    });

    it("split is null before any box office", async () => {
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Ada", "bigpicdiscord", 100, ["Film X"]);

      const standings = await dbGetLeagueStandings();

      expect(standings.boxOfficeThrough).toBeNull();
      expect(standings.rows[0]).toMatchObject({
        boxOffice: null,
        awards: null,
        thisWeek: null,
        currentTotal: null,
        currentRank: null,
        currentBoxOffice: null,
        currentAwards: null,
      });
    });

    const nominate = async (announcedOn: string, filmTitle: string) => {
      const event = await seedEvent("Gotham Awards", "nominations", announcedOn);
      await seedCategory(event, "Best Feature", 15);
      await seedResult(event, { category: "Best Feature", nominee: filmTitle, filmTitle });
    };

    it("current total adds award points announced after the update day", async () => {
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      await seedDaily("rlx", "2026-12-06", 35_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Bo", "bigpicdiscord", 100, ["Film X"]);
      await nominate("2026-12-05", "Film X");

      const [row] = (await dbGetLeagueStandings()).rows;

      expect(row).toMatchObject({
        boxOffice: 40,
        awards: 60,
        thisWeek: 20,
        currentTotal: 120,
        currentBoxOffice: 45,
        currentAwards: 75,
      });
    });

    it("an award announced between the box-office cutoff and the update day does not count again", async () => {
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      await seedDaily("rlx", "2026-12-06", 35_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Bo", "bigpicdiscord", 100, ["Film X"]);
      await nominate("2026-12-02", "Film X");

      const [row] = (await dbGetLeagueStandings()).rows;

      expect(row).toMatchObject({ thisWeek: 5, currentTotal: 105, currentAwards: 60 });
    });

    it("award gains rerank current", async () => {
      await seedDaily("rlx", "2026-11-29", 30_000_000);
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Ada", "bigpicdiscord", 100, []);
      await seedPlayer(snap, "Bo", "bigpicdiscord", 100, ["Film Y"]);
      await nominate("2026-12-05", "Film Y");

      const rows = (await dbGetLeagueStandings()).rows;

      expect(rows.map((r) => [r.displayName, r.rank, r.currentRank])).toEqual([
        ["Ada", 1, 2],
        ["Bo", 1, 1],
      ]);
    });

    it("current awards is null with the split", async () => {
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      await seedPlayer(snap, "Bo", "bigpicdiscord", 100, ["Film X"]);
      await nominate("2026-12-05", "Film X");

      const [row] = (await dbGetLeagueStandings()).rows;

      expect(row).toMatchObject({ thisWeek: null, currentTotal: null, currentAwards: null });
    });

    it("snapshot carries the score cutoff", async () => {
      const snap = await seedSnapshot("2026-12-04T12:00:00Z");
      expect((await dbGetLeagueStandings()).snapshot?.scoreCutoff).toBe("2026-11-29");

      await db
        .update(mflvSnapshots)
        .set({ scoreCutoff: "2026-11-30" })
        .where(eq(mflvSnapshots.id, snap));
      expect((await dbGetLeagueStandings()).snapshot?.scoreCutoff).toBe("2026-11-30");
    });
  });
});
