import { Request, Response } from "express";
import { sql } from "drizzle-orm";
import { MFL_SEASON_START } from "../../shared/utilities";
import { db } from "../db";
import { dbLatestCompleteSnapshot } from "./mflNewController";
import {
  dbBoxOfficeAt,
  dbBoxOfficeRules,
  dbBoxOfficeWindow,
  scoreCutoff,
  updateDay,
} from "./mflvBoxOffice";
import { dbAwardsWindow, splitWithAwards } from "./mflvAwards";

export interface MemberRoster {
  playerId: number;
  displayName: string;
  leagueName: string | null;
  snapshot: { id: number; vultureUpdatedOn: string | null };
  officialTotal: number;
  /** False until the worker has solved this snapshot's per-film points. */
  pointsAvailable: boolean;
  films: Array<{
    vultureTitle: string;
    filmSlug: string | null;
    price: number | null;
    /** Null where the solve cannot separate this film from its co-owned films. */
    points: number | null;
    /** Box-office part of points; null before box office reaches the cutoff. */
    boxOffice: number | null;
    /** Null also where points is null. */
    awards: number | null;
    /** Box-office gain plus award points announced after the update day. */
    thisWeek: number | null;
    awardsThisWeek: number | null;
  }>;
}

/** The player's roster in the latest complete snapshot; null if they are not in it. */
export async function dbGetMember(playerId: number): Promise<MemberRoster | null> {
  const latest = await dbLatestCompleteSnapshot();
  if (!latest) return null;

  const [result, window, awardsWindow] = await Promise.all([
    db.execute<{
      display_name: string;
      league_name: string | null;
      score: number;
      vulture_title: string | null;
      points: number | null;
      film_slug: string | null;
      price: number | null;
    }>(sql`
      SELECT sp.display_name, sp.league_name, sp.score,
             f.title AS vulture_title, fp.points, m.film_slug, m.price
      FROM mflv_snapshot_players sp
      JOIN mflv_players p ON p.id = sp.player_id
      LEFT JOIN LATERAL unnest(p.films) AS f(title) ON true
      LEFT JOIN mflv_snapshot_film_points fp
        ON fp.snapshot_id = sp.snapshot_id AND fp.vulture_title = f.title
      LEFT JOIN "MFLFilms" m ON coalesce(m.vulture_title, m.title) = f.title
      WHERE sp.snapshot_id = ${latest.id} AND sp.player_id = ${playerId}
      ORDER BY fp.points DESC NULLS LAST, f.title
    `),
    dbBoxOfficeWindow(scoreCutoff(latest)),
    dbAwardsWindow(updateDay(latest)),
  ]);
  const rows = Array.from(result);
  const [first] = rows;
  if (!first) return null;

  return {
    playerId,
    displayName: first.display_name,
    leagueName: first.league_name,
    snapshot: { id: latest.id, vultureUpdatedOn: latest.vultureUpdatedOn },
    officialTotal: Number(first.score),
    pointsAvailable: latest.solvedAt !== null,
    films: rows
      .filter((r) => r.vulture_title !== null)
      .map((r) => {
        const vultureTitle = r.vulture_title as string;
        const points = r.points === null ? null : Number(r.points);
        const { boxOffice, awards, thisWeek, awardsThisWeek } = splitWithAwards(
          [vultureTitle],
          r.film_slug ? [r.film_slug] : [],
          points,
          window,
          awardsWindow,
        );
        return {
          vultureTitle,
          filmSlug: r.film_slug,
          price: r.price === null ? null : Number(r.price),
          points,
          boxOffice,
          awards,
          thisWeek,
          awardsThisWeek,
        };
      }),
  };
}

export async function getMember(req: Request, res: Response): Promise<void> {
  try {
    const member = await dbGetMember(Number(req.params.playerId));
    if (!member) {
      res.status(404).json({ error: "Member not found in the latest snapshot" });
      return;
    }
    res.json({ data: member });
  } catch (error) {
    console.error("Error loading MFL member:", error);
    res.status(500).json({ error: "Failed to load member" });
  }
}

/** Titles owned in the latest complete snapshot that match no `MFLFilms` row. */
export async function dbUnmappedTitles(): Promise<string[]> {
  const latest = await dbLatestCompleteSnapshot();
  if (!latest) return [];

  const result = await db.execute<{ title: string }>(sql`
    SELECT DISTINCT f.title
    FROM mflv_snapshot_players sp
    JOIN mflv_players p ON p.id = sp.player_id
    CROSS JOIN LATERAL unnest(p.films) AS f(title)
    WHERE sp.snapshot_id = ${latest.id}
      AND NOT EXISTS (
        SELECT 1 FROM "MFLFilms" m WHERE coalesce(m.vulture_title, m.title) = f.title
      )
    ORDER BY f.title
  `);
  return Array.from(result, (r) => r.title);
}

export async function getUnmappedTitles(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ data: await dbUnmappedTitles() });
  } catch (error) {
    console.error("Error loading unmapped Vulture titles:", error);
    res.status(500).json({ error: "Failed to load unmapped titles" });
  }
}

export interface BoxOfficeFlags {
  /** In-season films released by the cutoff with no box office: fix `bom_title` or add an override. */
  unmatched: string[];
  /** Films whose box-office points at the cutoff exceed their official points, largest gap first. */
  overshoot: Array<{ title: string; official: number; boxOffice: number }>;
}

/** Box-office problems an admin fixes in Studio, as of the latest complete snapshot's cutoff. */
export async function dbBoxOfficeFlags(): Promise<BoxOfficeFlags> {
  const latest = await dbLatestCompleteSnapshot();
  if (!latest) return { unmatched: [], overshoot: [] };
  const cutoff = scoreCutoff(latest);

  const [boxOffice, released, solved] = await Promise.all([
    dbBoxOfficeRules().then((rules) => dbBoxOfficeAt(cutoff, rules)),
    db.execute<{ film_slug: string; title: string }>(sql`
      SELECT film_slug, title FROM "MFLFilms"
      WHERE release_date BETWEEN ${MFL_SEASON_START} AND ${cutoff}
      ORDER BY title
    `),
    db.execute<{ vulture_title: string; points: number }>(sql`
      SELECT vulture_title, points FROM mflv_snapshot_film_points
      WHERE snapshot_id = ${latest.id} AND points IS NOT NULL
    `),
  ]);

  const matched = new Set(Array.from(boxOffice.values(), (f) => f.filmSlug));
  const unmatched = Array.from(released)
    .filter((f) => !matched.has(f.film_slug))
    .map((f) => f.title);

  const gap = (f: BoxOfficeFlags["overshoot"][number]) => f.boxOffice - f.official;
  const overshoot = Array.from(solved, (r) => ({
    title: r.vulture_title,
    official: Number(r.points),
    boxOffice: boxOffice.get(r.vulture_title)?.points ?? 0,
  }))
    .filter((f) => gap(f) > 0)
    .sort((a, b) => gap(b) - gap(a) || a.title.localeCompare(b.title));

  return { unmatched, overshoot };
}

export async function getBoxOfficeFlags(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ data: await dbBoxOfficeFlags() });
  } catch (error) {
    console.error("Error loading box-office flags:", error);
    res.status(500).json({ error: "Failed to load box-office flags" });
  }
}
