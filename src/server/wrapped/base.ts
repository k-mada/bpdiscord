import { sql, type SQL } from "drizzle-orm";

import type { FilmRef } from "../../shared/wrapped";

import type { Transaction as Tx } from "../db/utils";

export type { Tx };

const TV_SLUGS = ["stranger-things-5-the-finale", "twin-peaks"];

/**
 * `WITH logs AS (…), mr AS (…)` for one year. `logs` is every in-scope log: Discord members only,
 * TV excluded. `mr` is one rating per member per film, the latest rated log that year.
 */
export function ctes(year: number): SQL {
  return sql`WITH logs AS (
    SELECT de.viewing_id, de.lbusername, de.film_slug, de.watched_on, de.rating, de.rewatch,
           coalesce(de.has_review, false) AS has_review,
           coalesce(a.title, f.title, de.film_slug) AS title, a.poster_path AS poster,
           coalesce(f.release_year, a.release_year) AS release_year, f.lb_rating,
           a.runtime_min AS runtime, a.original_language AS lang, a.genres, a.tmdb_id
    FROM user_diary_entries de
    JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
    LEFT JOIN "Films" f ON f.film_slug = de.film_slug
    LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
    WHERE de.watched_on >= make_date(${year}::int, 1, 1)
      AND de.watched_on < make_date(${year}::int + 1, 1, 1)
      AND coalesce(f.tmdb_link, '') NOT LIKE '%/tv/%'
      AND de.film_slug NOT IN ${TV_SLUGS}
  ),
  mr AS (
    SELECT DISTINCT ON (lbusername, film_slug) lbusername, film_slug, rating, title, poster, release_year, lb_rating, genres, tmdb_id
    FROM logs
    WHERE rating IS NOT NULL
    ORDER BY lbusername, film_slug, watched_on DESC, viewing_id DESC
  )`;
}

export async function rows<T>(tx: Tx, query: SQL): Promise<T[]> {
  return [...(await tx.execute<Record<string, unknown>>(query))] as T[];
}

/** For aggregate queries that always return exactly one row. */
export async function one<T>(tx: Tx, query: SQL): Promise<T> {
  const [row] = await rows<T>(tx, query);
  if (!row) throw new Error("Expected one row, got none");
  return row;
}

/** Code-unit order: unlike localeCompare it cannot vary with ICU or the Node version. */
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface FilmRow {
  film_slug: string;
  title: string;
  poster: string | null;
}

export const filmRef = (row: FilmRow): FilmRef => ({ slug: row.film_slug, title: row.title, poster: row.poster });
