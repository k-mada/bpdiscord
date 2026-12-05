# MFL-new Milestone 1 — Vulture snapshot ingest + league standings — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture Vulture's leaderboard feed automatically (live hourly, plus the three Wayback copies), and show the `bigpicdiscord` standings — rank, name, official total — at `/mfl-new`.

**Architecture:** Three PRs. **PR A** (bpdiscord) adds the `mflv_*` tables, a public standings endpoint and the `/mfl-new` page, which shows an empty state until data exists. **PR B** (moviemaestro) adds `POST /mfl/vulture-snapshot`, which fetches, parses, stores raw + rows and matches players; it ships inert. **PR C** (bpdiscord) wires a Vercel Schedule and an admin panel that trigger the worker through the existing job handoff; standings fill with real data. PR A and PR C are stopping points.

**Tech Stack:** Express 4 + Drizzle + Vitest (server), React 19 + Vite + Vitest (client), FastAPI + supabase-py + httpx + pytest (worker), Supabase Postgres + Storage, Vercel Schedules (not legacy Cron Jobs).

**Spec:** `docs/superpowers/specs/2026-12-03-mfl-new-design.md` (milestone 1). Issue: `bpdiscord-uytw.1`.

## Revisions after execution (2026-12-05)

- **Wayback import moved to milestone 5.** The three captures check the rebuild; they are not M1 data. M1 code keeps no Wayback path: no `vulture_wayback` job kind in the routes or panel, no `source` choice at the worker. The schema keeps `source IN ('live','wayback')` and the `vulture_wayback` kind value for M5.
- Single-flight spans all snapshot jobs (`mflv_jobs_one_running_snapshot`), the worker deletes every `loading` snapshot before a load, matched-player updates are ordered by `captured_at`, cancel stops the worker, and a running job silent for 30 min is failed as stale.
- PRs were split for size: bpdiscord #322 ← #323 ← #324 ← #325, moviemaestro #11 ← #12.

## Global Constraints

- League: players whose `btrim(league_name) = 'bigpicdiscord'`. Exact case — Vulture tells players casing matters.
- Feed URL: `https://www.vulture.com/static/leaderboard/production/cmuec30my000h3b7egrtm2p6h.json`. Hub page: `https://www.vulture.com/movies-league`.
- Wayback captures (timestamp → Vulture update date): `20261023083412` → `2026-10-20`, `20261118122924` → `2026-11-17`, `20261125164555` → `2026-11-24`. Fetch URL: `https://web.archive.org/web/{timestamp}id_/{FEED_URL}`.
- Feed row keys: `displayName`, `leagueName` (optional), `score`, `movies` (optional; comma-joined, titles with commas double-quoted), `ranking` (optional), `isVultureStaff`, `isPodcaster`.
- Old `/mfl` and every existing MFL table stay untouched.
- New tables prefixed `mflv_`. SQL lands as a `supabase/migrations/*.sql` file; Drizzle schema mirrors it.
- Branches: `feat/mfl-new-schema-bpdiscord-uytw.1` (PR A), `feat/mfl-vulture-snapshot-bpdiscord-uytw.1` (PR B, moviemaestro), `feat/mfl-new-ingest-wiring-bpdiscord-uytw.1` (PR C). Never commit to `main`.
- PR ≤ ~10 files / ~400 added lines; description ≤ ~200 words per `.github/pull_request_template.md`.
- Client: `letterboxd-*` colour tokens and `type-*` typography only; jsx-a11y is `error`; async `useEffect` uses a named inner function + `AbortController` (see `src/client/hooks/useCompatibilityExtremes.ts`).
- Comments: none by default; never more than 2 consecutive non-JSDoc comment lines.
- Update `AGENTS.md` in the same PR as any route, table or env var change.

## Review Focus

