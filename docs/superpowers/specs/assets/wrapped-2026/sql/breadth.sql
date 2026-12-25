BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
WITH logs AS (
  SELECT de.lbusername, de.film_slug, coalesce(a.title, f.title, de.film_slug) AS title,
         coalesce(f.release_year, a.release_year) AS ry, a.original_language AS lang, a.countries, a.popularity, a.poster_path, a.tmdb_id
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
),
per AS (SELECT film_slug, count(*) AS logs, count(DISTINCT lbusername) AS members FROM logs GROUP BY film_slug)
SELECT 'FILMS', count(*) AS films, sum(logs) AS logs,
  count(*) FILTER (WHERE members = 1) AS solo_films, round(100.0 * count(*) FILTER (WHERE members = 1) / count(*), 1) AS solo_pct,
  round(100.0 * sum(logs) FILTER (WHERE members = 1) / sum(logs), 1) AS solo_log_pct,
  count(*) FILTER (WHERE members >= 10) AS films_10plus,
  round(100.0 * sum(logs) FILTER (WHERE members >= 10) / sum(logs), 1) AS logs_on_10plus,
  round(exp(-sum((logs::numeric / (SELECT sum(logs) FROM per)) * ln(logs::numeric / (SELECT sum(logs) FROM per))))) AS effective_films
FROM per;
WITH logs AS (
  SELECT de.lbusername, de.film_slug, coalesce(f.release_year, a.release_year) AS ry, a.original_language AS lang, a.countries
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT 'RANGE', count(DISTINCT lang) AS languages, (SELECT count(DISTINCT c) FROM logs, unnest(countries) c) AS countries,
  min(ry) AS oldest_year, count(DISTINCT ry) AS distinct_years, count(DISTINCT (ry / 10)) AS decades,
  round(100.0 * count(*) FILTER (WHERE countries = '{}' OR countries IS NULL) / count(*), 1) AS pct_no_country
FROM logs;
WITH logs AS (
  SELECT de.lbusername, de.film_slug, coalesce(a.title, f.title, de.film_slug) AS title, coalesce(f.release_year, a.release_year) AS ry, a.popularity
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT 'OLDEST', title, ry FROM (SELECT DISTINCT title, ry FROM logs WHERE ry IS NOT NULL ORDER BY ry LIMIT 3) x;
WITH m AS (
  SELECT de.lbusername, count(DISTINCT de.film_slug) AS films,
         count(DISTINCT de.film_slug) FILTER (WHERE NOT EXISTS (SELECT 1 FROM user_diary_entries o JOIN "Users" ou ON ou.lbusername = o.lbusername AND ou.is_discord
             WHERE o.film_slug = de.film_slug AND o.lbusername <> de.lbusername AND o.watched_on >= '2026-01-01' AND o.watched_on < '2027-01-01')) AS solo
  FROM user_diary_entries de JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
  GROUP BY de.lbusername
)
SELECT 'MEMBERS', count(*) AS members, count(*) FILTER (WHERE solo > 0) AS with_solo, max(solo) AS max_solo, percentile_cont(0.5) WITHIN GROUP (ORDER BY solo) AS median_solo FROM m;
ROLLBACK;
