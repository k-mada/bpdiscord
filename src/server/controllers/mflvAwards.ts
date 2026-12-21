import { sql } from "drizzle-orm";

import { MFL_SEASON, normCategory } from "../../shared/utilities";
import { db } from "../db";
import { type BoxOfficeWindow, splitTitles, todayEt } from "./mflvBoxOffice";

export interface AwardLine {
  eventId: number;
  event: string;
  kind: "nominations" | "winners";
  announcedOn: string;
  category: string;
  nominee: string;
  isWin: boolean;
  points: number;
  /** How the category scored: a calendar label, the event's catch-all, or not at all. */
  via: "label" | "catchAll" | "none";
  source: "wikipedia" | "manual";
}

interface EventPoints {
  byCategory: Map<string, number>;
  catchAll: number | null;
}

async function dbEventPoints(through: string): Promise<Map<number, EventPoints>> {
  const rows = await db.execute<{
    eventId: number;
    label: string;
    points: number;
    aliases: string[];
  }>(sql`
    SELECT c.event_id AS "eventId", c.label, c.points, c.wiki_categories AS aliases
    FROM mflv_award_categories c
    JOIN mflv_award_events e ON e.id = c.event_id
    WHERE e.season = ${MFL_SEASON} AND e.announced_on <= ${through}
    ORDER BY c.event_id, c.label
  `);
  const events = new Map<number, EventPoints>();
  const event = (id: number) => {
    const found = events.get(id) ?? { byCategory: new Map<string, number>(), catchAll: null };
    events.set(id, found);
    return found;
  };
  const claim = (id: number, name: string, points: number) => {
    const key = normCategory(name);
    if (!event(id).byCategory.has(key)) event(id).byCategory.set(key, points);
  };
  // Labels claim their key before any alias, so a colliding alias never overrides one.
  for (const { eventId, label, points } of rows) {
    if (label === "*") event(eventId).catchAll = points;
    else claim(eventId, label, points);
  }
  for (const { eventId, label, points, aliases } of rows) {
    if (label !== "*") for (const alias of aliases) claim(eventId, alias, points);
  }
  return events;
}

function score(
  row: { category: string },
  event: EventPoints | undefined,
): Pick<AwardLine, "points" | "via"> {
  const labelled = event?.byCategory.get(normCategory(row.category));
  if (labelled !== undefined) return { points: labelled, via: "label" };
  if (event?.catchAll != null) return { points: event.catchAll, via: "catchAll" };
  return { points: 0, via: "none" };
}

/**
 * Award lines per `MFLFilms` slug for this season's events announced through `through`,
 * oldest first. A winners event keeps only wins; a suppression hides only a Wikipedia row.
 */
export async function dbAwardLines(through: string): Promise<Map<string, AwardLine[]>> {
  const [rows, events] = await Promise.all([
    db.execute<Omit<AwardLine, "points" | "via"> & { filmSlug: string; resultId: number }>(sql`
      SELECT * FROM (
        SELECT DISTINCT ON (r.id)
               f.film_slug AS "filmSlug", e.id AS "eventId", e.name AS event, e.kind,
               e.announced_on::text AS "announcedOn", r.category, r.nominee_text AS nominee,
               r.is_win AS "isWin", r.source, r.id AS "resultId"
        FROM mflv_award_results r
        JOIN mflv_award_events e ON e.id = r.event_id
        JOIN "MFLFilms" f
          ON lower(coalesce(f.award_title, f.title)) IN (lower(r.film_title), lower(r.film_link))
        WHERE e.season = ${MFL_SEASON}
          AND e.announced_on <= ${through}
          AND (e.kind = 'nominations' OR r.is_win)
          AND NOT (r.source = 'wikipedia' AND EXISTS (
            SELECT 1 FROM mflv_award_suppressions s
            WHERE s.event_id = r.event_id AND s.category = r.category
              AND s.nominee_text = r.nominee_text))
        ORDER BY r.id,
                 lower(coalesce(f.award_title, f.title)) = lower(r.film_link) DESC NULLS LAST
      ) one_film_per_result
      ORDER BY "announcedOn", "eventId", "resultId"
    `),
    dbEventPoints(through),
  ]);
  const byFilm = new Map<string, AwardLine[]>();
  for (const { filmSlug, resultId, ...row } of rows) {
    const lines = byFilm.get(filmSlug) ?? [];
    byFilm.set(filmSlug, lines);
    lines.push({ ...row, ...score(row, events.get(row.eventId)) });
  }
  return byFilm;
}

export const awardPointsAt = (lines: AwardLine[], date: string): number =>
  lines.reduce((total, l) => (l.announcedOn <= date ? total + l.points : total), 0);

/** Award lines through today, with the cutoff that splits official from gained. */
export interface AwardsWindow {
  cutoff: string;
  byFilm: Map<string, AwardLine[]>;
}

export async function dbAwardsWindow(cutoff: string, today = todayEt()): Promise<AwardsWindow> {
  return { cutoff, byFilm: await dbAwardLines(today) };
}

/** Award points the films gained after the cutoff, through today. */
export const awardGain = (slugs: string[], w: AwardsWindow): number =>
  [...new Set(slugs)]
    .flatMap((slug) => w.byFilm.get(slug) ?? [])
    .reduce((total, l) => (l.announcedOn > w.cutoff ? total + l.points : total), 0);

/** splitTitles with the films' award gain added to thisWeek, plus its two parts.
 * All null without a box-office window. */
export function splitWithAwards(
  titles: string[],
  slugs: string[],
  official: number | null,
  bo: BoxOfficeWindow | null,
  aw: AwardsWindow | null,
) {
  const split = splitTitles(titles, official, bo);
  if (split.thisWeek === null) return { ...split, boxOfficeThisWeek: null, awardsThisWeek: null };
  const gain = aw ? awardGain(slugs, aw) : 0;
  return {
    ...split,
    thisWeek: split.thisWeek + gain,
    boxOfficeThisWeek: split.thisWeek,
    awardsThisWeek: gain,
  };
}
