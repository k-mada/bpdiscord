import { Request, Response } from "express";
import { eq, sql } from "drizzle-orm";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import type { MflvSnapshot } from "../db/schema";
import { IN_LEAGUE, dbLatestCompleteSnapshot } from "./mflNewController";
import { type FilmBoxOffice, dbBoxOfficeWindow, scoreCutoff, updateDay } from "./mflvBoxOffice";
import { dbAwardsWindow, splitWithAwards } from "./mflvAwards";

interface BoxOfficeFigures {
  gross: number;
  no1Weekends: number;
  points: number;
}

export interface FilmDetail {
  filmSlug: string;
  title: string;
  /** coalesce(vulture_title, title). */
  vultureTitle: string;
  price: number | null;
  releaseDate: string | null;
  snapshot: { id: number; vultureUpdatedOn: string | null; scoreCutoff: string } | null;
  /** Solved points in the latest snapshot; null when unowned, unsolved or inseparable. */
  official: number | null;
  /** Both null before box office reaches the cutoff, or for a film with no BOM match. */
  boxOffice: {
    atCutoff: BoxOfficeFigures | null;
    now: (BoxOfficeFigures & { through: string }) | null;
  };
  /** Null before box office reaches the cutoff. */
  split: { boxOffice: number; awards: number | null } | null;
  /** Box-office gain plus award points announced after the update day. */
  thisWeek: number | null;
  awardsThisWeek: number | null;
  /** League members who own the film in the latest snapshot, by name. */
  owners: Array<{ playerId: number; displayName: string }>;
}

const figures = (film: FilmBoxOffice | undefined): BoxOfficeFigures | null =>
  film ? { gross: film.gross, no1Weekends: film.no1Weekends, points: film.points } : null;

async function ownership(snapshot: MflvSnapshot, title: string) {
  const [owners, any, points] = await Promise.all([
    db.execute<{ player_id: number; display_name: string }>(sql`
      SELECT player_id, display_name FROM mflv_snapshot_players
      WHERE snapshot_id = ${snapshot.id} AND ${IN_LEAGUE}
        AND player_id IN (SELECT id FROM mflv_players WHERE ${title} = ANY(films))
      ORDER BY display_name
    `),
    db.execute<{ owned: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM mflv_snapshot_players sp JOIN mflv_players p ON p.id = sp.player_id
        WHERE sp.snapshot_id = ${snapshot.id} AND ${title} = ANY(p.films)
      ) AS owned
    `),
    snapshot.solvedAt
      ? db.execute<{ points: number | null }>(sql`
          SELECT points FROM mflv_snapshot_film_points
          WHERE snapshot_id = ${snapshot.id} AND vulture_title = ${title}
        `)
      : [],
  ]);
  const [solved] = Array.from(points);
  return {
    owners: Array.from(owners, (o) => ({
      playerId: Number(o.player_id),
      displayName: o.display_name,
    })),
    owned: Array.from(any)[0]?.owned === true,
    official: solved?.points == null ? null : Number(solved.points),
  };
}

const NOT_OWNED = { owners: [], owned: false, official: null };

/** One catalogue film with its latest official points and box-office split; null if unknown. */
export async function dbGetFilm(filmSlug: string): Promise<FilmDetail | null> {
  const [[film], latest] = await Promise.all([
    db.select().from(mflFilms).where(eq(mflFilms.filmSlug, filmSlug)),
    dbLatestCompleteSnapshot(),
  ]);
  if (!film) return null;

  const vultureTitle = film.vultureTitle ?? film.title;
  const snapshot = latest
    ? { id: latest.id, vultureUpdatedOn: latest.vultureUpdatedOn, scoreCutoff: scoreCutoff(latest) }
    : null;
  const [{ owners, owned, official }, window, awardsWindow] = await Promise.all([
    latest ? ownership(latest, vultureTitle) : NOT_OWNED,
    snapshot ? dbBoxOfficeWindow(snapshot.scoreCutoff) : null,
    latest ? dbAwardsWindow(updateDay(latest)) : null,
  ]);
  const { boxOffice, awards, thisWeek, awardsThisWeek } = splitWithAwards(
    [vultureTitle],
    [film.filmSlug],
    official,
    owned ? window : null,
    awardsWindow,
  );
  const now = window?.atThrough.get(vultureTitle);

  return {
    filmSlug: film.filmSlug,
    title: film.title,
    vultureTitle,
    price: film.price,
    releaseDate: film.releaseDate,
    snapshot,
    official,
    boxOffice: {
      atCutoff: figures(window?.atCutoff.get(vultureTitle)),
      now: now && window
        ? { gross: now.gross, no1Weekends: now.no1Weekends, points: now.points, through: window.through }
        : null,
    },
    split: boxOffice === null ? null : { boxOffice, awards },
    thisWeek,
    awardsThisWeek,
    owners,
  };
}

export async function getFilm(req: Request, res: Response): Promise<void> {
  try {
    const film = await dbGetFilm(req.params.filmSlug as string);
    if (!film) {
      res.status(404).json({ error: "Film not found" });
      return;
    }
    res.json({ data: film });
  } catch (error) {
    console.error("Error loading MFL film:", error);
    res.status(500).json({ error: "Failed to load film" });
  }
}
