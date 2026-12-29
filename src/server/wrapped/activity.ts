import { sql } from "drizzle-orm";

import { WRAPPED_SIZES, type Wrapped, type WrappedRules } from "../../shared/wrapped";
import { ctes, filmRef, one, rows, type FilmRow, type Tx } from "./base";

const { introPosters: INTRO_POSTERS, top: TOP } = WRAPPED_SIZES;

export async function dataThrough(tx: Tx, year: number): Promise<string> {
  const row = await one<{ d: string }>(tx, sql`${ctes(year)} SELECT max(watched_on)::text AS d FROM logs`);
  return row.d;
}

export async function intro(tx: Tx, year: number): Promise<Wrapped["intro"]> {
  const result = await rows<{ poster: string }>(
    tx,
    sql`${ctes(year)}
    SELECT min(poster) AS poster FROM logs WHERE poster IS NOT NULL
    GROUP BY film_slug ORDER BY count(*) DESC, min(title), film_slug LIMIT ${INTRO_POSTERS}`,
  );
  return { posters: result.map((r) => r.poster) };
}

export async function hours(tx: Tx, year: number): Promise<Wrapped["hours"]> {
  return one<Wrapped["hours"]>(
    tx,
    sql`${ctes(year)}
    SELECT coalesce(round(sum(runtime) / 60.0), 0)::int AS hours, count(DISTINCT lbusername)::int AS members FROM logs`,
  );
}

export async function ratings(tx: Tx, year: number): Promise<Wrapped["ratings"]> {
  return one<Wrapped["ratings"]>(
    tx,
    sql`${ctes(year)}
    SELECT (SELECT count(*) FROM mr)::int AS ratings,
           count(*) FILTER (WHERE has_review)::int AS reviews,
           count(*)::int AS logs,
           count(DISTINCT lbusername) FILTER (WHERE has_review)::int AS reviewers,
           count(DISTINCT lbusername)::int AS members
    FROM logs`,
  );
}

export async function rewatch(tx: Tx, year: number): Promise<Wrapped["rewatch"]> {
  const totals = await one<{ rewatches: number; logs: number }>(
    tx,
    sql`${ctes(year)} SELECT count(*) FILTER (WHERE rewatch)::int AS rewatches, count(*)::int AS logs FROM logs`,
  );
  const top = await rows<FilmRow & { rewatches: number; members: number }>(
    tx,
    sql`${ctes(year)}
    SELECT film_slug, min(title) AS title, min(poster) AS poster,
           count(*)::int AS rewatches, count(DISTINCT lbusername)::int AS members
    FROM logs WHERE rewatch
    GROUP BY film_slug ORDER BY rewatches DESC, members DESC, min(title), film_slug LIMIT ${TOP}`,
  );
  return { ...totals, top: top.map((r) => ({ ...filmRef(r), rewatches: r.rewatches, members: r.members })) };
}

export async function heat(tx: Tx, year: number): Promise<Wrapped["heat"]> {
  return rows<Wrapped["heat"][number]>(
    tx,
    sql`${ctes(year)}
    SELECT d::date::text AS date, count(l.viewing_id)::int AS logs, count(DISTINCT l.lbusername)::int AS members
    FROM generate_series(make_date(${year}::int, 1, 1), (SELECT max(watched_on) FROM logs), interval '1 day') AS d
    LEFT JOIN logs l ON l.watched_on = d::date
    GROUP BY d ORDER BY d`,
  );
}

export async function when(tx: Tx, year: number): Promise<Wrapped["when"]> {
  const counts = await rows<{ kind: "m" | "d"; k: number; n: number }>(
    tx,
    sql`${ctes(year)}
    SELECT 'm' AS kind, extract(month FROM watched_on)::int AS k, count(*)::int AS n FROM logs GROUP BY 2
    UNION ALL
    SELECT 'd', extract(isodow FROM watched_on)::int, count(*)::int FROM logs GROUP BY 2`,
  );
  const months = Array<number>(12).fill(0);
  const weekdays = Array<number>(7).fill(0);
  for (const { kind, k, n } of counts) (kind === "m" ? months : weekdays)[k - 1] = n;
  return { months, weekdays };
}

export async function days(tx: Tx, year: number, rules: WrappedRules): Promise<Wrapped["days"]> {
  const result = await rows<{
    date: string;
    members: number;
    logs: number;
    film_slug: string | null;
    title: string | null;
    poster: string | null;
    film_logs: number | null;
  }>(
    tx,
    sql`${ctes(year)},
    d AS (
      SELECT watched_on, count(DISTINCT lbusername)::int AS members, count(*)::int AS logs
      FROM logs GROUP BY watched_on ORDER BY members DESC, logs DESC, watched_on LIMIT ${TOP}
    ),
    f AS (
      SELECT l.watched_on, l.film_slug, min(l.title) AS title, min(l.poster) AS poster, count(*)::int AS logs
      FROM logs l JOIN d USING (watched_on) GROUP BY l.watched_on, l.film_slug
    ),
    r AS (
      SELECT *, row_number() OVER w AS rn, lead(logs) OVER w AS next_logs
      FROM f WINDOW w AS (PARTITION BY watched_on ORDER BY logs DESC, title, film_slug)
    )
    SELECT d.watched_on::text AS date, d.members, d.logs, r.film_slug, r.title, r.poster, r.logs AS film_logs
    FROM d LEFT JOIN r ON r.watched_on = d.watched_on AND r.rn = 1
      AND r.logs >= ${rules.dayFilmMinLogs} AND (r.next_logs IS NULL OR r.logs > r.next_logs)
    ORDER BY d.members DESC, d.logs DESC, d.watched_on`,
  );
  return result.map(({ date, members, logs, film_slug, title, poster, film_logs }) => ({
    date,
    members,
    logs,
    film: film_slug && title ? { ...filmRef({ film_slug, title, poster }), logs: film_logs ?? 0 } : null,
  }));
}

/**
 * Logs from the day before a film's US opening through that weekend's Sunday. The opening is the
 * earlier of its limited and wide US release, else its US digital release (TMDB, on `ag_films`).
 */
export async function opening(tx: Tx, year: number): Promise<Wrapped["opening"]> {
  const result = await rows<FilmRow & { release_date: string; logs: number }>(
    tx,
    sql`${ctes(year)}
    SELECT l.film_slug, min(l.title) AS title, min(l.poster) AS poster,
           o.opened::text AS release_date, count(*)::int AS logs
    FROM logs l
    JOIN ag_films a ON a.tmdb_id = l.tmdb_id
    CROSS JOIN LATERAL (SELECT coalesce(least(a.us_limited_date, a.us_wide_date), a.us_digital_date) AS opened) o
    WHERE extract(year FROM o.opened) = ${year}
      AND l.watched_on BETWEEN o.opened - 1 AND o.opened + (7 - extract(isodow FROM o.opened)::int) % 7
    GROUP BY l.film_slug, o.opened
    ORDER BY logs DESC, min(l.title), l.film_slug LIMIT ${TOP}`,
  );
  return result.map((r) => ({ ...filmRef(r), releaseDate: r.release_date, logs: r.logs }));
}
