import { sql } from "drizzle-orm";

import { ODYSSEY_SLUG, WRAPPED_SIZES, type Wrapped } from "../../shared/wrapped";
import { ctes, filmRef, one, rows, type FilmRow, type Tx } from "./base";

const ACTOR_EXCLUDED_SLUGS = [ODYSSEY_SLUG];
const FIRST_DECADE = 1920;
const { genres: TOP_GENRES, languages: TOP_LANGUAGES, top: TOP_DIRECTORS, actors: ACTOR_MAX_RANK } = WRAPPED_SIZES;
// TMDB splits Chinese into zh (Mandarin) and cn (Cantonese); xx is "no language" (mostly silents).
const NO_LANGUAGE = "xx";
const ACTOR_BILLING_LIMIT = 15;

export async function decades(tx: Tx, year: number): Promise<Wrapped["decades"]> {
  const base = sql`${ctes(year)},
    film_avg AS (SELECT film_slug, avg(rating) AS avg FROM mr GROUP BY film_slug),
    dl AS (SELECT l.*, l.release_year / 10 * 10 AS decade FROM logs l WHERE l.release_year IS NOT NULL)`;
  const logs = await rows<{ decade: number; logs: number }>(
    tx,
    sql`${base} SELECT decade, count(*)::int AS logs FROM dl GROUP BY decade ORDER BY decade`,
  );
  const oldest = await one<{ y: number }>(tx, sql`${base} SELECT min(release_year)::int AS y FROM dl`);
  const top = await rows<FilmRow & { decade: number; logs: number }>(
    tx,
    sql`${base}
    SELECT DISTINCT ON (decade) decade, film_slug, title, poster, logs FROM (
      SELECT dl.decade, dl.film_slug, min(dl.title) AS title, min(dl.poster) AS poster,
             count(*)::int AS logs, min(fa.avg) AS avg
      FROM dl LEFT JOIN film_avg fa USING (film_slug)
      WHERE dl.decade >= ${FIRST_DECADE}
      GROUP BY dl.decade, dl.film_slug
    ) f
    ORDER BY decade, logs DESC, avg DESC NULLS LAST, title, film_slug`,
  );
  return {
    logs,
    oldestYear: oldest.y,
    top: top.map((r) => ({ ...filmRef(r), decade: r.decade, logs: r.logs })),
  };
}

export const GENRE_RULES = { minGenreLogs: 150, minFilmRatings: 8 };

export interface GenreRules {
  minGenreLogs: number;
  minFilmRatings: number;
}

export async function genres(
  tx: Tx,
  year: number,
  rules: GenreRules = GENRE_RULES,
): Promise<Wrapped["genres"]> {
  const base = sql`${ctes(year)},
    g AS (SELECT l.*, x.genre FROM logs l, unnest(l.genres) AS x(genre)),
    gr AS (SELECT m.*, x.genre FROM mr m, unnest(m.genres) AS x(genre))`;
  const { logs } = await one<{ logs: number }>(tx, sql`${ctes(year)} SELECT count(*)::int AS logs FROM logs`);
  const stats = await rows<{ genre: string; logs: number; avg: number | null }>(
    tx,
    sql`${base}
    SELECT g.genre, count(*)::int AS logs, min(ga.avg) AS avg
    FROM g LEFT JOIN (SELECT genre, round(avg(rating)::numeric, 2)::float8 AS avg FROM gr GROUP BY genre) ga USING (genre)
    GROUP BY g.genre ORDER BY logs DESC, g.genre`,
  );
  const top = stats.slice(0, TOP_GENRES);
  const films = await rows<FilmRow & { genre: string }>(
    tx,
    sql`${base}
    SELECT genre, film_slug, min(title) AS title, min(poster) AS poster
    FROM gr GROUP BY genre, film_slug HAVING count(*) >= ${rules.minFilmRatings}
    ORDER BY genre, avg(rating) DESC, count(*) DESC, min(title), film_slug`,
  );
  const used = new Set<string>();
  const byAvg = stats
    .flatMap((s) => (s.logs >= rules.minGenreLogs && s.avg !== null ? [{ genre: s.genre, avg: s.avg, logs: s.logs }] : []))
    .sort((a, b) => b.avg - a.avg || a.genre.localeCompare(b.genre));
  const highest = byAvg[0];
  const lowest = byAvg.at(-1);
  if (!highest || !lowest) throw new Error(`genres: no genre has ${rules.minGenreLogs}+ logs and a rating`);
  return {
    logs,
    top: top.map(({ genre, logs: n }) => {
      const pick = films.find((f) => f.genre === genre && !used.has(f.film_slug));
      if (pick) used.add(pick.film_slug);
      return { genre, logs: n, film: pick ? filmRef(pick) : null };
    }),
    highest,
    lowest,
  };
}

