-- A duplicate fetch bumps last_seen_at, so an A→B→A revert makes A the latest again.
ALTER TABLE public.mflv_snapshots ADD COLUMN last_seen_at timestamptz;
UPDATE public.mflv_snapshots SET last_seen_at = captured_at;
ALTER TABLE public.mflv_snapshots
  ALTER COLUMN last_seen_at SET NOT NULL,
  ALTER COLUMN last_seen_at SET DEFAULT now(),
  ADD COLUMN solved_at timestamptz,
  ADD COLUMN solve_error text;

DROP INDEX public.mflv_snapshots_complete_captured;
CREATE INDEX mflv_snapshots_complete_last_seen ON public.mflv_snapshots (last_seen_at DESC) WHERE load_status = 'complete';

-- points is NULL for a film the solve cannot separate from the films it is always owned with.
CREATE TABLE public.mflv_snapshot_film_points (
  snapshot_id bigint NOT NULL REFERENCES public.mflv_snapshots(id) ON DELETE CASCADE,
  vulture_title text NOT NULL,
  points integer,
  PRIMARY KEY (snapshot_id, vulture_title)
);
ALTER TABLE public.mflv_snapshot_film_points ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."MFLFilms" ADD COLUMN vulture_title text CONSTRAINT mfl_films_vulture_title_key UNIQUE;
UPDATE public."MFLFilms" SET vulture_title = title;