1. **Titles containing commas** (`"Your Mother, Your Mother, Your Mother"`) must parse as one film, never three. → Task B1 test.
2. **Feed returns non-JSON or an error page** (Vulture moves or blocks the file) → the job fails with a readable error and writes no snapshot row. → Task B3 test.
3. **The hourly schedule fetches unchanged content** → no new snapshot; the job completes with outcome `duplicate`. → Task B3 test.
4. **A run dies mid-load** → the half-loaded snapshot is never shown, and the next run with the same content replaces it. → Task A1 test (reads ignore `loading`), Task B3 test (cleanup).
5. **A player renames or fixes their league between snapshots** → same `mflv_players.id`; `"bigpicdiscord "` counts, `"BigPicDiscord"` does not. → Task B2 test, Task A1 test.

---

## PR A — schema, standings endpoint, `/mfl-new` page (bpdiscord)

### Task A1: `mflv_*` tables and the standings query

**Files:**
- Create: `supabase/migrations/<timestamp>_mflv_snapshots.sql` (generate with `supabase migration new mflv_snapshots`)
- Modify: `src/server/db/schema.ts` (append tables + types)
- Modify: `src/server/__tests__/setup.ts` (`cleanDatabase`)
- Create: `src/server/controllers/mflNewController.ts`
- Test: `src/server/__tests__/mflNewController.test.ts`

**Interfaces:**
- Produces: tables below; `MFL_LEAGUE_NAME = "bigpicdiscord"`; `dbGetLeagueStandings(): Promise<LeagueStandings>`; handler `getStandings(req, res)` responding `{ data: LeagueStandings }`.

```ts
export interface LeagueStandings {
  league: string;
  snapshot: { id: number; capturedAt: string; vultureUpdatedOn: string | null; source: "live" | "wayback" } | null;
  rows: Array<{ rank: number; playerId: number; displayName: string; officialTotal: number }>;
}
```

Migration DDL (the decisions; builder may add indexes):

```sql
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
CREATE UNIQUE INDEX mflv_jobs_one_running_per_kind ON public.mflv_jobs (kind) WHERE status = 'running';

CREATE TABLE public.mflv_snapshots (
  id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('live','wayback')),
  source_url text NOT NULL,
  captured_at timestamptz NOT NULL,        -- fetch time (live) or Wayback capture time
  vulture_updated_on date,
  content_hash text NOT NULL UNIQUE,        -- sha256 of the decoded JSON bytes
  raw_path text NOT NULL,                   -- object path in bucket mflv-raw
  player_count integer NOT NULL,
  load_status text NOT NULL CHECK (load_status IN ('loading','complete')),
  job_id uuid REFERENCES public.mflv_jobs(id) ON DELETE SET NULL
);

CREATE TABLE public.mflv_players (
  id bigserial PRIMARY KEY,
  display_name text NOT NULL,
  league_name text,
  films text[] NOT NULL,                    -- sorted; rosters never change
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

ALTER TABLE public.mflv_jobs ENABLE ROW LEVEL SECURITY;  -- and the other four; no policies (service role + direct DB only)
INSERT INTO storage.buckets (id, name, public) VALUES ('mflv-raw','mflv-raw', false) ON CONFLICT (id) DO NOTHING;
```

`first_seen_snapshot_id` / `last_seen_snapshot_id` FKs have no cascade on purpose: a `loading` snapshot that is deleted for reload must first have its newly created players removed by the worker (Task B3).

- [ ] **Step 1: Write the failing tests** in `mflNewController.test.ts` (DB-backed; `cleanDatabase()` in `beforeEach`; seed with Drizzle inserts via a helper that throws on failure):
  - `returns null snapshot and no rows when nothing is captured` → `{ league: "bigpicdiscord", snapshot: null, rows: [] }`.
  - `uses the latest complete snapshot by captured_at` — seed complete snapshots at `2026-11-25` and `2026-12-03` plus a `loading` one at `2026-12-04`; expect `snapshot.capturedAt` is the 12-03 one.
  - `includes only the league, trimming whitespace but not folding case` — league names `"bigpicdiscord"`, `" bigpicdiscord "`, `"BigPicDiscord"`, `null` → only the first two appear.
  - `ranks by score desc with competition ties, then name asc` — scores `[900 "b", 900 "a", 800 "c"]` → `[{rank:1,"a"},{rank:1,"b"},{rank:3,"c"}]`.
