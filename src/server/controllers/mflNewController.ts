import { Request, Response } from "express";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { mflvSnapshots, type MflvSnapshot } from "../db/schema";

export const MFL_LEAGUE_NAME = "bigpicdiscord";

export interface LeagueStandings {
  league: string;
  snapshot: {
    id: number;
    capturedAt: string;
    vultureUpdatedOn: string | null;
    source: "live" | "wayback";
  } | null;
  rows: Array<{
    rank: number;
    playerId: number;
    displayName: string;
    officialTotal: number;
    /** Previous rank minus current rank; null with no previous league row. */
    movement: number | null;
  }>;
}

/** Complete snapshots, newest `last_seen_at` first. */
export async function dbLatestCompleteSnapshots(limit: number): Promise<MflvSnapshot[]> {
  return db
    .select()
    .from(mflvSnapshots)
    .where(eq(mflvSnapshots.loadStatus, "complete"))
    .orderBy(desc(mflvSnapshots.lastSeenAt))
    .limit(limit);
}

async function leagueRanks(snapshotId: number) {
  const result = await db.execute<{
    rank: number;
    player_id: number;
    display_name: string;
    score: number;
  }>(sql`
    SELECT rank() OVER (ORDER BY score DESC)::int AS rank,
           player_id,
           display_name,
           score
    FROM mflv_snapshot_players
    WHERE snapshot_id = ${snapshotId}
      AND btrim(league_name) = ${MFL_LEAGUE_NAME}
    ORDER BY rank, display_name
  `);
  return Array.from(result, (r) => ({
    rank: Number(r.rank),
    playerId: Number(r.player_id),
    displayName: r.display_name,
    officialTotal: Number(r.score),
  }));
}

export async function dbGetLeagueStandings(): Promise<LeagueStandings> {
  const [latest, previous] = await dbLatestCompleteSnapshots(2);

  if (!latest) {
    return { league: MFL_LEAGUE_NAME, snapshot: null, rows: [] };
  }

  const [rows, previousRows] = await Promise.all([
    leagueRanks(latest.id),
    previous ? leagueRanks(previous.id) : [],
  ]);
  const previousRank = new Map(previousRows.map((r) => [r.playerId, r.rank]));

  return {
    league: MFL_LEAGUE_NAME,
    snapshot: {
      id: latest.id,
      capturedAt: latest.capturedAt.toISOString(),
      vultureUpdatedOn: latest.vultureUpdatedOn,
      source: latest.source as "live" | "wayback",
    },
    rows: rows.map((r) => {
      const before = previousRank.get(r.playerId);
      return { ...r, movement: before === undefined ? null : before - r.rank };
    }),
  };
}

export async function getStandings(req: Request, res: Response): Promise<void> {
  try {
    res.json({ data: await dbGetLeagueStandings() });
  } catch (error) {
    console.error("Error loading MFL standings:", error);
    res.status(500).json({ error: "Failed to load standings" });
  }
}
