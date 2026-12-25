-- Wrapped 2026: metrics
--
-- Every query stands alone: copy one block (from its comment to its semicolon)
-- and run it. All of them read only.
--
-- Shared rules, in the CTEs at the top of each query:
--   * Discord profiles only (Users.is_discord)
--   * a "log" is one diary entry with watched_on in 2026
--   * TV is left out: a log whose film Letterboxd links to a TMDB /tv/ entry,
--     plus two TV titles linked to TMDB movie entries (Stranger Things 5:
--     The Finale, Twin Peaks), excluded by slug
--   * rating is NULL when a log is unrated (never 0)
--   * counts of logs (1, 3, 5, 11-16) include every log, rewatches included
--   * every rating figure (2, 4-12) uses one rating per member per film: their
--     latest rated log of the year (`member_ratings`, or `member_rating` in
--     queries that also count logs), so a member who rated a film twice
--     counts once
--
-- Bayesian average (queries 6, 7): each film's ratings are pulled toward the
-- group mean as if it also had 5 ratings at that mean, so a film with one
-- 5-star rating cannot win. Change 5.0 in `prior` to tune it.


-- 1. Total hours watched in 2026.
--    hours_watched: sum of known runtimes.
--    hours_extrapolated: the same, scaled up for logs with no runtime.
WITH logs AS (
  SELECT de.film_slug, a.runtime_min
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT
  count(*) AS logs,
  round(sum(runtime_min) / 60.0) AS hours_watched,
  round(100.0 * count(runtime_min) / count(*), 1) AS pct_logs_with_runtime,
  round(sum(runtime_min)::numeric / nullif(count(runtime_min), 0) * count(*) / 60) AS hours_extrapolated
FROM logs;


-- 2. Number of films rated in 2026: each member's rated films, each counted
--    once (a rewatch does not count again), added up across members.
WITH logs AS (
  SELECT de.lbusername, de.film_slug, de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT count(DISTINCT (lbusername, film_slug)) FILTER (WHERE rating IS NOT NULL) AS films_rated
FROM logs;


-- 3. Reviews written: logs with a review, and how many members wrote one.
WITH logs AS (
  SELECT de.lbusername, de.has_review
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT count(*) FILTER (WHERE has_review) AS reviews,
       round(100.0 * count(*) FILTER (WHERE has_review) / count(*), 1) AS pct_of_logs,
       count(DISTINCT lbusername) FILTER (WHERE has_review) AS members_who_reviewed
FROM logs;


-- 4. Average rating: one rating per member per film (their latest).
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug) de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
)
SELECT round(avg(rating)::numeric, 2) AS avg_rating, count(*) AS ratings
FROM member_ratings;


-- 5. Films logged by release decade (1920s, 1930s, ...): logs, films, share,
--    average rating, and the decade's most logged film (a tie goes to the
--    higher group average, then title). Logs with no release year are left out.
--    member_rating: the member's latest rating of the film, on one log only.
WITH logs AS (
  SELECT de.film_slug, coalesce(f.title, a.title, de.film_slug) AS title,
         coalesce(f.release_year, a.release_year) / 10 * 10 AS decade,
         CASE WHEN de.rating IS NOT NULL AND row_number() OVER (
                PARTITION BY de.lbusername, de.film_slug
                ORDER BY de.rating IS NULL, de.watched_on DESC, de.viewing_id DESC) = 1
              THEN de.rating END AS member_rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
),
decades AS (
  SELECT decade, count(*) AS logs, count(DISTINCT film_slug) AS films, avg(member_rating) AS avg_rating
  FROM logs
  WHERE decade IS NOT NULL
  GROUP BY decade
),
top_film AS (
  SELECT DISTINCT ON (decade) decade, title, logs, avg_rating
  FROM (
    SELECT decade, film_slug, min(title) AS title, count(*) AS logs, avg(member_rating) AS avg_rating
    FROM logs
    WHERE decade IS NOT NULL
    GROUP BY decade, film_slug
  ) films
  ORDER BY decade, logs DESC, avg_rating DESC NULLS LAST, title
)
SELECT d.decade || 's' AS decade, d.logs, d.films,
       round(100.0 * d.logs / sum(d.logs) OVER (), 1) AS pct_of_logs,
       round(d.avg_rating::numeric, 2) AS avg_rating,
       t.title AS top_film, t.logs AS top_film_logs, round(t.avg_rating::numeric, 2) AS top_film_avg