- [ ] **Step 2: Run** `cd src/server && NODE_ENV=test yarn test:lite mflNewController` — Expected: FAIL (module/table missing).
- [ ] **Step 3: Implement.** Write the migration; mirror it in `schema.ts` (`mflvJobs`, `mflvSnapshots`, `mflvPlayers`, `mflvPlayerAliases`, `mflvSnapshotPlayers` + `$inferSelect` types); add the five tables to `cleanDatabase()` first, in the order snapshot_players → aliases → players → snapshots → jobs; implement `dbGetLeagueStandings` (rank with SQL `rank() OVER (ORDER BY score DESC)`, order by rank then `display_name`) and `getStandings` (500 `{ error: "Failed to load standings" }` on throw). Apply locally: `supabase db reset`.
- [ ] **Step 4: Run** the same command — Expected: PASS. Then `yarn lint` in `src/server` — Expected: clean.
- [ ] **Step 5: Commit** `feat(mfl-new): mflv snapshot tables and league standings query (bpdiscord-uytw.1)`.

### Task A2: `/api/mfl-new` router

**Files:**
- Create: `src/server/routes/mflNewRoutes.ts`
- Modify: `src/server/server.ts` (mount at `/api/mfl-new` beside `mflRoutes`)
- Test: `src/server/__tests__/mflNewRoutes.test.ts`

**Interfaces:**
- Consumes: `getStandings` (A1).
- Produces: `GET /api/mfl-new/standings`, public, behind `mflNewLimiter` (same shape as `statsLimiter`: 200 req / 5 min, skipped outside production).

- [ ] **Step 1: Write the failing test** using `routeStacks`: `exposes exactly the routes it means to` → `["GET /standings"]`; `GET /standings carries no auth middleware` → middleware names contain neither `authenticateToken` nor `authorizeAdmin`.
- [ ] **Step 2: Run** `yarn test:lite mflNewRoutes` — Expected: FAIL.
- [ ] **Step 3: Implement** the router and mount it.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mfl-new): public /api/mfl-new/standings route (bpdiscord-uytw.1)`.

### Task A3: `/mfl-new` page

**Files:**
- Modify: `src/client/types.ts` (`MflNewStandings`, matching `LeagueStandings`)
- Modify: `src/client/services/api.ts` (`getMflNewStandings(signal?: AbortSignal): Promise<ApiResponse<MflNewStandings>>` → `/mfl-new/standings`)
- Create: `src/client/hooks/useMflNewStandings.ts` → `{ data: MflNewStandings | null; loading; error; refetch(): void }`
- Modify: `src/client/components/DataTable/columns.tsx` (`mflNewStandingsColumns`: `#` (rank), `Member` (displayName), `Official` (officialTotal, right-aligned, `toLocaleString()`))
- Create: `src/client/components/MflNew/MflNewPage.tsx`
- Modify: `src/client/App.tsx` (route `/mfl-new`), `src/client/components/routeTitles.ts` (`["/mfl-new", "Movie Fantasy League (new)"]`)
- Test: `src/client/__tests__/useMflNewStandings.test.ts`, `src/client/__tests__/mflNewPage.test.tsx`

**Interfaces:**
- Consumes: `GET /api/mfl-new/standings`.
- Produces: `useMflNewStandings` (with `refetch`, used by C3); `MflNewPage` default export (C3 adds the admin panel into it).

Page copy (exact): heading `MFL · bigpicdiscord`; subline `Vulture update {Mon D}` when `vultureUpdatedOn` is set, else `Captured {Mon D}`; empty state `No Vulture snapshot captured yet.`; error state uses the hook's message `Failed to load standings`. No header nav link while the page is in progress.

