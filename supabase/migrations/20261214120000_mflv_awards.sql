-- Parsed from Vulture's hub calendar once per season; the worker inserts, Studio edits.
CREATE TABLE public.mflv_award_events (
  id serial PRIMARY KEY,
  season text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('nominations','winners')),
  announced_on date NOT NULL,
  wiki_page text,
  wiki_revid bigint,
  results_fetched_at timestamptz,
  UNIQUE (season, name, kind)
);
ALTER TABLE public.mflv_award_events ENABLE ROW LEVEL SECURITY;

-- label '*' is the event's catch-all ("any other category").
CREATE TABLE public.mflv_award_categories (
  id serial PRIMARY KEY,
  event_id integer NOT NULL REFERENCES public.mflv_award_events(id) ON DELETE CASCADE,
  label text NOT NULL,
  points integer NOT NULL CHECK (points > 0),
  wiki_categories text[] NOT NULL DEFAULT '{}',
  UNIQUE (event_id, label)
);
ALTER TABLE public.mflv_award_categories ENABLE ROW LEVEL SECURITY;

-- The worker replaces only its own 'wikipedia' rows; 'manual' rows are added in Studio.
CREATE TABLE public.mflv_award_results (
  id bigserial PRIMARY KEY,
  event_id integer NOT NULL REFERENCES public.mflv_award_events(id) ON DELETE CASCADE,
  category text NOT NULL,
  nominee_text text NOT NULL,
  film_title text,
  film_link text,
  is_win boolean NOT NULL,
  source text NOT NULL CHECK (source IN ('wikipedia','manual')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mflv_award_results_event ON public.mflv_award_results (event_id);
CREATE INDEX mflv_award_results_film_title ON public.mflv_award_results (lower(film_title));
CREATE INDEX mflv_award_results_film_link ON public.mflv_award_results (lower(film_link));
ALTER TABLE public.mflv_award_results ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mflv_award_suppressions (
  event_id integer NOT NULL REFERENCES public.mflv_award_events(id) ON DELETE CASCADE,
  category text NOT NULL,
  nominee_text text NOT NULL,
  reason text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, category, nominee_text)
);
ALTER TABLE public.mflv_award_suppressions ENABLE ROW LEVEL SECURITY;

-- award_title overrides title only where Wikipedia spells the film differently.
ALTER TABLE public."MFLFilms" ADD COLUMN award_title text;
CREATE UNIQUE INDEX mfl_films_award_key ON public."MFLFilms" (lower(coalesce(award_title, title)));

ALTER TABLE public.mflv_jobs DROP CONSTRAINT mflv_jobs_kind_check;
ALTER TABLE public.mflv_jobs ADD CONSTRAINT mflv_jobs_kind_check CHECK (kind IN ('vulture_snapshot','vulture_wayback','box_office','awards'));
CREATE UNIQUE INDEX mflv_jobs_one_running_awards ON public.mflv_jobs ((true)) WHERE status = 'running' AND kind = 'awards';
