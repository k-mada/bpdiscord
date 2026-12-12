import { Request, Response } from "express";
import { desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { mflvSnapshots, type MflvSnapshot } from "../db/schema";
import {
  type FilmBoxOffice,
  dbBoxOfficeAt,
  dbBoxOfficeThrough,
  scoreCutoff,
  splitOfficial,
} from "./mflvBoxOffice";

export const MFL_LEAGUE_NAME = "bigpicdiscord";

export interface LeagueStandings {
  league: string;
  snapshot: {
    id: number;
    capturedAt: string;
    vultureUpdatedOn: string | null;
    /** The box-office date this update scored through. */
    scoreCutoff: string;
    source: "live" | "wayback";
  } | null;
  /** The latest BOM date ingested; null before the first, and then the split fields are null. */
  boxOfficeThrough: string | null;
  rows: Array<{
    rank: number;
    playerId: number;
    displayName: string;
    officialTotal: number;
    /** Previous rank minus current rank; null with no previous league row. */
    movement: number | null;
    /** Box-office part of officialTotal at the cutoff, clamped to it. */
    boxOffice: number | null;
    awards: number | null;
    /** Box-office points gained since the cutoff. */
    thisWeek: number | null;
  }>;
}

// A literal, not a bind parameter, so the planner can use the partial league index.
const IN_LEAGUE = sql.raw(`btrim(league_name) = '${MFL_LEAGUE_NAME}'`);

/** The complete snapshot with the newest `last_seen_at`. */
export async function dbLatestCompleteSnapshot(): Promise<MflvSnapshot | undefined> {
  const [latest] = await db
    .select()
    .from(mflvSnapshots)
    .where(eq(mflvSnapshots.loadStatus, "complete"))
    .orderBy(desc(mflvSnapshots.lastSeenAt), desc(mflvSnapshots.id))
    .limit(1);
  return latest;
}

async function leagueRanks(snapshotId: number) {
  const result = await db.execute<{
    rank: number;
    player_id: number;
    display_name: string;
    score: number;
    films: string[];
  }>(sql`
    SELECT rank() OVER (ORDER BY score DESC)::int AS rank,
           player_id,
           display_name,
           score,
           (SELECT films FROM mflv_players p WHERE p.id = player_id) AS films
    FROM mflv_snapshot_players
    WHERE snapshot_id = ${snapshotId} AND ${IN_LEAGUE}
    ORDER BY rank, display_name
  `);
  return Array.from(result, (r) => ({
    rank: Number(r.rank),
    playerId: Number(r.player_id),
    displayName: r.display_name,
    officialTotal: Number(r.score),
    films: r.films,
  }));
}

/** The newest earlier snapshot whose league scores differ, so a feed change outside
 * the league does not reset movement. */
async function previousLeagueUpdate(latestId: number): Promise<number | null> {
  const league = (snapshotId: SQL) => sql`
    SELECT player_id, score FROM mflv_snapshot_players
    WHERE snapshot_id = ${snapshotId} AND ${IN_LEAGUE}`;
  const result = await db.execute<{ id: number }>(sql`
    SELECT s.id FROM mflv_snapshots s
    WHERE s.load_status = 'complete'
      AND s.id <> ${latestId}
      AND (EXISTS (${league(sql`s.id`)} EXCEPT ${league(sql`${latestId}`)})
        OR EXISTS (${league(sql`${latestId}`)} EXCEPT ${league(sql`s.id`)}))
    ORDER BY s.last_seen_at DESC, s.id DESC
    LIMIT 1
  `);
  const [row] = Array.from(result);
  return row ? Number(row.id) : null;
}

export async function dbGetLeagueStandings(): Promise<LeagueStandings> {
  const latest = await dbLatestCompleteSnapshot();

  if (!latest) {
    return { league: MFL_LEAGUE_NAME, snapshot: null, boxOfficeThrough: null, rows: [] };
  }

  const cutoff = scoreCutoff(latest);
  const [rows, previousId, through] = await Promise.all([
    leagueRanks(latest.id),
    previousLeagueUpdate(latest.id),
    dbBoxOfficeThrough(),
  ]);
  const [atCutoff, atThrough] = through
    ? await Promise.all([dbBoxOfficeAt(cutoff), dbBoxOfficeAt(through)])
    : [null, null];
  const sum = (films: string[], at: Map<string, FilmBoxOffice>) =>
    films.reduce((total, title) => total + (at.get(title)?.points ?? 0), 0);
  const previousRows = previousId === null ? [] : await leagueRanks(previousId);
  const previousRank = new Map(previousRows.map((r) => [r.playerId, r.rank]));

  return {
    league: MFL_LEAGUE_NAME,
    snapshot: {
      id: latest.id,
      capturedAt: latest.capturedAt.toISOString(),
      vultureUpdatedOn: latest.vultureUpdatedOn,
      scoreCutoff: cutoff,
      source: latest.source as "live" | "wayback",
    },
    boxOfficeThrough: through,
    rows: rows.map(({ films, ...r }) => {
      const before = previousRank.get(r.playerId);
      const movement = before === undefined ? null : before - r.rank;
      if (!atCutoff || !atThrough) {
        return { ...r, movement, boxOffice: null, awards: null, thisWeek: null };
      }
      const atCutoffPoints = sum(films, atCutoff);
      const { boxOffice, awards } = splitOfficial(r.officialTotal, atCutoffPoints);
      const thisWeek = sum(films, atThrough) - atCutoffPoints;
      return { ...r, movement, boxOffice, awards, thisWeek };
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
