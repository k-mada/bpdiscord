BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
WITH mr AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug) de.lbusername, de.film_slug, de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
)
SELECT 'DIST', rating, count(*), round(100.0 * count(*) / sum(count(*)) OVER (), 1) FROM mr GROUP BY rating ORDER BY rating DESC;
WITH mr AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug) de.lbusername, de.film_slug, de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
)
SELECT 'SUM', count(*) AS ratings, round(avg(rating)::numeric, 2) AS mean,
       count(*) FILTER (WHERE rating = 4) AS fours, count(DISTINCT film_slug) FILTER (WHERE rating = 4) AS films_with_a_four,
       count(DISTINCT lbusername) FILTER (WHERE rating = 4) AS members_gave_four, count(DISTINCT lbusername) AS raters
FROM mr;
WITH mr AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug) de.lbusername, de.film_slug, de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
)
SELECT 'TOP4', coalesce(a.title, f.title, mr.film_slug), count(*) FILTER (WHERE rating = 4) AS fours, count(*) AS raters,
       round(avg(rating)::numeric, 2), round(100.0 * count(*) FILTER (WHERE rating = 4) / count(*), 0), a.poster_path, coalesce(f.release_year, a.release_year)
FROM mr LEFT JOIN "Films" f ON f.film_slug = mr.film_slug LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
GROUP BY mr.film_slug, a.title, f.title, a.poster_path, f.release_year, a.release_year
ORDER BY fours DESC, avg(rating) DESC, 2 LIMIT 8;
ROLLBACK;