- [ ] **Step 1: Write the failing tests.** Hook: `describeFetchHookLifecycle` with `dataField: "data"`, plus `refetch issues a second request`. Page: `shows the empty state when snapshot is null`; `renders one row per member in rank order with tied ranks shown twice`; `shows "Vulture update Dec 3" when vultureUpdatedOn is 2026-12-03`; `falls back to "Captured Nov 25" when vultureUpdatedOn is null`.
- [ ] **Step 2: Run** `cd src/client && yarn test:lite useMflNewStandings mflNewPage` — Expected: FAIL.
- [ ] **Step 3: Implement** types, API method, hook (named inner fetch function, abort in cleanup, ignore `AbortError`), columns, page (`DataTable` with `initialSort={{ key: "rank", direction: "asc" }}`), route, title.
- [ ] **Step 4: Run** tests — Expected: PASS. `yarn lint` — Expected: no errors.
- [ ] **Step 5: Update `AGENTS.md`**: add `/api/mfl-new` to *API surface* (public `GET /standings`, latest complete snapshot, league `bigpicdiscord`) and a short `mflv_*` paragraph under *Database schema* (raw in bucket `mflv-raw`, `load_status`, player identity via aliases); add the migration to *Layout notes*.
- [ ] **Step 6: Commit** `feat(mfl-new): /mfl-new standings page (bpdiscord-uytw.1)`, push, open PR A. **Stopping point:** `/mfl-new` renders the empty state; `/mfl` is unchanged.

---

## PR B — `POST /mfl/vulture-snapshot` (moviemaestro, ships inert)

Requires PR A's migration applied to the target database before deploy.

### Task B1: feed parsing

**Files:**
- Create: `app/mfl/__init__.py`, `app/mfl/vulture_feed.py`
- Modify: `pyproject.toml` (add `httpx>=0.27` to runtime `dependencies`)
- Test: `tests/test_vulture_feed.py`, fixture `tests/fixtures/vulture_feed_sample.json`

**Interfaces:**
- Produces:

```python
FEED_URL: str; HUB_URL: str
@dataclass(frozen=True) class WaybackCapture: timestamp: str; vulture_updated_on: date
WAYBACK_CAPTURES: tuple[WaybackCapture, ...]          # the three in Global Constraints
@dataclass(frozen=True) class FeedRow:
    display_name: str; league_name: str | None; score: int; ranking: int | None
    films: tuple[str, ...]                             # sorted, stripped, empties dropped
    is_vulture_staff: bool; is_podcaster: bool
@dataclass(frozen=True) class ParsedFeed: rows: list[FeedRow]; skipped: int; content_hash: str; decoded: bytes
def parse_feed(raw: bytes) -> ParsedFeed               # gunzips when raw starts with b"\x1f\x8b"; raises FeedFormatError
def parse_hub_updated_on(html: str) -> date | None     # first "Updated <Month D, YYYY>" after "Leaderboard"
class FeedFormatError(ValueError)
```

`league_name` is stripped; empty → `None`. Rows without `displayName` are skipped and counted. `movies` is split with `csv.reader(..., skipinitialspace=True)`.

- [ ] **Step 1: Write the failing tests:** `test_quoted_title_with_commas_is_one_film` (`'Josephine, "Your Mother, Your Mother, Your Mother", Verity'` → 3 films incl. the full quoted title); `test_row_without_movies_has_no_films`; `test_row_without_display_name_is_skipped_and_counted`; `test_gzip_and_plain_bytes_parse_identically_and_share_hash`; `test_non_json_raises_feed_format_error` (`b"<html>blocked</html>"`); `test_top_level_not_a_list_raises`; `test_hub_updated_on` (`"Leaderboard\nUpdated December 3, 2026"` → `date(2026,12,3)`; text without it → `None`).
- [ ] **Step 2: Run** `make test` — Expected: FAIL (import error).
- [ ] **Step 3: Implement** `vulture_feed.py`.
- [ ] **Step 4: Run** `make test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mfl): parse the Vulture leaderboard feed (bpdiscord-uytw.1)`.

