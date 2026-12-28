import { sql, type SQL } from "drizzle-orm";

import { WRAPPED_SIZES, type Wrapped, type WrappedRules } from "../../shared/wrapped";
import { byText, ctes, filmRef, rows, type FilmRow, type Tx } from "./base";

const { top: TOP, lbEachWay: LB_EACH_WAY } = WRAPPED_SIZES;
const PRIOR_WEIGHT = 5;

type RatingsRow = FilmRow & { ratings: number[] };

/** Per-film rating stats for films released in `year`: ratings ascending, raters, average. */
const filmStats = (year: number): SQL => sql`${ctes(year)},
  fs AS (
    SELECT film_slug, min(title) AS title, min(poster) AS poster, min(lb_rating) AS lb_rating,
           array_agg(rating::float8 ORDER BY rating) AS ratings, count(*)::int AS raters, avg(rating) AS avg
    FROM mr WHERE release_year = ${year} GROUP BY film_slug
  )`;

export async function divisive(tx: Tx, year: number, rules: WrappedRules): Promise<Wrapped["divisive"]> {
  const { minRaters, low, high } = rules.divisive;
  const result = await rows<RatingsRow>(
    tx,
    sql`${filmStats(year)},
    c AS (
      SELECT fs.*,
             (SELECT count(*) FROM unnest(ratings) r WHERE r <= ${low}) AS lo,
             (SELECT count(*) FROM unnest(ratings) r WHERE r >= ${high}) AS hi,
             (SELECT stddev_samp(r) FROM unnest(ratings) r) AS sd
      FROM fs WHERE raters >= ${minRaters}
    )
    SELECT film_slug, title, poster, ratings FROM c
    ORDER BY least(lo, hi)::numeric / raters DESC, (lo + hi)::numeric / raters DESC, sd DESC, title, film_slug
    LIMIT ${TOP}`,
  );
  return result.map((r) => ({ ...filmRef(r), ratings: r.ratings }));
}

export async function lb(tx: Tx, year: number, rules: WrappedRules): Promise<Wrapped["lb"]> {
  const result = await rows<FilmRow & { members: number; ours: number; letterboxd: number }>(
    tx,
    sql`${filmStats(year)}
    SELECT film_slug, title, poster, raters AS members, round(avg::numeric, 2)::float8 AS ours, round(lb_rating::numeric, 2)::float8 AS letterboxd
    FROM fs WHERE raters >= ${rules.lbMinRaters} AND lb_rating > 0
    ORDER BY avg - lb_rating DESC, title, film_slug`,
  );
  const gap = (r: (typeof result)[number]) => ({ ...filmRef(r), members: r.members, ours: r.ours, letterboxd: r.letterboxd });
  const below = result.filter((r) => r.ours < r.letterboxd);
  return {
    films: result.length,
    below: below.length,
    more: result.filter((r) => r.ours > r.letterboxd).slice(0, LB_EACH_WAY).map(gap),
    less: below.reverse().slice(0, LB_EACH_WAY).map(gap),
  };
}

/** `direction` 1 ranks well-liked films, -1 disliked ones. Score = ±(Bayesian avg − group mean) × ln(1 + members). */
async function scored(tx: Tx, year: number, direction: 1 | -1, minMembers: number): Promise<Wrapped["foty"]> {
  const result = await rows<RatingsRow & { members: number; avg: number }>(
    tx,
    sql`${filmStats(year)},
    members AS (SELECT film_slug, count(DISTINCT lbusername)::int AS members FROM logs GROUP BY film_slug),
    prior AS (SELECT avg(rating) AS c FROM mr)
    SELECT fs.film_slug, fs.title, fs.poster, fs.ratings, m.members, round(fs.avg::numeric, 2)::float8 AS avg
    FROM fs JOIN members m USING (film_slug), prior p
    WHERE m.members >= ${minMembers}
    ORDER BY ${direction} * ((fs.raters * fs.avg + ${PRIOR_WEIGHT} * p.c) / (fs.raters + ${PRIOR_WEIGHT}) - p.c)
             * ln(1 + m.members) DESC, fs.title, fs.film_slug
    LIMIT ${TOP}`,
  );
  return result.map((r) => ({ ...filmRef(r), members: r.members, ratings: r.ratings, avg: r.avg }));
}

export const foty = (tx: Tx, year: number, rules: WrappedRules): Promise<Wrapped["foty"]> =>
  scored(tx, year, 1, rules.rankedMinMembers);

export async function hater(tx: Tx, year: number, rules: WrappedRules): Promise<Wrapped["hater"]> {
  const [winner, ...rest] = await scored(tx, year, -1, rules.rankedMinMembers);
  if (!winner) return [];
  return [winner, ...rest.sort((a, b) => a.avg - b.avg || byText(a.title, b.title) || byText(a.slug, b.slug))];
}
