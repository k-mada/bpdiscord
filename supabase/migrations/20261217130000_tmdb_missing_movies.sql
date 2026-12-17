-- TMDB movie ids that Films.tmdb_link points at but TMDB answers 404 for
-- (merged or deleted). yarn enrich:films skips them unless --retry-missing.
CREATE TABLE public.tmdb_missing_movies (
  tmdb_id integer PRIMARY KEY CHECK (tmdb_id > 0),
  checked_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tmdb_missing_movies ENABLE ROW LEVEL SECURITY;