### Task B2: player matching

**Files:**
- Create: `app/mfl/player_matching.py`
- Test: `tests/test_player_matching.py`

**Interfaces:**
- Consumes: `FeedRow` (B1).
- Produces:

```python
@dataclass(frozen=True) class KnownPlayer: id: int; display_name: str; films: tuple[str, ...]
@dataclass(frozen=True) class MatchResult:
    assignments: list[int | None]      # per row index: existing player id, or None = create new
    ambiguous: list[int]               # row indexes that became new despite having >1 candidate
def match_players(rows: Sequence[FeedRow], known: Sequence[KnownPlayer]) -> MatchResult
```

Algorithm (one-to-one within a snapshot; each pass sees only still-unassigned rows and players):
1. exact `(display_name, films)` — match when exactly one unassigned player and one unassigned row share the key;
2. `display_name` alone — same uniqueness rule on both sides;
3. `films` alone — same uniqueness rule on both sides;
4. otherwise new; record in `ambiguous` if pass 2 or 3 found more than one candidate on either side.

- [ ] **Step 1: Write the failing tests:** `test_exact_match`; `test_league_change_keeps_id` (same name + films, new league); `test_rename_matched_by_unique_film_set`; `test_duplicate_film_sets_do_not_match_by_films` (two rows share a film set → both new, both in `ambiguous`); `test_two_rows_cannot_claim_one_player`; `test_unknown_row_is_new_and_not_ambiguous`.
- [ ] **Step 2: Run** `make test` — Expected: FAIL.
- [ ] **Step 3: Implement** `match_players` with dict-of-lists indexes per pass (31k rows must finish well under a second).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mfl): match feed rows to stable player ids (bpdiscord-uytw.1)`.

### Task B3: snapshot job and endpoint

**Files:**
- Create: `app/mfl/snapshot_job.py`
- Modify: `app/main.py` (endpoint; extract `_track(job_id, coro) -> StartResponse` from `_spawn` so both share task tracking and dedupe)
- Modify: `tests/fakes.py` (tables `mflv_jobs`, `mflv_snapshots`, `mflv_players`, `mflv_player_aliases`, `mflv_snapshot_players`; `.insert(rows)` assigning incrementing `id` for bigserial tables and returning rows; `.range(a, b)`; `.in_(col, vals)`; `.delete().eq(...)`; `storage.from_(bucket).upload(path, data, file_options)` recording uploads)
- Modify: `AGENTS.md` (endpoint + tables it writes)
- Test: `tests/test_snapshot_job.py`, `tests/test_vulture_snapshot_endpoint.py`

**Interfaces:**
- Consumes: `parse_feed`, `parse_hub_updated_on`, `WAYBACK_CAPTURES` (B1); `match_players` (B2); `JobState(supabase, job_id, table="mflv_jobs")`.
- Produces:

```python
@dataclass(frozen=True) class FetchedFeed: raw: bytes; source: Literal["live","wayback"]; source_url: str; captured_at: datetime; vulture_updated_on: date | None
StoreOutcome = Literal["stored", "duplicate"]
def store_snapshot(supabase: Client, fetched: FetchedFeed, job_id: str) -> tuple[StoreOutcome, int | None]
async def run(supabase: Client, job_id: UUID, *, source: Literal["live","wayback"], http: httpx.AsyncClient | None = None) -> None
```

HTTP: `POST /mfl/vulture-snapshot`, body `{ "job_id": UUID, "source": "live" | "wayback" }` (default `live`), bearer secret, `202 { job_id, status }`.

`store_snapshot` steps: parse → if a `complete` snapshot has this `content_hash`, return `("duplicate", None)` → if a `loading` one exists, delete in this order: its `mflv_snapshot_players`, then players whose `first_seen_snapshot_id` is it (their aliases cascade), then the snapshot → upload `gzip(decoded)` to `mflv-raw` at `vulture/{content_hash}.json.gz` (upsert) → insert snapshot `load_status='loading'` → load known players with paginated `.range` (1000 per page) → `match_players` → insert new players, upsert aliases, insert snapshot_players, in batches of 1000 → set `load_status='complete'` → only then update matched players' `display_name`, `league_name`, `last_seen_snapshot_id` (so no existing player ever points at a `loading` snapshot that a retry must delete). Ambiguous rows go to `JobState.add_error("match", display_name, "ambiguous match; created new player")`.

`run`: live → GET `FEED_URL` (UA `bpdiscord-moviemaestro (+https://thebigpicdiscord.com)`, 30 s timeout) and `HUB_URL` (failure → `vulture_updated_on=None`, logged, not fatal); wayback → each capture in order, `captured_at` from its timestamp (UTC). Non-2xx or `FeedFormatError` → `JobState.fail(...)`. Progress phase `store` with `stored`, `duplicates`, `players`, `skipped`. Ends with `JobState.complete()`.

- [ ] **Step 1: Write the failing tests:** `test_stores_snapshot_players_and_raw` (fake: one upload at `vulture/<hash>.json.gz`, snapshot `complete`, N snapshot_players); `test_second_identical_fetch_is_duplicate` (no new snapshot row, no new upload); `test_loading_snapshot_is_replaced_on_retry` (pre-seed a `loading` snapshot + its players with the same hash → after run exactly one `complete` snapshot, no orphan players); `test_rename_keeps_player_id_across_snapshots`; `test_http_error_fails_job_without_snapshot` (httpx `MockTransport` returning 503 → job `failed`, zero snapshots); `test_html_body_fails_job_without_snapshot`; `test_wayback_stores_three_with_update_dates`; endpoint: `test_requires_bearer`, `test_accepts_and_spawns_with_source` (patch `app.main.snapshot_job.run`), `test_rejects_unknown_source_422`.
- [ ] **Step 2: Run** `make test` — Expected: FAIL.
- [ ] **Step 3: Implement** `snapshot_job.py`, the fake extensions, `_track`, and the endpoint.
- [ ] **Step 4: Run** `make test` — Expected: PASS (whole suite).
- [ ] **Step 5: Manual check** against local Supabase with PR A's migration: `uv run python -c` calling `store_snapshot` on the live feed → one `complete` snapshot, ~30,9xx `mflv_snapshot_players`, 19 with league `bigpicdiscord`.
- [ ] **Step 6: Commit** `feat(mfl): vulture snapshot job and endpoint (bpdiscord-uytw.1)`, push, open PR B. Inert: nothing calls the endpoint until PR C.

---

## PR C — schedule + admin trigger + job status (bpdiscord)

Requires PR B deployed.

### Task C1: `mflv_jobs` in the shared job helpers

**Files:**
- Modify: `src/server/controllers/jobHelpers.ts`
- Test: `src/server/__tests__/jobHelpers.test.ts` (add cases)

**Interfaces:**
- Produces: `JobTable` gains `"mflv_jobs"` (constraint `mflv_jobs_one_running_per_kind`, conflict filter `["kind"]`); `WorkerEndpoint` gains `"/mfl/vulture-snapshot"`.

- [ ] **Step 1: Write the failing tests:** `mflv_jobs single-flight is per kind` (two `vulture_snapshot` inserts → second returns `conflictWithJobId`; a `vulture_wayback` insert alongside succeeds); `mflv_jobs accepts a null started_by for scheduled runs`.
- [ ] **Step 2: Run** `yarn test:lite jobHelpers` — Expected: FAIL.
- [ ] **Step 3: Implement** the map entries.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mfl-new): mflv_jobs in shared job helpers (bpdiscord-uytw.1)`.

### Task C2: schedule and admin endpoints

**Files:**
- Create: `src/server/controllers/mflNewJobsController.ts`
- Create: `src/server/middleware/cronAuth.ts` (`verifyCronSecret`: 401 unless `Authorization === \`Bearer ${process.env.CRON_SECRET}\`` and the env var is non-empty)
- Modify: `src/server/routes/mflNewRoutes.ts`, `vercel.json` (top-level `schedules` entry below; no `crons` key), `src/server/.env.example` (`CRON_SECRET=`), `AGENTS.md`
- Test: `src/server/__tests__/mflNewJobsController.test.ts`, extend `mflNewRoutes.test.ts`

