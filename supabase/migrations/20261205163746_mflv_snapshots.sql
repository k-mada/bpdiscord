CREATE TABLE public.mflv_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('vulture_snapshot','vulture_wayback')),
  trigger text NOT NULL CHECK (trigger IN ('schedule','admin')),
  started_by uuid,
  status text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  phase text,
  progress jsonb NOT NULL DEFAULT '{}',
  errors jsonb NOT NULL DEFAULT '[]',
  log_tail text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mflv_jobs_one_running_snapshot ON public.mflv_jobs ((true)) WHERE status = 'running' AND kind IN ('vulture_snapshot','vulture_wayback');

CREATE TABLE public.mflv_snapshots (
  id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('live','wayback')),
  source_url text NOT NULL,
  captured_at timestamptz NOT NULL,
  vulture_updated_on date,
  content_hash text NOT NULL UNIQUE,
  raw_path text NOT NULL,
  player_count integer NOT NULL,
  load_status text NOT NULL CHECK (load_status IN ('loading','complete')),
  job_id uuid REFERENCES public.mflv_jobs(id) ON DELETE SET NULL
);
CREATE INDEX mflv_snapshots_complete_captured ON public.mflv_snapshots (captured_at DESC) WHERE load_status = 'complete';

CREATE TABLE public.mflv_players (
  id bigserial PRIMARY KEY,
  display_name text NOT NULL,
  league_name text,
  films text[] NOT NULL,
  first_seen_snapshot_id bigint NOT NULL REFERENCES public.mflv_snapshots(id),
  last_seen_snapshot_id bigint NOT NULL REFERENCES public.mflv_snapshots(id)
);

CREATE TABLE public.mflv_player_aliases (
  player_id bigint NOT NULL REFERENCES public.mflv_players(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  league_name text,
  first_seen_snapshot_id bigint NOT NULL REFERENCES public.mflv_snapshots(id),
  UNIQUE NULLS NOT DISTINCT (player_id, display_name, league_name)
);

CREATE TABLE public.mflv_snapshot_players (
  snapshot_id bigint NOT NULL REFERENCES public.mflv_snapshots(id) ON DELETE CASCADE,
  player_id bigint NOT NULL REFERENCES public.mflv_players(id),
  display_name text NOT NULL,
  league_name text,
  score integer NOT NULL,
  ranking integer,
  is_vulture_staff boolean NOT NULL DEFAULT false,
  is_podcaster boolean NOT NULL DEFAULT false,
  PRIMARY KEY (snapshot_id, player_id)
);
CREATE INDEX mflv_snapshot_players_league ON public.mflv_snapshot_players (snapshot_id, league_name);

-- No policies: only the service role and direct DB connections touch these.
ALTER TABLE public.mflv_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mflv_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mflv_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mflv_player_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mflv_snapshot_players ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public) VALUES ('mflv-raw', 'mflv-raw', false) ON CONFLICT (id) DO NOTHING;
