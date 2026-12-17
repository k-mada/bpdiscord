-- One row per Letterboxd diary viewing, written by moviemaestro's local diary backfill.
-- Film facts (title, year, runtime) live in "Films" and ag_films; the like lives in "UserFilms".
CREATE TABLE public.user_diary_entries (
  viewing_id bigint PRIMARY KEY,
  lbusername varchar NOT NULL
    REFERENCES public."Users"(lbusername) ON DELETE CASCADE ON UPDATE CASCADE,
  film_slug varchar NOT NULL,
  watched_on date NOT NULL,
  -- Rating as logged, not the current one in "UserFilms"; NULL is unrated, never 0.
  rating real CHECK (rating IS NULL OR rating BETWEEN 0.5 AND 5),
  rewatch boolean NOT NULL DEFAULT false,
  has_review boolean,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_diary_entries_watched_on ON public.user_diary_entries (watched_on);
CREATE INDEX user_diary_entries_user_watched_on ON public.user_diary_entries (lbusername, watched_on);
CREATE INDEX user_diary_entries_film_slug ON public.user_diary_entries (film_slug);
ALTER TABLE public.user_diary_entries ENABLE ROW LEVEL SECURITY;

-- One row per member and year, written when a diary scrape of that year ends.
CREATE TABLE public.user_diary_syncs (
  lbusername varchar NOT NULL
    REFERENCES public."Users"(lbusername) ON DELETE CASCADE ON UPDATE CASCADE,
  year integer NOT NULL CHECK (year BETWEEN 1900 AND 2100),
  status text NOT NULL CHECK (status IN ('complete', 'failed', 'suspect_empty')),
  entry_count integer NOT NULL DEFAULT 0 CHECK (entry_count >= 0),
  pages integer NOT NULL DEFAULT 0 CHECK (pages >= 0),
  scraped_at timestamptz NOT NULL DEFAULT now(),
  error text,
  PRIMARY KEY (lbusername, year)
);
ALTER TABLE public.user_diary_syncs ENABLE ROW LEVEL SECURITY;

-- details_fetched is separate from cast_fully_fetched: rows fetched before this
-- migration have cast but not runtime, language or countries.
ALTER TABLE public.ag_films
  ADD COLUMN runtime_min integer CHECK (runtime_min IS NULL OR runtime_min > 0),
  ADD COLUMN original_language text,
  ADD COLUMN countries text[] NOT NULL DEFAULT '{}',
  ADD COLUMN details_fetched boolean NOT NULL DEFAULT false;

-- Not ag_actors: a director there would surface in actor-graph search and paths.
CREATE TABLE public.ag_film_directors (
  movie_tmdb_id integer NOT NULL REFERENCES public.ag_films(tmdb_id) ON DELETE CASCADE,
  person_tmdb_id integer NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (movie_tmdb_id, person_tmdb_id)
);
CREATE INDEX ag_film_directors_person ON public.ag_film_directors (person_tmdb_id);
ALTER TABLE public.ag_film_directors ENABLE ROW LEVEL SECURITY;

-- Parsed once and indexed so diary-to-ag_films joins skip the regex. Movie links
-- only: /tv/ ids and the shared /tv/0 placeholder are not film identities.
ALTER TABLE public."Films" ADD COLUMN tmdb_id integer
  GENERATED ALWAYS AS (substring(tmdb_link FROM '/movie/([1-9][0-9]*)/?$')::integer) STORED;
CREATE INDEX films_tmdb_id ON public."Films" (tmdb_id) WHERE tmdb_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_missing_films() RETURNS text[]
    LANGUAGE sql STABLE
    AS $$
    SELECT COALESCE(array_agg(s.film_slug), ARRAY[]::text[])
    FROM (
        SELECT film_slug FROM "UserFilms"
        UNION
        SELECT film_slug FROM user_diary_entries
    ) s
    WHERE NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = s.film_slug);
$$;