**Interfaces:**
- Consumes: `insertRunningJob`, `getJob`, `cancelJob`, `markJobFailed`, `getWorkerConfig`, `callWorker` (C1).
- Produces:

```ts
export type MflvJobKind = "vulture_snapshot" | "vulture_wayback";
export async function startMflvJob(kind: MflvJobKind, trigger: "schedule" | "admin", startedBy: string | null):
  Promise<{ status: 202 | 409 | 500 | 502; body: unknown }>;
export type MflvJobRow = typeof mflvJobs.$inferSelect;
export async function dbLatestMflvJobs(): Promise<Record<MflvJobKind, MflvJobRow | null>>;
```

Routes added:
- `POST /internal/schedule/vulture-snapshot` — `verifyCronSecret`, no JWT. Calls `startMflvJob("vulture_snapshot", "schedule", null)`. A 409 (already running) answers 200 `{ data: { skipped: "already_running" } }` so the run does not show as failed.
- `POST /admin/jobs/:kind` — `authenticateToken`, `authorizeAdmin`; 400 on unknown kind; `startMflvJob(kind, "admin", req.user.id)`.
- `GET /admin/jobs` — latest row per kind. `GET /admin/jobs/:id`, `POST /admin/jobs/:id/cancel` — same auth + `validateUUIDParam`; cancel uses `cancelJob("mflv_jobs", id, req.user.id)`.

