BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
WITH mr AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(a.title, f.title, de.film_slug) AS title, a.poster_path
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
    AND coalesce(f.release_year, a.release_year) = 2026
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
),
agg AS (
  SELECT film_slug, min(title) AS title, min(poster_path) AS poster, count(*) AS raters,
         round(avg(rating)::numeric, 2) AS avg, round(stddev_samp(rating)::numeric, 2) AS sd,
         min(rating) AS lo, max(rating) AS hi,
         string_agg(rating::text, ',' ORDER BY rating) AS ratings
  FROM mr GROUP BY film_slug HAVING count(*) >= 10
)
SELECT 'D', title, raters, avg, lo_n, hi_n, ratings, poster FROM (
  SELECT agg.*, (SELECT count(*) FROM unnest(string_to_array(ratings, ',')::numeric[]) x WHERE x <= 2) AS lo_n,
                (SELECT count(*) FROM unnest(string_to_array(ratings, ',')::numeric[]) x WHERE x >= 4) AS hi_n FROM agg) z
ORDER BY least(lo_n, hi_n)::numeric / raters DESC, (lo_n + hi_n)::numeric / raters DESC, sd DESC LIMIT 6;
ROLLBACK;
