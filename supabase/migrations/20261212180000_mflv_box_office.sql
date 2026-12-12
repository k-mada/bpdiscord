-- page_key is the chart date (2026-11-29) or BOM's weekend id (2026W48: the week of its Friday in that year, Jan 1-7 = W01).
CREATE TABLE public.mflv_bom_pages (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('daily','weekend')),
  page_key text NOT NULL,
  url text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL,
  raw_path text NOT NULL,
  UNIQUE (kind, page_key, content_hash)
);
ALTER TABLE public.mflv_bom_pages ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mflv_bom_releases (
  release_id text PRIMARY KEY,
  title text NOT NULL,
  release_start date NOT NULL
);
CREATE INDEX mflv_bom_releases_title ON public.mflv_bom_releases (title);
ALTER TABLE public.mflv_bom_releases ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mflv_box_office (
  release_id text NOT NULL REFERENCES public.mflv_bom_releases(release_id) ON DELETE CASCADE,
  date date NOT NULL,
  gross_to_date bigint NOT NULL CHECK (gross_to_date >= 0),
  is_estimate boolean NOT NULL,
  page_id bigint REFERENCES public.mflv_bom_pages(id) ON DELETE SET NULL,
  PRIMARY KEY (release_id, date)
);
ALTER TABLE public.mflv_box_office ENABLE ROW LEVEL SECURITY;

-- One row per weekend: the No. 1 release, keyed on the weekend's Sunday.
CREATE TABLE public.mflv_box_office_weekends (
  weekend_end date PRIMARY KEY,
  release_id text NOT NULL REFERENCES public.mflv_bom_releases(release_id) ON DELETE CASCADE,
  weekend_gross bigint NOT NULL,
  is_estimate boolean NOT NULL,
  page_id bigint REFERENCES public.mflv_bom_pages(id) ON DELETE SET NULL
);
ALTER TABLE public.mflv_box_office_weekends ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mflv_box_office_rules (
  id serial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('per_million','threshold','no1_weekend')),
  threshold_usd bigint,
  points integer NOT NULL,
  CONSTRAINT mflv_box_office_rules_threshold_usd CHECK ((kind = 'threshold') = (threshold_usd IS NOT NULL))
);
ALTER TABLE public.mflv_box_office_rules ENABLE ROW LEVEL SECURITY;
INSERT INTO public.mflv_box_office_rules (kind, threshold_usd, points) VALUES
  ('per_million', NULL, 1),
  ('threshold', 25000000, 10),
  ('threshold', 50000000, 15),
  ('threshold', 75000000, 15),
  ('threshold', 100000000, 20),
  ('threshold', 125000000, 15),
  ('threshold', 150000000, 15),
  ('threshold', 175000000, 15),
  ('threshold', 200000000, 25),
  ('no1_weekend', NULL, 20);

-- Edited in Studio. Beats a BOM figure on the same date.
CREATE TABLE public.mflv_box_office_overrides (
  film_slug text NOT NULL REFERENCES public."MFLFilms"(film_slug) ON DELETE CASCADE,
  on_date date NOT NULL,
  gross_to_date bigint NOT NULL CHECK (gross_to_date >= 0),
  reason text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (film_slug, on_date)
);
ALTER TABLE public.mflv_box_office_overrides ENABLE ROW LEVEL SECURITY;

-- Set by hand when an update's cutoff is not the Sunday before it.
ALTER TABLE public.mflv_snapshots ADD COLUMN score_cutoff date;

-- bom_title overrides title only where Box Office Mojo spells the film differently.
ALTER TABLE public."MFLFilms" ADD COLUMN bom_title text;
CREATE UNIQUE INDEX mfl_films_bom_key ON public."MFLFilms" (coalesce(bom_title, title));

ALTER TABLE public.mflv_jobs DROP CONSTRAINT mflv_jobs_kind_check;
ALTER TABLE public.mflv_jobs ADD CONSTRAINT mflv_jobs_kind_check CHECK (kind IN ('vulture_snapshot','vulture_wayback','box_office'));
CREATE UNIQUE INDEX mflv_jobs_one_running_box_office ON public.mflv_jobs ((true)) WHERE status = 'running' AND kind = 'box_office';