Worker body: `{ job_id, source: kind === "vulture_wayback" ? "wayback" : "live" }`. Handoff failure → `markJobFailed` → 502 (same as `triggerRefresh`).

`vercel.json` entry (Vercel Schedules, path target; `requestMethod` defaults to `POST`, so it is left out):

```json
"schedules": {
  "vulture-snapshot": {
    "schedule": "0 * * * *",
    "path": "/api/mfl-new/internal/schedule/vulture-snapshot"
  }
}
```

Why Schedules and why this shape:
- Vercel documents Cron Jobs as legacy, to be migrated to Schedules. New code starts on Schedules, so there is no later migration.
- Path target, not function target. A function target is private (no auth header needed) but must be a separate function file with `experimentalTriggers`, outside the Express app. A path target goes through the existing `/api/(.*)` route to Express, and Vercel sends `Authorization: Bearer <CRON_SECRET>` to it. Keep the `verifyCronSecret` check: Vercel does not verify path targets.
- `POST`, not `GET`: the request starts a job, and `POST` is the Schedules default.
- Vercel does not retry a failed run, and two runs can overlap. Both are safe here: the job is single-flight per kind (409 → `skipped`), and the worker deduplicates by content hash.
- Cadence is hourly every day, not only Mon–Thu: an unchanged feed costs one 1 MB fetch and a hash compare, and an off-schedule Vulture update is caught within the hour. Default jitter (1 min on Pro) and default timezone (UTC) are correct for an hourly run.
- Vercel stores `CRON_SECRET` with the schedule when a deployment becomes current. A change to the secret takes effect only after a redeploy. A secret with a trailing newline fails the build with `INVALID_CRON_SECRET`. Use ≥ 16 characters.