FROM decades d
JOIN top_film t USING (decade)
ORDER BY d.decade;


-- 6. Film of the Year: well liked AND widely watched.
--    score = (Bayesian avg - group mean) x ln(1 + members who logged it).
--    The log term rewards reach, with less for each extra member.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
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
  SELECT r.film_slug, min(r.title) AS title, count(*) AS raters, avg(r.rating) AS avg_rating
  FROM member_ratings r GROUP BY r.film_slug
),
scored AS (
  SELECT f.*, l.members, (f.raters * f.avg_rating + p.m * p.c) / (f.raters + p.m) AS bayes, p.c
  FROM films f JOIN logged l USING (film_slug), prior p
)
SELECT title, members, raters, round(avg_rating::numeric, 2) AS avg,
       round(((bayes - c) * ln(1 + members))::numeric, 3) AS score
FROM scored
ORDER BY score DESC
LIMIT 10;


-- 7. Film of the Year (Hater Division): disliked AND widely watched.
--    score = (group mean - Bayesian avg) x ln(1 + members who logged it).
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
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
  SELECT r.film_slug, min(r.title) AS title, count(*) AS raters, avg(r.rating) AS avg_rating
  FROM member_ratings r GROUP BY r.film_slug
),
scored AS (
  SELECT f.*, l.members, (f.raters * f.avg_rating + p.m * p.c) / (f.raters + p.m) AS bayes, p.c
  FROM films f JOIN logged l USING (film_slug), prior p
)
SELECT title, members, raters, round(avg_rating::numeric, 2) AS avg,
       round(((c - bayes) * ln(1 + members))::numeric, 3) AS score
FROM scored
ORDER BY score DESC
LIMIT 10;


-- 8. Most-used rating: how often each star rating was given, one rating per
--    member per film (their latest).
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug) de.rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rating IS NOT NULL
  ORDER BY de.lbusername, de.film_slug, de.watched_on DESC, de.viewing_id DESC
)
SELECT rating, count(*) AS uses, round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct
FROM member_ratings
GROUP BY rating
ORDER BY uses DESC;


-- 9. Most divisive 2026 film: widest spread of ratings (standard
--    deviation) among films released in 2026, rated by 10+ members.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title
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
)
SELECT min(title) AS title, count(*) AS raters,
       round(avg(rating)::numeric, 2) AS avg,
       round(stddev_samp(rating)::numeric, 2) AS stddev,
       min(rating) AS lowest, max(rating) AS highest
FROM member_ratings
GROUP BY film_slug
HAVING count(*) >= 10
ORDER BY stddev DESC
LIMIT 10;


-- 10a. Group vs Letterboxd, 2026 releases: films the group rated far above
--      or below the Letterboxd average (rated by 15+ members). Positive gap =
--      group liked it more; each side shows only gaps in its own direction.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title, f.lb_rating,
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
  SELECT min(title) AS title, count(*) AS raters, avg(rating) AS group_avg, min(lb_rating) AS lb_avg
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
SELECT CASE WHEN high_rank <= 5 THEN 'group liked more' ELSE 'group liked less' END AS side,
       title, raters, round(group_avg::numeric, 2) AS group_avg,
       round(lb_avg::numeric, 2) AS letterboxd_avg, round(gap::numeric, 2) AS gap
FROM ranked
WHERE (high_rank <= 5 AND gap > 0) OR (low_rank <= 5 AND gap < 0)
ORDER BY gap DESC;


