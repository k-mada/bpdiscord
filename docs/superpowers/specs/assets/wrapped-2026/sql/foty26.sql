BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
-- 6. Film of the Year: well liked AND widely watched.
--    score = (Bayesian avg - group mean) x ln(1 + members who logged it).
--    The log term rewards reach, with less for each extra member.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(a.title, f.title, de.film_slug) AS title, a.poster_path, coalesce(f.release_year, a.release_year) AS ry, f.lb_rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
),
logged AS (
  SELECT de.film_slug, count(DISTINCT de.lbusername) AS members
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
  GROUP BY de.film_slug
),
prior AS (SELECT avg(rating) AS c, 5.0 AS m FROM member_ratings),
films AS (
  SELECT r.film_slug, min(r.title) AS title, min(r.poster_path) AS poster, min(r.ry) AS ry, min(r.lb_rating) AS lb, string_agg(r.rating::text, ',' ORDER BY r.rating) AS ratings, count(*) AS raters, avg(r.rating) AS avg_rating
  FROM member_ratings r GROUP BY r.film_slug
),
scored AS (
  SELECT f.*, l.members, (f.raters * f.avg_rating + p.m * p.c) / (f.raters + p.m) AS bayes, p.c
  FROM films f JOIN logged l USING (film_slug), prior p
)
SELECT title, members, raters, round(avg_rating::numeric, 2) AS avg,
       round(((bayes - c) * ln(1 + members))::numeric, 3) AS score, ry, round(lb::numeric,2) AS lb, ratings, poster
FROM scored WHERE members >= 10 AND ry = 2026
ORDER BY score DESC
LIMIT 12;


ROLLBACK;
