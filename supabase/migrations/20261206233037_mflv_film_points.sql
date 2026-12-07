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

-- vulture_title overrides title only where Vulture spells the film differently.
ALTER TABLE public."MFLFilms" ADD COLUMN vulture_title text;
CREATE UNIQUE INDEX mfl_films_vulture_key ON public."MFLFilms" (coalesce(vulture_title, title));

CREATE INDEX mflv_snapshot_players_bigpicdiscord ON public.mflv_snapshot_players (snapshot_id) WHERE btrim(league_name) = 'bigpicdiscord';