-- 10b. Group vs Letterboxd, older films: films released before 2026 that the
--      group rated far above or below the Letterboxd average (rated by 8+
--      members, fewer than 10a because older films draw fewer viewers).
--      Positive gap = group liked it more; each side shows only gaps in its
--      own direction.
WITH member_ratings AS (
  SELECT DISTINCT ON (de.lbusername, de.film_slug)
         de.lbusername, de.film_slug, de.rating, coalesce(f.title, de.film_slug) AS title, f.lb_rating,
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
  SELECT min(title) AS title, count(*) AS raters, avg(rating) AS group_avg, min(lb_rating) AS lb_avg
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
SELECT CASE WHEN high_rank <= 5 THEN 'group liked more' ELSE 'group liked less' END AS side,
       title, raters, round(group_avg::numeric, 2) AS group_avg,
       round(lb_avg::numeric, 2) AS letterboxd_avg, round(gap::numeric, 2) AS gap
FROM ranked
WHERE (high_rank <= 5 AND gap > 0) OR (low_rank <= 5 AND gap < 0)
ORDER BY gap DESC;


-- 11. Top genres: logs per genre and each genre's average rating.
--     A film with several genres counts once in each. The average uses one
--     rating per member per film (member_rating, as in 5).
WITH logs AS (
  SELECT a.genres,
         CASE WHEN de.rating IS NOT NULL AND row_number() OVER (
                PARTITION BY de.lbusername, de.film_slug
                ORDER BY de.rating IS NULL, de.watched_on DESC, de.viewing_id DESC) = 1
              THEN de.rating END AS member_rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT g.genre, count(*) AS logs, round(avg(member_rating)::numeric, 2) AS avg_rating
FROM logs, unnest(genres) AS g(genre)
GROUP BY g.genre
ORDER BY logs DESC;


-- 12. Most-watched directors: logs of their films, distinct films and
--     members, and the average rating. Directors who share every logged film
--     (a directing team) are one row; a team member's solo films keep theirs.
--     The average uses one rating per member per film (member_rating, as in 5).
WITH logs AS (
  SELECT de.lbusername, de.film_slug, f.tmdb_id,
         CASE WHEN de.rating IS NOT NULL AND row_number() OVER (
                PARTITION BY de.lbusername, de.film_slug
                ORDER BY de.rating IS NULL, de.watched_on DESC, de.viewing_id DESC) = 1
              THEN de.rating END AS member_rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  JOIN "Films" f ON f.film_slug = de.film_slug
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
),
director_films AS (
  SELECT d.person_tmdb_id, d.name, array_agg(DISTINCT l.tmdb_id ORDER BY l.tmdb_id) AS films
  FROM logs l
  JOIN ag_film_directors d ON d.movie_tmdb_id = l.tmdb_id
  GROUP BY d.person_tmdb_id, d.name
),
teams AS (
  SELECT films, string_agg(name, ' & ' ORDER BY name) AS director
  FROM director_films
  GROUP BY films
)
SELECT t.director, count(*) AS logs, count(DISTINCT l.film_slug) AS films,
       count(DISTINCT l.lbusername) AS members, round(avg(l.member_rating)::numeric, 2) AS avg_rating
FROM teams t
JOIN logs l ON l.tmdb_id = ANY (t.films)
GROUP BY t.director
ORDER BY logs DESC, t.director
LIMIT 15;


-- 13. Most-watched actors: logs of films they appear in (top-15 billing,
--     as stored), distinct films and members.
WITH logs AS (
  SELECT de.lbusername, de.film_slug, f.tmdb_id
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  JOIN "Films" f ON f.film_slug = de.film_slug
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT ac.name AS actor, count(*) AS logs, count(DISTINCT l.film_slug) AS films,
       count(DISTINCT l.lbusername) AS members
FROM logs l
JOIN ag_acted_in e ON e.movie_tmdb_id = l.tmdb_id
JOIN ag_actors ac ON ac.tmdb_id = e.actor_tmdb_id
GROUP BY ac.tmdb_id, ac.name
ORDER BY logs DESC
LIMIT 15;


-- 14. Non-English films: share of logs whose original language is not
--     English, then the top 8 of those languages and the rest as "other".
--     pct_of_non_english sums to 100. ISO 639-1 codes; ties go by code.
WITH logs AS (
  SELECT a.original_language AS lang
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND a.original_language IS NOT NULL
),
langs AS (
  SELECT lang, count(*) AS logs, row_number() OVER (ORDER BY count(*) DESC, lang) AS rn
  FROM logs
  WHERE lang <> 'en'
  GROUP BY lang
)
SELECT 'all non-English' AS language, sum(logs) AS logs, 100.0 AS pct_of_non_english,
       round(100.0 * sum(logs) / (SELECT count(*) FROM logs), 1) AS pct_of_all_logs,
       count(*) AS languages
FROM langs
UNION ALL
SELECT * FROM (
  SELECT CASE WHEN rn <= 8 THEN lang ELSE 'other' END, sum(logs),
         round(100.0 * sum(logs) / (SELECT sum(logs) FROM langs), 1),
         round(100.0 * sum(logs) / (SELECT count(*) FROM logs), 1),
         count(*)
  FROM langs
  GROUP BY 1
  ORDER BY min(rn)
) ranked;


-- 15a. Logs per month.
WITH logs AS (
  SELECT de.watched_on
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT to_char(watched_on, 'MM Month') AS month, count(*) AS logs
FROM logs
GROUP BY 1
ORDER BY 1;


-- 15b. Logs per weekday.
WITH logs AS (
  SELECT de.watched_on
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT to_char(watched_on, 'ID Day') AS weekday, count(*) AS logs
FROM logs
GROUP BY 1
ORDER BY 1;


-- 15c. Busiest single days: most members who logged a film that day, then
--      most logs, so one member's catch-up day cannot top a group card. Each
--      day's most logged film: a tie goes to the higher group average for the
--      year (one rating per member), then title.
WITH logs AS (
  SELECT de.lbusername, de.watched_on, de.film_slug, coalesce(f.title, de.film_slug) AS title,
         CASE WHEN de.rating IS NOT NULL AND row_number() OVER (
                PARTITION BY de.lbusername, de.film_slug
                ORDER BY de.rating IS NULL, de.watched_on DESC, de.viewing_id DESC) = 1
              THEN de.rating END AS member_rating
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
),
film_avg AS (
  SELECT film_slug, avg(member_rating) AS avg_rating FROM logs GROUP BY film_slug
),
days AS (
  SELECT watched_on, count(DISTINCT lbusername) AS members, count(*) AS logs
  FROM logs
  GROUP BY watched_on
  ORDER BY members DESC, logs DESC, watched_on
  LIMIT 10
),
top_film AS (
  SELECT DISTINCT ON (l.watched_on) l.watched_on, l.title, count(*) AS film_logs
  FROM logs l
  JOIN days USING (watched_on)
  JOIN film_avg fa USING (film_slug)
  GROUP BY l.watched_on, l.film_slug, l.title, fa.avg_rating
  ORDER BY l.watched_on, count(*) DESC, fa.avg_rating DESC NULLS LAST, l.title
)
SELECT d.watched_on, to_char(d.watched_on, 'Day') AS weekday, d.members, d.logs,
       t.title AS top_film, t.film_logs AS top_film_logs
FROM days d
JOIN top_film t USING (watched_on)
ORDER BY d.members DESC, d.logs DESC, d.watched_on;


-- 16a. Rewatch share: % of logs that are rewatches.
WITH logs AS (
  SELECT de.rewatch
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
)
SELECT count(*) FILTER (WHERE rewatch) AS rewatches,
       round(100.0 * count(*) FILTER (WHERE rewatch) / count(*), 1) AS pct_rewatches
FROM logs;


-- 16b. Most rewatched films: rewatch logs per film, and how many members
--      rewatched it.
WITH logs AS (
  SELECT de.lbusername, de.film_slug, coalesce(f.title, de.film_slug) AS title
  FROM user_diary_entries de
  JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
  LEFT JOIN "Films" f ON f.film_slug = de.film_slug
  WHERE de.watched_on >= '2026-01-01' AND de.watched_on < '2027-01-01'
    AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug
                    AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
    AND de.rewatch
)
SELECT min(title) AS title, count(*) AS rewatches, count(DISTINCT lbusername) AS members
FROM logs
GROUP BY film_slug
ORDER BY rewatches DESC, members DESC
LIMIT 10;
