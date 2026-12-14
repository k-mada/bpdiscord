import { db } from "../../db";
import { eq } from "drizzle-orm";
import {
  mflvJobs,
  mflvSnapshots,
  mflvPlayers,
  mflvSnapshotPlayers,
  mflvSnapshotFilmPoints,
} from "../../db/schema";

let hashCounter = 0;

export async function seedSnapshot(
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

export async function seedPlayer(
  snapshotId: number,
  name: string,
  leagueName: string | null,
  score: number,
  films: string[] = []
): Promise<number> {
  const [player] = await db
    .insert(mflvPlayers)
    .values({
      displayName: name,
      leagueName,
      films,
      firstSeenSnapshotId: snapshotId,
      lastSeenSnapshotId: snapshotId,
    })
    .returning({ id: mflvPlayers.id });
  if (!player) throw new Error(`Seed failed: mflvPlayers insert for ${name}`);
  await addToSnapshot(snapshotId, player.id, name, leagueName, score);
  return player.id;
}

export async function addToSnapshot(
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

/** Stores solved per-film points and marks the snapshot solved. */
export async function seedSolve(
  snapshotId: number,
  points: Record<string, number | null>
): Promise<void> {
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

export const insertRunning = (kind: string) =>
  db.insert(mflvJobs).values({ kind, trigger: "schedule", status: "running" });
