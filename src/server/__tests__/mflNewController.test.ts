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
  loadStatus: "loading" | "complete" = "complete",
  lastSeenAt: string = capturedAt
): Promise<number> {
  const [row] = await db
    .insert(mflvSnapshots)
    .values({
      source: "live",
      sourceUrl: "https://example.test/league.json",
      capturedAt: new Date(capturedAt),
      lastSeenAt: new Date(lastSeenAt),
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
  await addToSnapshot(snapshotId, player.id, name, leagueName, score);
  return player.id;
}

async function addToSnapshot(
  snapshotId: number,
  playerId: number,
  name: string,
  leagueName: string | null,
  score: number
): Promise<void> {
  await db.insert(mflvSnapshotPlayers).values({
    snapshotId,
    playerId,
    displayName: name,
    leagueName,
    score,
  });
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
      { data: { league: "bigpicdiscord", snapshot: null, rows: [] } },
    ]);
  });
});