export async function lang(tx: Tx, year: number): Promise<Wrapped["lang"]> {
  const base = sql`${ctes(year)},
    ne AS (
      SELECT l.*, CASE WHEN l.lang = 'cn' THEN 'zh' ELSE l.lang END AS code
      FROM logs l WHERE l.lang IS NOT NULL AND l.lang NOT IN ('en', ${NO_LANGUAGE})
    )`;
  const totals = await one<{ logs: number; all_logs: number; films: number; languages: number }>(
    tx,
    sql`${base}
    SELECT count(*)::int AS logs, (SELECT count(*) FROM logs)::int AS all_logs,
           count(DISTINCT film_slug)::int AS films, count(DISTINCT code)::int AS languages
    FROM ne`,
  );
  const langs = await rows<{ code: string; logs: number }>(
    tx,
    sql`${base} SELECT code, count(*)::int AS logs FROM ne GROUP BY code ORDER BY logs DESC, code`,
  );
  const topFilms = await rows<FilmRow & { code: string; logs: number }>(
    tx,
    sql`${base}
    SELECT DISTINCT ON (code) code, film_slug, title, poster, logs FROM (
      SELECT code, film_slug, min(title) AS title, min(poster) AS poster, count(*)::int AS logs
      FROM ne GROUP BY code, film_slug
    ) f ORDER BY code, logs DESC, title, film_slug`,
  );
  const filmOf = (code: string) => {
    const f = topFilms.find((t) => t.code === code)!;
    return { ...filmRef(f), logs: f.logs };
  };
  const rest = langs.slice(TOP_LANGUAGES);
  const restFilm = topFilms
    .filter((t) => rest.some((r) => r.code === t.code))
    .sort((a, b) => b.logs - a.logs || a.title.localeCompare(b.title) || a.film_slug.localeCompare(b.film_slug))[0];
  return {
    logs: totals.logs,
    allLogs: totals.all_logs,
    films: totals.films,
    languages: totals.languages,
    top: langs.slice(0, TOP_LANGUAGES).map((l) => ({ code: l.code, logs: l.logs, film: filmOf(l.code) })),
    other: {
      languages: rest.length,
      logs: rest.reduce((n, r) => n + r.logs, 0),
      film: restFilm ? { ...filmRef(restFilm), logs: restFilm.logs, code: restFilm.code } : null,
    },
  };
}

export async function solo(tx: Tx, year: number): Promise<Wrapped["solo"]> {
  return one<Wrapped["solo"]>(
    tx,
    sql`${ctes(year)},
    per AS (SELECT film_slug, count(DISTINCT lbusername) AS members FROM logs GROUP BY film_slug),
    m AS (
      SELECT l.lbusername, count(DISTINCT l.film_slug) FILTER (WHERE p.members = 1) AS solo
      FROM logs l JOIN per p USING (film_slug) GROUP BY l.lbusername
    )
    SELECT (SELECT count(*) FROM per)::int AS films,
           (SELECT count(*) FROM per WHERE members = 1)::int AS solo,
           (SELECT count(*) FROM per WHERE members >= 10)::int AS "tenPlus",
           count(*)::int AS members,
           count(*) FILTER (WHERE solo > 0)::int AS "membersWithSolo",
           percentile_cont(0.5) WITHIN GROUP (ORDER BY solo)::float8 AS "medianSolo"
    FROM m`,
  );
}

export type DirectorRow = Omit<Wrapped["directors"][number], "face"> & { personIds: number[] };

