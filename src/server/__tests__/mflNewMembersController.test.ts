/**
 * Integration tests for the /mfl-new member roster and unmapped-title queries.
 *
 * Run with: NODE_ENV=test yarn test
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { mflFilms, mflvSnapshotFilmPoints, mflvSnapshots } from "../db/schema";
import { dbGetMember, dbUnmappedTitles, getMember } from "../controllers/mflNewMembersController";
import { mockReqRes } from "./helpers/mockReqRes";
import { seedPlayer, seedSnapshot } from "./helpers/mflvSeed";
import { seedDaily, seedRelease } from "./helpers/bomSeed";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

async function solve(snapshotId: number, points: Record<string, number | null>) {
  await db.insert(mflvSnapshotFilmPoints).values(
    Object.entries(points).map(([vultureTitle, value]) => ({
      snapshotId,
      vultureTitle,
      points: value,
    }))
  );
  await db
    .update(mflvSnapshots)
    .set({ solvedAt: new Date() })
    .where(eq(mflvSnapshots.id, snapshotId));
}

const NO_SPLIT = { boxOffice: null, awards: null, thisWeek: null };

beforeAll(() => assertTestEnvironment());
beforeEach(() => cleanDatabase());
afterAll(() => closeDatabase());

describe("member roster", () => {
  it("maps films by title or vulture_title, and leaves unmapped titles bare", async () => {
    await db.insert(mflFilms).values([
      { filmSlug: "hamnet", title: "Hamnet", price: 30 },
      { filmSlug: "cliff", title: "The Adventures of Cliff Booth", price: 12,
        vultureTitle: "The Further Misadventures of Cliff Booth" },
    ]);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 60, [
      "Hamnet", "The Further Misadventures of Cliff Booth", "NAZA",
    ]);
    await solve(snap, { Hamnet: 40, "The Further Misadventures of Cliff Booth": 20, NAZA: null });

    const member = await dbGetMember(ada);

    expect(member).toEqual({
      playerId: ada,
      displayName: "Ada",
      leagueName: "bigpicdiscord",
      snapshot: { id: snap, vultureUpdatedOn: "2026-12-04" },
      officialTotal: 60,
      pointsAvailable: true,
      films: [
        { vultureTitle: "Hamnet", filmSlug: "hamnet", price: 30, points: 40, ...NO_SPLIT },
        { vultureTitle: "The Further Misadventures of Cliff Booth", filmSlug: "cliff", price: 12,
          points: 20, ...NO_SPLIT },
        { vultureTitle: "NAZA", filmSlug: null, price: null, points: null, ...NO_SPLIT },
      ],
    });
  });

  it("roster films carry their split and this week", async () => {
    await db.insert(mflFilms).values([
      { filmSlug: "x", title: "Film X" },
      { filmSlug: "y", title: "Film Y" },
    ]);
    await seedRelease("rlx", "Film X", "2026-11-06");
    await seedDaily("rlx", "2026-11-29", 30_000_000);
    await seedDaily("rlx", "2026-12-06", 40_000_000);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 100, ["Film X", "Film Y"]);
    await solve(snap, { "Film X": 45, "Film Y": null });

    const films = (await dbGetMember(ada))?.films;

    expect(films).toEqual([
      expect.objectContaining({ vultureTitle: "Film X", boxOffice: 40, awards: 5, thisWeek: 10 }),
      expect.objectContaining({ vultureTitle: "Film Y", boxOffice: 0, awards: null, thisWeek: 0 }),
    ]);
  });

  it("orders films by points desc, nulls last, then title", async () => {
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 15, ["D", "C", "B", "A"]);
    await solve(snap, { A: 5, B: null, C: 10, D: null });

    const member = await dbGetMember(ada);

    expect(member?.films.map((f) => f.vultureTitle)).toEqual(["C", "A", "B", "D"]);
  });

  it("an unsolved snapshot reports pointsAvailable false and no points", async () => {
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 15, ["A", "B"]);

    const member = await dbGetMember(ada);

    expect(member?.pointsAvailable).toBe(false);
    expect(member?.films.map((f) => f.points)).toEqual([null, null]);
  });

  it("returns a player outside the league", async () => {
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const cy = await seedPlayer(snap, "Cy", null, 0);

    const member = await dbGetMember(cy);

    expect(member).toMatchObject({ displayName: "Cy", leagueName: null, films: [] });
  });

  it("returns null for a player not in the latest snapshot", async () => {
    const old = await seedSnapshot("2026-12-01T12:00:00Z");
    const gone = await seedPlayer(old, "Gone", "bigpicdiscord", 5);
    await seedSnapshot("2026-12-04T12:00:00Z");

    expect(await dbGetMember(gone)).toBeNull();
  });

  it("getMember answers 404 for an unknown id and { data } for a known one", async () => {
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    const ada = await seedPlayer(snap, "Ada", "bigpicdiscord", 0);

    const miss = mockReqRes({ params: { playerId: "999999" } });
    await getMember(miss.req, miss.res);
    const hit = mockReqRes({ params: { playerId: String(ada) } });
    await getMember(hit.req, hit.res);

    expect(miss.statusCalls).toEqual([404]);
    expect(hit.jsonCalls).toEqual([{ data: expect.objectContaining({ playerId: ada }) }]);
  });
});

describe("unmapped titles", () => {
  it("is empty before any snapshot", async () => {
    expect(await dbUnmappedTitles()).toEqual([]);
  });

  it("lists latest-snapshot titles with no MFLFilms match, sorted and distinct", async () => {
    await db.insert(mflFilms).values([
      { filmSlug: "hamnet", title: "Hamnet", price: 30 },
      { filmSlug: "cliff", title: "The Adventures of Cliff Booth", price: 12,
        vultureTitle: "The Further Misadventures of Cliff Booth" },
    ]);
    const old = await seedSnapshot("2026-12-01T12:00:00Z");
    await seedPlayer(old, "Old", null, 0, ["Gone Film"]);
    const snap = await seedSnapshot("2026-12-04T12:00:00Z");
    await seedPlayer(snap, "Ada", "bigpicdiscord", 0, ["Terrestrial", "Hamnet", "NAZA"]);
    await seedPlayer(snap, "Cy", null, 0, ["NAZA", "The Further Misadventures of Cliff Booth"]);

    expect(await dbUnmappedTitles()).toEqual(["NAZA", "Terrestrial"]);
  });
});
