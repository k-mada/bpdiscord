import { sql } from "drizzle-orm";

import { MFL_SEASON_START } from "../../shared/utilities";
import { db } from "../db";
import { mflvBoxOfficeRules } from "../db/schema";

export interface BoxOfficeRule {
  kind: "per_million" | "threshold" | "no1_weekend";
  thresholdUsd: number | null;
  points: number;
}

export interface FilmBoxOffice {
  filmSlug: string;
  /** coalesce(vulture_title, title): the key Vulture's rosters use. */
  matchTitle: string;
  gross: number;
  no1Weekends: number;
  points: number;
}

const etDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

export const todayEt = (): string => etDate.format(new Date());

const DAY_MS = 86_400_000;

/** The day of a Vulture update: its stated date, else the capture day in New York. */
export const updateDay = (s: { vultureUpdatedOn: string | null; capturedAt: Date }): string =>
  s.vultureUpdatedOn ?? etDate.format(s.capturedAt);

/**
 * The box-office date an update scored through: the manual cutoff if set, else
 * the Sunday on or before the day before the update (captured_at in ET when
 * Vulture gave no update date).
 */
export function scoreCutoff(s: {
  scoreCutoff: string | null;
  vultureUpdatedOn: string | null;
  capturedAt: Date;
}): string {
  if (s.scoreCutoff) return s.scoreCutoff;
  const asOf = updateDay(s);
  const dayBefore = new Date(Date.parse(`${asOf}T00:00:00Z`) - DAY_MS);
  return new Date(dayBefore.getTime() - dayBefore.getUTCDay() * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export function boxOfficePoints(
  gross: number,
  no1Weekends: number,
  rules: BoxOfficeRule[],
): number {
  let points = 0;
  for (const rule of rules) {
    if (rule.kind === "per_million") points += Math.floor(gross / 1_000_000) * rule.points;
    else if (rule.kind === "no1_weekend") points += no1Weekends * rule.points;
    else if (gross >= (rule.thresholdUsd ?? Infinity)) points += rule.points;
  }
  return points;
}

export async function dbBoxOfficeRules(): Promise<BoxOfficeRule[]> {
  return (await db.select().from(mflvBoxOfficeRules)) as BoxOfficeRule[];
}

/** Every film's box office at `date`, keyed by its Vulture title. Films with none are absent. */
export async function dbBoxOfficeAt(
  date: string,
  rules: BoxOfficeRule[],
): Promise<Map<string, FilmBoxOffice>> {
  const result = await db.execute<{ film_slug: string; match_title: string; gross: string | null; no1: string }>(sql`
      WITH films AS (
        SELECT film_slug, coalesce(vulture_title, title) AS match_title,
               coalesce(bom_title, title) AS bom_key
        FROM "MFLFilms"
      ),
      rel AS (
        SELECT f.film_slug, r.release_id
        FROM films f
        JOIN mflv_bom_releases r ON r.title = f.bom_key AND r.release_start >= ${MFL_SEASON_START}
      ),
      gross AS (
        SELECT DISTINCT ON (film_slug) film_slug, gross
        FROM (
          SELECT rel.film_slug, b.date, b.gross_to_date AS gross, 1 AS rank
          FROM rel JOIN mflv_box_office b ON b.release_id = rel.release_id
          WHERE b.date <= ${date}
          UNION ALL
          SELECT film_slug, on_date, gross_to_date, 0
          FROM mflv_box_office_overrides
          WHERE on_date <= ${date}
        ) g
        ORDER BY film_slug, date DESC, rank, gross DESC
      ),
      no1 AS (
        SELECT rel.film_slug, count(*) AS n
        FROM rel JOIN mflv_box_office_weekends w ON w.release_id = rel.release_id
        WHERE w.weekend_end <= ${date}
        GROUP BY rel.film_slug
      )
      SELECT f.film_slug, f.match_title, g.gross, coalesce(n.n, 0) AS no1
      FROM films f
      LEFT JOIN gross g USING (film_slug)
      LEFT JOIN no1 n USING (film_slug)
      WHERE g.film_slug IS NOT NULL OR n.film_slug IS NOT NULL
    `);

  const films = new Map<string, FilmBoxOffice>();
  for (const row of result) {
    const gross = Number(row.gross ?? 0);
    const no1Weekends = Number(row.no1);
    films.set(row.match_title, {
      filmSlug: row.film_slug,
      matchTitle: row.match_title,
      gross,
      no1Weekends,
      points: boxOfficePoints(gross, no1Weekends, rules),
    });
  }
  return films;
}

/** The latest box-office date, BOM fact or override; null before the first. */
export async function dbBoxOfficeThrough(): Promise<string | null> {
  const [row] = await db.execute<{ through: string | null }>(sql`
    SELECT greatest(
      (SELECT max(date) FROM mflv_box_office),
      (SELECT max(on_date) FROM mflv_box_office_overrides)
    )::text AS through
  `);
  return row?.through ?? null;
}

/** Splits an official total; box office never exceeds it, and the excess is the overshoot. */
export function splitOfficial(
  official: number | null,
  boxOffice: number,
): { boxOffice: number; awards: number | null; overshoot: number } {
  if (official === null) return { boxOffice, awards: null, overshoot: 0 };
  const clamped = Math.min(boxOffice, official);
  return { boxOffice: clamped, awards: official - clamped, overshoot: boxOffice - clamped };
}

const NO_SPLIT = { boxOffice: null, awards: null, thisWeek: null, overshoot: null } as const;

export interface BoxOfficeWindow {
  cutoff: string;
  /** The latest BOM date ingested. */
  through: string;
  atCutoff: Map<string, FilmBoxOffice>;
  atThrough: Map<string, FilmBoxOffice>;
}

/** Box office at an update's cutoff and now; null until box office reaches the cutoff. */
export async function dbBoxOfficeWindow(cutoff: string): Promise<BoxOfficeWindow | null> {
  const [through, rules] = await Promise.all([dbBoxOfficeThrough(), dbBoxOfficeRules()]);
  if (!through || through < cutoff) return null;
  const [atCutoff, atThrough] = await Promise.all([
    dbBoxOfficeAt(cutoff, rules),
    through === cutoff ? null : dbBoxOfficeAt(through, rules),
  ]);
  return { cutoff, through, atCutoff, atThrough: atThrough ?? atCutoff };
}

/** Splits an official total over Vulture titles, plus the box office gained since the
 * cutoff. All null without a window. */
export function splitTitles(
  titles: string[],
  official: number | null,
  w: BoxOfficeWindow | null,
) {
  if (!w) return NO_SPLIT;
  const points = (at: Map<string, FilmBoxOffice>) =>
    titles.reduce((total, title) => total + (at.get(title)?.points ?? 0), 0);
  const atCutoff = points(w.atCutoff);
  return { ...splitOfficial(official, atCutoff), thisWeek: points(w.atThrough) - atCutoff };
}