- [ ] **Step 1: Write the failing tests:** DB: `dbLatestMflvJobs returns the newest row per kind and null for a kind never run`. Routes: exact route list now `["GET /admin/jobs","GET /admin/jobs/:id","GET /standings","POST /admin/jobs/:id/cancel","POST /admin/jobs/:kind","POST /internal/schedule/vulture-snapshot"]`; admin routes carry `authenticateToken` before `authorizeAdmin`; schedule route carries `verifyCronSecret` and no JWT middleware. Route test: `schedule route answers 200 skipped when a vulture_snapshot job is already running`. Middleware unit: `verifyCronSecret rejects when CRON_SECRET is unset even if the header is "Bearer "`; `accepts the exact bearer`.
- [ ] **Step 2: Run** `yarn test:lite mflNew` — Expected: FAIL.
- [ ] **Step 3: Implement** controller, middleware, routes, `vercel.json`, `.env.example`.
- [ ] **Step 4: Run** — Expected: PASS. `yarn lint` — clean. `npx vercel build` — Expected: build succeeds with the `schedules` key beside the legacy `builds`/`routes` keys (Vercel docs show `schedules` only with `functions`; confirm the combination before the PR).
- [ ] **Step 5: Update `AGENTS.md`**: new routes, `CRON_SECRET` as a required prod env var (≥ 16 chars, redeploy after a change), the `vulture-snapshot` schedule, `mflv_jobs` single-flight per kind.
- [ ] **Step 6: Commit** `feat(mfl-new): scheduled and admin triggers for vulture snapshots (bpdiscord-uytw.1)`.

### Task C3: admin panel on `/mfl-new`

**Files:**
- Modify: `src/client/types.ts` (`MflvJob extends RefreshJob` with `kind`, `trigger`), `src/client/services/api.ts` (`triggerMflvJob(kind, token)`, `getMflvJob(id, token)`, `cancelMflvJob(id, token)`, `getLatestMflvJobs(token, signal?)`)
- Create: `src/client/hooks/useMflvJob.ts` (wraps `useJob`; `storageKey` `mflv-job-${kind}`)
- Create: `src/client/components/MflNew/MflNewAdminPanel.tsx`
- Modify: `src/client/components/MflNew/MflNewPage.tsx` (render panel when `useAuth().user?.role === "admin"`; call standings `refetch()` when a job reaches `completed`)
- Test: `src/client/__tests__/mflNewAdminPanel.test.tsx`

**Interfaces:**
- Consumes: C2 endpoints; `useJob`; `JobProgress` component for running state; `useMflNewStandings().refetch` (A3).

Panel copy (exact): heading `Ingest`; buttons `Capture Vulture snapshot` and `Import Wayback snapshots`; per kind a line `Last run: {status} · {relative time}` or `Last run: never`; errors list from the job's `errors`.

- [ ] **Step 1: Write the failing tests:** `hidden for non-admins`; `shows "Last run: never" for a kind with no job`; `clicking Capture triggers vulture_snapshot and disables the button while running`; `refetches standings when the job completes`.
- [ ] **Step 2: Run** `cd src/client && yarn test:lite mflNewAdminPanel` — Expected: FAIL.
- [ ] **Step 3: Implement.** Invoke the `fixing-accessibility` skill first if installed (buttons + live status region).
- [ ] **Step 4: Run** — Expected: PASS. `yarn lint` — no errors.
- [ ] **Step 5: Commit** `feat(mfl-new): admin ingest panel on /mfl-new (bpdiscord-uytw.1)`, push, open PR C. **Stopping point:** as admin on the preview, click *Import Wayback snapshots*, then *Capture Vulture snapshot*; `/mfl-new` shows 19 `bigpicdiscord` players whose totals match Vulture's leaderboard. Preview deployments create schedules inactive, so the schedule is not tested on the preview. Before merge, set `CRON_SECRET` in Vercel production. After the production deploy: open the project's **Schedules** page, confirm `vulture-snapshot` is listed, click **Run Schedule** (or `vercel schedules invoke vulture-snapshot`), and confirm a `schedule` row in `mflv_jobs`; then confirm the next hourly row.