CREATE OR REPLACE FUNCTION public.get_missing_films_for_user(p_lbusername text) RETURNS text[]
    LANGUAGE sql STABLE
    AS $$
    SELECT COALESCE(array_agg(s.film_slug), ARRAY[]::text[])
    FROM (
        SELECT film_slug FROM "UserFilms" WHERE lbusername = p_lbusername
        UNION
        SELECT film_slug FROM user_diary_entries WHERE lbusername = p_lbusername
    ) s
    WHERE NOT EXISTS (SELECT 1 FROM "Films" f WHERE f.film_slug = s.film_slug);
$$;

-- Same as 20261018131836, plus diary rows follow their film to the canonical slug.
CREATE OR REPLACE FUNCTION public.upsert_film_and_merge_duplicates(
    p_film_slug    text,
    p_title        text,
    p_lb_rating    real,
    p_url          text,
    p_tmdb_link    text,
    p_poster       text,
    p_banner       text,
    p_release_year integer
)
RETURNS integer
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_tmdb   text;
    v_users  text[];
    v_merged integer;
BEGIN
    PERFORM upsert_film(
        p_film_slug, p_title, p_lb_rating, p_url, p_tmdb_link,
        p_poster, p_banner, p_release_year
    );

    SELECT tmdb_link INTO v_tmdb FROM "Films" WHERE film_slug = p_film_slug;

    IF v_tmdb IS NULL OR v_tmdb !~ '/(movie|tv)/[1-9][0-9]*/?$' THEN
        RETURN 0;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM "Films"
        WHERE tmdb_link = v_tmdb AND film_slug <> p_film_slug
    ) THEN
        RETURN 0;
    END IF;

    SELECT array_agg(DISTINCT uf.lbusername) INTO v_users
    FROM "UserFilms" uf
    JOIN "Films" lf ON lf.film_slug = uf.film_slug
    WHERE lf.tmdb_link = v_tmdb AND lf.film_slug <> p_film_slug;

    UPDATE "UserFilms" uf
    SET film_slug = p_film_slug
    FROM (
        SELECT DISTINCT ON (lu.lbusername) lu.lbusername, lu.film_slug AS loser_slug
        FROM "UserFilms" lu
        JOIN "Films" lf ON lf.film_slug = lu.film_slug
        WHERE lf.tmdb_link = v_tmdb
          AND lf.film_slug <> p_film_slug
          AND NOT EXISTS (
              SELECT 1 FROM "UserFilms" c
              WHERE c.lbusername = lu.lbusername AND c.film_slug = p_film_slug)
        ORDER BY lu.lbusername,
                 (lu.rating IS NOT NULL AND lu.rating > 0) DESC,
                 lu.rating DESC NULLS LAST,
                 lu.updated_at DESC NULLS LAST,
                 lu.film_slug ASC
    ) p
    WHERE uf.lbusername = p.lbusername AND uf.film_slug = p.loser_slug;

    DELETE FROM "UserFilms" uf USING "Films" lf
     WHERE uf.film_slug = lf.film_slug
       AND lf.tmdb_link = v_tmdb AND lf.film_slug <> p_film_slug;

    DELETE FROM "FilmRatings" fr USING "Films" lf
     WHERE fr.film_slug = lf.film_slug
       AND lf.tmdb_link = v_tmdb AND lf.film_slug <> p_film_slug;

    -- Every viewing is its own row, so a plain rewrite cannot collide.
    UPDATE user_diary_entries de
    SET film_slug = p_film_slug, updated_at = now()
    FROM "Films" lf
    WHERE de.film_slug = lf.film_slug
      AND lf.tmdb_link = v_tmdb AND lf.film_slug <> p_film_slug;

    -- Loser Films deleted LAST: the statements above join Films to find losers.
    DELETE FROM "Films"
     WHERE tmdb_link = v_tmdb AND film_slug <> p_film_slug;
    GET DIAGNOSTICS v_merged = ROW_COUNT;

    IF v_users IS NOT NULL THEN
        PERFORM refresh_user_ratings(u) FROM unnest(v_users) AS u;
    END IF;

    RETURN v_merged;
END;
$$;
