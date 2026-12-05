import { Request, Response } from "express";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { mflvSnapshots } from "../db/schema";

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
  }>;
}

export async function dbGetLeagueStandings(): Promise<LeagueStandings> {
  const [latest] = await db
    .select()
    .from(mflvSnapshots)
    .where(eq(mflvSnapshots.loadStatus, "complete"))
    .orderBy(desc(mflvSnapshots.capturedAt))
    .limit(1);

  if (!latest) {
    return { league: MFL_LEAGUE_NAME, snapshot: null, rows: [] };
  }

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
    WHERE snapshot_id = ${latest.id}
      AND btrim(league_name) = ${MFL_LEAGUE_NAME}
    ORDER BY rank, display_name
  `);

  return {
    league: MFL_LEAGUE_NAME,
    snapshot: {
      id: latest.id,
      capturedAt: latest.capturedAt.toISOString(),
      vultureUpdatedOn: latest.vultureUpdatedOn,
      source: latest.source as "live" | "wayback",
    },
    rows: Array.from(result, (r) => ({
      rank: Number(r.rank),
      playerId: Number(r.player_id),
      displayName: r.display_name,
      officialTotal: Number(r.score),
    })),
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
