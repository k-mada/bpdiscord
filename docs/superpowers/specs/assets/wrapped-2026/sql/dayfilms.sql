BEGIN READ ONLY;
\pset format unaligned
\pset fieldsep '|'
SELECT de.watched_on, coalesce(a.title, f.title, de.film_slug) AS title, count(*) AS logs, min(a.poster_path) AS poster
FROM user_diary_entries de
JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
LEFT JOIN "Films" f ON f.film_slug = de.film_slug
LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
WHERE de.watched_on IN ('2026-01-01', '2026-01-03', '2026-01-24', '2026-02-14', '2026-07-18')
  AND NOT EXISTS (SELECT 1 FROM "Films" tv WHERE tv.film_slug = de.film_slug AND (tv.tmdb_link LIKE '%/tv/%' OR tv.film_slug IN ('stranger-things-5-the-finale', 'twin-peaks')))
GROUP BY 1, 2 ORDER BY 1, 3 DESC, 2;
ROLLBACK;
