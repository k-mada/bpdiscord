-- Anti-join each source before deduplicating, so the DISTINCT covers only the
-- missing slugs and not every UserFilms row.
CREATE OR REPLACE FUNCTION public.get_missing_films() RETURNS text[]
    LANGUAGE sql STABLE
    AS $$
    SELECT COALESCE(array_agg(DISTINCT s.film_slug), ARRAY[]::text[])
    FROM (
        SELECT uf.film_slug FROM "UserFilms" uf
        WHERE NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = uf.film_slug)
        UNION ALL
        SELECT de.film_slug FROM user_diary_entries de
        WHERE NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = de.film_slug)
    ) s;
$$;

CREATE OR REPLACE FUNCTION public.get_missing_films_for_user(p_lbusername text) RETURNS text[]
    LANGUAGE sql STABLE
    AS $$
    SELECT COALESCE(array_agg(DISTINCT s.film_slug), ARRAY[]::text[])
    FROM (
        SELECT uf.film_slug FROM "UserFilms" uf
        WHERE uf.lbusername = p_lbusername
          AND NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = uf.film_slug)
        UNION ALL
        SELECT de.film_slug FROM user_diary_entries de
        WHERE de.lbusername = p_lbusername
          AND NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = de.film_slug)
    ) s;
$$;
