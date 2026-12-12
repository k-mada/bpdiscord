import { Request, Response } from "express";
import { eq, sql } from "drizzle-orm";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import { IN_LEAGUE, dbLatestCompleteSnapshot } from "./mflNewController";
import { type FilmBoxOffice, dbBoxOfficeWindow, scoreCutoff, splitTitles } from "./mflvBoxOffice";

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
  thisWeek: number | null;
  /** League members who own the film in the latest snapshot, by name. */
  owners: Array<{ playerId: number; displayName: string }>;
}

const figures = (film: FilmBoxOffice | undefined): BoxOfficeFigures | null =>
  film ? { gross: film.gross, no1Weekends: film.no1Weekends, points: film.points } : null;

async function ownersAndPoints(snapshotId: number, title: string) {
  const [owners, points] = await Promise.all([
    db.execute<{ player_id: number; display_name: string }>(sql`
      SELECT player_id, display_name FROM mflv_snapshot_players
      WHERE snapshot_id = ${snapshotId} AND ${IN_LEAGUE}
        AND player_id IN (SELECT id FROM mflv_players WHERE ${title} = ANY(films))
      ORDER BY display_name
    `),
    db.execute<{ points: number | null }>(sql`
      SELECT fp.points FROM mflv_snapshot_film_points fp
      JOIN mflv_snapshots s ON s.id = fp.snapshot_id AND s.solved_at IS NOT NULL
      WHERE fp.snapshot_id = ${snapshotId} AND fp.vulture_title = ${title}
    `),
  ]);
  const [solved] = Array.from(points);
  return {
    owners: Array.from(owners, (o) => ({
      playerId: Number(o.player_id),
      displayName: o.display_name,
    })),
    official: solved?.points == null ? null : Number(solved.points),
    owned: solved !== undefined,
  };
}

/** One catalogue film with its latest official points and box-office split; null if unknown. */
export async function dbGetFilm(filmSlug: string): Promise<FilmDetail | null> {
  const [[film], latest] = await Promise.all([
    db.select().from(mflFilms).where(eq(mflFilms.filmSlug, filmSlug)),
    dbLatestCompleteSnapshot(),
  ]);
  if (!film) return null;

  const vultureTitle = film.vultureTitle ?? film.title;
  const cutoff = latest ? scoreCutoff(latest) : null;
  const [{ owners, official, owned }, window] = await Promise.all([
    latest
      ? ownersAndPoints(latest.id, vultureTitle)
      : { owners: [], official: null, owned: false },
    cutoff ? dbBoxOfficeWindow(cutoff) : null,
  ]);
  const split = window && owned ? splitTitles([vultureTitle], official, window) : null;
  const now = figures(window?.atThrough.get(vultureTitle));

  return {
    filmSlug: film.filmSlug,
    title: film.title,
    vultureTitle,
    price: film.price,
    releaseDate: film.releaseDate,
    snapshot:
      latest && cutoff
        ? { id: latest.id, vultureUpdatedOn: latest.vultureUpdatedOn, scoreCutoff: cutoff }
        : null,
    official,
    boxOffice: {
      atCutoff: figures(window?.atCutoff.get(vultureTitle)),
      now: now && window ? { ...now, through: window.through } : null,
    },
    split: split ? { boxOffice: split.boxOffice, awards: split.awards } : null,
    thisWeek: split ? split.thisWeek : null,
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
