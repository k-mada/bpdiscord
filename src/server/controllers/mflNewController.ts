import { Request, Response } from "express";
import { desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { mflvSnapshots, type MflvSnapshot } from "../db/schema";
import { dbBoxOfficeWindow, scoreCutoff, updateDay } from "./mflvBoxOffice";
import { dbAwardsWindow, splitWithAwards } from "./mflvAwards";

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
    /** Box-office points gained since the cutoff plus award points announced after the update day. */
    thisWeek: number | null;
    /** officialTotal plus thisWeek; the current* fields are null with the split. */
    currentTotal: number | null;
    /** Rank by currentTotal; ties share a rank. */
    currentRank: number | null;
    currentBoxOffice: number | null;
    currentAwards: number | null;
  }>;
}

// A literal, not a bind parameter, so the planner can use the partial league index.
export const IN_LEAGUE = sql.raw(`btrim(league_name) = '${MFL_LEAGUE_NAME}'`);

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
    slugs: string[];
  }>(sql`
    SELECT rank() OVER (ORDER BY score DESC)::int AS rank,
           player_id,
           display_name,
           score,
           (SELECT films FROM mflv_players p WHERE p.id = player_id) AS films,
           (SELECT coalesce(array_agg(m.film_slug), '{}')
            FROM mflv_players p
            CROSS JOIN LATERAL unnest(p.films) AS f(title)
            JOIN "MFLFilms" m ON coalesce(m.vulture_title, m.title) = f.title
            WHERE p.id = player_id) AS slugs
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
    slugs: r.slugs,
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

const plus = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

function withCurrentRank<R extends { currentTotal: number | null }>(rows: R[]) {
  const totals = rows.map((r) => r.currentTotal);
  return rows.map((r) => {
    const total = r.currentTotal;
    const above = totals.filter((t) => t !== null && total !== null && t > total).length;
    return { ...r, currentRank: total === null ? null : 1 + above };
  });
}

export async function dbGetLeagueStandings(): Promise<LeagueStandings> {
  const latest = await dbLatestCompleteSnapshot();

  if (!latest) {
    return { league: MFL_LEAGUE_NAME, snapshot: null, boxOfficeThrough: null, rows: [] };
  }

  const cutoff = scoreCutoff(latest);
  const [rows, previousRows, window, awardsWindow] = await Promise.all([
    leagueRanks(latest.id),
    previousLeagueUpdate(latest.id).then((id) => (id === null ? [] : leagueRanks(id))),
    dbBoxOfficeWindow(cutoff),
    dbAwardsWindow(updateDay(latest)),
  ]);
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
    boxOfficeThrough: window?.through ?? null,
    rows: withCurrentRank(
      rows.map(({ films, slugs, ...r }) => {
        const before = previousRank.get(r.playerId);
        const movement = before === undefined ? null : before - r.rank;
        const { boxOffice, awards, thisWeek, boxOfficeThisWeek, awardsThisWeek } =
          splitWithAwards(films, slugs, r.officialTotal, window, awardsWindow);
        return {
          ...r,
          movement,
          boxOffice,
          awards,
          thisWeek,
          currentTotal: plus(r.officialTotal, thisWeek),
          currentBoxOffice: plus(boxOffice, boxOfficeThisWeek),
          currentAwards: plus(awards, awardsThisWeek),
        };
      }),
    ),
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
