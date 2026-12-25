BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
-- 10a. Group vs Letterboxd, 2026 releases: films the group rated far above
--      or below the Letterboxd average (rated by 15+ members). Positive gap =
--      group liked it more; each side shows only gaps in its own direction.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title, f.lb_rating, a.poster_path, coalesce(a.title, f.title) AS ttl,
         coalesce(f.release_year, a.release_year) AS release_year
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
films AS (
  SELECT min(ttl) AS title, min(poster_path) AS poster, count(*) AS raters, avg(rating) AS group_avg, min(lb_rating) AS lb_avg
  FROM member_ratings
  WHERE release_year = 2026
  GROUP BY film_slug
  HAVING count(*) >= 15 AND min(lb_rating) > 0
),
ranked AS (
  SELECT *, group_avg - lb_avg AS gap,
         rank() OVER (ORDER BY group_avg - lb_avg DESC) AS high_rank,
         rank() OVER (ORDER BY group_avg - lb_avg ASC) AS low_rank
  FROM films
)
SELECT CASE WHEN high_rank <= 6 THEN 'group liked more' ELSE 'group liked less' END AS side,
       title, raters, round(group_avg::numeric, 2) AS group_avg,
       round(lb_avg::numeric, 2) AS letterboxd_avg, round(gap::numeric, 2) AS gap, poster
FROM ranked
WHERE (high_rank <= 6 AND gap > 0) OR (low_rank <= 6 AND gap < 0)
ORDER BY gap DESC;


-- 10b. Group vs Letterboxd, older films: films released before 2026 that the
--      group rated far above or below the Letterboxd average (rated by 8+
--      members, fewer than 10a because older films draw fewer viewers).
--      Positive gap = group liked it more; each side shows only gaps in its
--      own direction.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title, f.lb_rating, a.poster_path, coalesce(a.title, f.title) AS ttl,
         coalesce(f.release_year, a.release_year) AS release_year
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
films AS (
  SELECT min(ttl) AS title, min(poster_path) AS poster, count(*) AS raters, avg(rating) AS group_avg, min(lb_rating) AS lb_avg
  FROM member_ratings
  WHERE release_year < 2026
  GROUP BY film_slug
  HAVING count(*) >= 8 AND min(lb_rating) > 0
),
ranked AS (
  SELECT *, group_avg - lb_avg AS gap,
         rank() OVER (ORDER BY group_avg - lb_avg DESC) AS high_rank,
         rank() OVER (ORDER BY group_avg - lb_avg ASC) AS low_rank
  FROM films
)
SELECT CASE WHEN high_rank <= 6 THEN 'group liked more' ELSE 'group liked less' END AS side,
       title, raters, round(group_avg::numeric, 2) AS group_avg,
       round(lb_avg::numeric, 2) AS letterboxd_avg, round(gap::numeric, 2) AS gap, poster
FROM ranked
WHERE (high_rank <= 6 AND gap > 0) OR (low_rank <= 6 AND gap < 0)
ORDER BY gap DESC;


ROLLBACK;
