/**
 * Integration tests for the /mfl-new standings query over the mflv_* tables.
 *
 * Run with: NODE_ENV=test yarn test
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";

import { db } from "../db";
import { mflvSnapshots, mflvPlayers, mflvSnapshotPlayers } from "../db/schema";
import { dbGetLeagueStandings, getStandings } from "../controllers/mflNewController";
import { mockReqRes } from "./helpers/mockReqRes";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

let hashCounter = 0;

async function seedSnapshot(
  capturedAt: string,
  loadStatus: "loading" | "complete" = "complete"
): Promise<number> {
  const [row] = await db
    .insert(mflvSnapshots)
    .values({
      source: "live",
      sourceUrl: "https://example.test/league.json",
      capturedAt: new Date(capturedAt),
      vultureUpdatedOn: capturedAt.slice(0, 10),
      contentHash: `hash-${hashCounter++}`,
      rawPath: `raw/${hashCounter}.json`,
      playerCount: 0,
      loadStatus,
    })
    .returning({ id: mflvSnapshots.id });
  if (!row) throw new Error("Seed failed: mflvSnapshots insert returned no row");
  return row.id;
}

async function seedPlayer(
  snapshotId: number,
  name: string,
  leagueName: string | null,
  score: number
): Promise<number> {
  const [player] = await db
    .insert(mflvPlayers)
    .values({
      displayName: name,
      leagueName,
      films: [],
      firstSeenSnapshotId: snapshotId,
      lastSeenSnapshotId: snapshotId,
    })
    .returning({ id: mflvPlayers.id });
  if (!player) throw new Error(`Seed failed: mflvPlayers insert for ${name}`);
  await db.insert(mflvSnapshotPlayers).values({
    snapshotId,
    playerId: player.id,
    displayName: name,
    leagueName,
    score,
  });
  return player.id;
}

describe("league standings", () => {
  beforeAll(() => assertTestEnvironment());
  beforeEach(() => cleanDatabase());
  afterAll(() => closeDatabase());

  it("returns null snapshot and no rows when nothing is captured", async () => {
    expect(await dbGetLeagueStandings()).toEqual({
      league: "bigpicdiscord",
      snapshot: null,
      rows: [],
    });
  });

  it("uses the latest complete snapshot by captured_at", async () => {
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

  it("getStandings wraps the standings in { data }", async () => {
    const { req, res, jsonCalls } = mockReqRes();

    await getStandings(req, res);

    expect(jsonCalls).toEqual([
      { data: { league: "bigpicdiscord", snapshot: null, rows: [] } },
    ]);
  });
});