export async function directors(tx: Tx, year: number): Promise<DirectorRow[]> {
  const result = await rows<{
    names: string[];
    person_ids: number[];
    logs: number;
    films: number;
    members: number;
    avg: number;
    film_slug: string;
    title: string;
    poster: string | null;
    film_logs: number;
  }>(
    tx,
    sql`${ctes(year)},
    df AS (
      SELECT d.person_tmdb_id, d.name, array_agg(DISTINCT l.tmdb_id ORDER BY l.tmdb_id) AS films
      FROM logs l JOIN ag_film_directors d ON d.movie_tmdb_id = l.tmdb_id
      GROUP BY d.person_tmdb_id, d.name
    ),
    teams AS (
      SELECT films, array_agg(name ORDER BY name) AS names, array_agg(person_tmdb_id ORDER BY name) AS person_ids
      FROM df GROUP BY films
    ),
    ranked AS (
      SELECT t.names, t.person_ids, t.films AS tmdb_ids, count(*)::int AS logs,
             count(DISTINCT l.film_slug)::int AS films, count(DISTINCT l.lbusername)::int AS members
      FROM teams t CROSS JOIN LATERAL unnest(t.films) AS tf(tmdb_id) JOIN logs l ON l.tmdb_id = tf.tmdb_id
      GROUP BY t.names, t.person_ids, t.films
      ORDER BY logs DESC, t.names LIMIT ${TOP_DIRECTORS}
    )
    SELECT r.names, r.person_ids, r.logs, r.films, r.members,
           (SELECT round(avg(rating)::numeric, 2)::float8 FROM mr WHERE tmdb_id = ANY (r.tmdb_ids)) AS avg,
           tf.film_slug, tf.title, tf.poster, tf.logs AS film_logs
    FROM ranked r
    CROSS JOIN LATERAL (
      SELECT film_slug, min(title) AS title, min(poster) AS poster, count(*)::int AS logs
      FROM logs WHERE tmdb_id = ANY (r.tmdb_ids)
      GROUP BY film_slug ORDER BY logs DESC, min(title), film_slug LIMIT 1
    ) tf
    ORDER BY r.logs DESC, r.names`,
  );
  return result.map((r) => ({
    names: r.names,
    personIds: r.person_ids,
    logs: r.logs,
    films: r.films,
    members: r.members,
    avg: r.avg ?? 0,
    topFilm: { ...filmRef(r), logs: r.film_logs },
  }));
}

export async function actors(tx: Tx, year: number): Promise<Wrapped["actors"]> {
  const result = await rows<
    Omit<Wrapped["actors"][number], "topFilm"> & FilmRow & { film_logs: number }
  >(
    tx,
    sql`${ctes(year)},
    al AS (
      SELECT e.actor_tmdb_id, l.*
      FROM logs l JOIN ag_acted_in e ON e.movie_tmdb_id = l.tmdb_id AND e.billing_order < ${ACTOR_BILLING_LIMIT}
      WHERE l.film_slug NOT IN ${ACTOR_EXCLUDED_SLUGS}
    ),
    a AS (
      SELECT ac.tmdb_id, ac.name, ac.profile_path AS face, count(*)::int AS logs,
             count(DISTINCT al.film_slug)::int AS films, count(DISTINCT al.lbusername)::int AS members
      FROM al JOIN ag_actors ac ON ac.tmdb_id = al.actor_tmdb_id
      GROUP BY ac.tmdb_id, ac.name, ac.profile_path
    ),
    r AS (SELECT *, rank() OVER (ORDER BY logs DESC)::int AS rank FROM a)
    SELECT r.rank, r.name, r.face, r.logs, r.films, r.members, tf.film_slug, tf.title, tf.poster, tf.logs AS film_logs
    FROM r CROSS JOIN LATERAL (
      SELECT film_slug, min(title) AS title, min(poster) AS poster, count(*)::int AS logs
      FROM al WHERE al.actor_tmdb_id = r.tmdb_id
      GROUP BY film_slug ORDER BY logs DESC, min(title), film_slug LIMIT 1
    ) tf
    WHERE r.rank <= ${ACTOR_MAX_RANK} ORDER BY r.rank, r.name, r.tmdb_id`,
  );
  return result.map(({ film_slug, title, poster, film_logs, ...actor }) => ({
    ...actor,
    topFilm: { ...filmRef({ film_slug, title, poster }), logs: film_logs },
  }));
}

export async function rate(tx: Tx, year: number): Promise<Wrapped["rate"]> {
  const row = await one<{
    stars: number;
    count: number;
    ratings: number;
    films: number;
    film_slug: string;
    title: string;
    poster: string | null;
    film_count: number;
    film_ratings: number;
  }>(
    tx,
    sql`${ctes(year)},
    s AS (SELECT rating::float8 AS stars, count(*)::int AS count FROM mr GROUP BY rating ORDER BY count DESC, rating DESC LIMIT 1),
    f AS (
      SELECT film_slug, min(title) AS title, min(poster) AS poster,
             count(*) FILTER (WHERE rating = (SELECT stars FROM s))::int AS film_count, count(*)::int AS film_ratings
      FROM mr GROUP BY film_slug HAVING count(*) FILTER (WHERE rating = (SELECT stars FROM s)) > 0
    )
    SELECT s.stars, s.count, (SELECT count(*) FROM mr)::int AS ratings, (SELECT count(*) FROM f)::int AS films,
           t.film_slug, t.title, t.poster, t.film_count, t.film_ratings
    FROM s CROSS JOIN LATERAL (
      SELECT * FROM f ORDER BY film_count DESC, film_ratings DESC, title, film_slug LIMIT 1
    ) t`,
  );
  return {
    stars: row.stars,
    count: row.count,
    ratings: row.ratings,
    films: row.films,
    topFilm: { ...filmRef(row), count: row.film_count, ratings: row.film_ratings },
  };
}
