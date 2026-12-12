# MFL-new M3 — Box Office Mojo ingest, box-office split, "This week", film page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ingest Box Office Mojo daily, split each film's and member's official Vulture points into box office and awards, show box-office points gained since the update's cutoff ("This week"), and add a `/mfl-new` film page that the member roster links to.

**Architecture:** moviemaestro fetches BOM daily and weekend chart pages on a Vercel Schedule (existing `mflv_jobs` handoff), keeps each page raw in `mflv-raw`, and upserts facts. bpdiscord derives box-office points **at read time** from facts + overrides + rules, so a Studio edit to an override or rule shows on the next request.

**Tech Stack:** Postgres (Supabase migrations), Drizzle, Express + Vitest, React 19 + Vitest, Python 3.11 + httpx + pytest (moviemaestro).

**Spec:** `docs/superpowers/specs/2026-12-03-mfl-new-design.md` (milestone 3; Derivations; Tables → `mflv_box_office`, `mflv_box_office_rules`, `mflv_overrides`). Owner decision 2026-12-07: the `/mfl-new` film page is part of M3 and the roster links move to it (closes `bpdiscord-uytw.7`).

## Findings this plan rests on (measured 2026-12-07)

Against snapshot 1 (Vulture update Dec 4) and BOM pages fetched today:

1. **The rule is `floor(cumulative domestic gross at the cutoff / $1M)` + thresholds + 20 per No. 1 weekend.** Exact for The Hunger Games ($231,195,915 → 231 + 130 + 2×20 = 401), Hexed, Ramayana, Drummer Boy, Ghost Soldier, Hershey, Everest, Cat in the Hat (floor, not round: Whalefall $17.67M → 17).
2. **The cutoff is Sunday 2026-11-29** for the Dec 4 update, which matches the spec's policy. At Nov 30 Hunger Games would score 404.
3. **Estimate drift is ±2 points.** Focker-in-Law scores 1 more than derived and Primetime 2 fewer, which is consistent with Vulture using a Sunday estimate that BOM later replaced. A derived box-office value can therefore exceed a film's official total.
4. **Pre-season releases score no box office.** Spider-Man: Brand New Day ($959M) has 5 points and Resident Evil ($161M) has 0. Eligibility is the release start, on or after 2026-10-02.
5. **BOM sources.** `https://www.boxofficemojo.com/date/YYYY-MM-DD/` lists every release playing that day: columns `TD, YD, Release, Daily, %± YD, %± LW, Theaters, Avg, To Date, Days, Distributor, New This Day, Estimated`, and the release link `/release/rl<digits>/`. `https://www.boxofficemojo.com/weekend/YYYYWnn/` has rank 1 in its first body row, with `Estimated` last. Weekend 2026W48 is Nov 27–29. A film missing from a day's chart (it left theaters) keeps its last cumulative.
6. **Titles differ.** BOM lists "Ebenezer" for MFL's "Ebenezer: A Christmas Carol". Positive residuals (official − box office) are award points, for example You Can See Everything +140.

## Decisions this plan makes (spec is silent, or this deviates)

- **Derive at read time in bpdiscord, not in a worker-maintained `mflv_film_points` table.** About 225 films × dates is small. Read-time derivation picks up Studio edits to overrides and rules at once, where a worker table would go stale until the next ingest. M5 can add a table if history needs it. Cost if wrong: move one module to the worker.
- **Overrides are edited in Supabase Studio, as every `MFLFilms` edit is.** M3 adds no override API or UI. `mflv_box_office_overrides` is a typed table for this one kind; M4/M5 add their own kinds as their own tables. This deviates from the spec's single `mflv_overrides`, because typed columns beat a JSON blob for Studio editing.
- **The cutoff lives on the snapshot.** It is `mflv_snapshots.score_cutoff` (nullable, set by hand), and otherwise the policy default. `mflv_updates` waits for M5, which needs rebuilt updates with no snapshot.
- **Film ↔ BOM matching mirrors M2.** `coalesce("MFLFilms".bom_title, title) = mflv_bom_releases.title`, only for releases with `release_start >= '2026-10-02'`. `bom_title` stays NULL unless BOM spells the film differently.
- **The split clamps at the official total.** A film's box office = `min(derived, official)` and awards = `official − box office`. A member's box office = `min(Σ film box office, official total)`. The bars therefore never exceed Vulture's number (an anti-goal), and the overshoot is listed for admins (Task F1) as the spec's "flag".
- **Eligibility start is a constant**, `MFL_SEASON_START = 2026-10-02` in both repos. It is the season boundary, not a scoring rule, so it is not in the rules table.
- **"Current" and rank-by stay in M4**, as the spec's milestone table says. M3 adds only "This week".

## Global Constraints

- League: `btrim(league_name) = 'bigpicdiscord'` (`MFL_LEAGUE_NAME`), exact case. Reads use `load_status = 'complete'` snapshots; latest = max `last_seen_at`.
- Rules (seeded, `mflv_box_office_rules`):
  - `per_million` = 1 point.
  - Thresholds: 25M +10, 50M +15, 75M +15, 100M +20, 125M +15, 150M +15, 175M +15, 200M +25.
  - `no1_weekend` = 20.
  - Base = `floor(gross / 1_000_000)`. A threshold is met when `gross >= threshold_usd`.
- Cutoff default: the Sunday on or before (`as_of − 1 day`), where `as_of = vulture_updated_on`, else `captured_at` as a date in `America/New_York`.
- No. 1 weekends counted at date D: weekends whose `weekend_end` (Sunday) `<= D`.
- Gross at date D: the latest row with date `<= D` across facts and overrides; an override wins over a fact on the same date.
- moviemaestro writes `mflv_bom_*` and `mflv_box_office*` with the service role. bpdiscord only reads them. New tables are prefixed `mflv_`, RLS on, no policies.
- BOM fetches: UA `Mozilla/5.0 (compatible; moviemaestro/1.0; +https://www.thebigpicdiscord.com)`, ≥1 s between requests, 20 s timeout.
- Old `/mfl` unchanged. `MFLFilms` gains only the additive `bom_title`.
- Branches (each from `main` after the previous PR merges; never stack):
  - `feat/mfl-new-box-office-schema-bpdiscord-uytw.3` (A)
  - `feat/mfl-box-office-ingest-bpdiscord-uytw.3` (B, moviemaestro)
  - `feat/mfl-new-box-office-job-bpdiscord-uytw.3` (C)
  - `feat/mfl-new-box-office-split-bpdiscord-uytw.3` (D)
  - `feat/mfl-new-film-page-bpdiscord-uytw.3` (E)
  - `feat/mfl-new-box-office-flags-bpdiscord-uytw.3` (F)
- PR ≤ ~10 files / ~400 added lines; description ≤ ~200 words per template. Comments: none by default, never more than 2 consecutive non-JSDoc lines.
- Client: `letterboxd-*` tokens, `type-*` roles, jsx-a11y at `error`, reuse `DataTable`/`Spinner`, `MFLNew*` types, async `useEffect` per `hooks/useMflNewMember.ts`.
- Update `AGENTS.md` (schema notes, API map, migration list, schedule) in the PR that changes them.
- Tests: server `cd src/server && NODE_ENV=test yarn test <file>`; client `cd src/client && yarn test:lite <name>`; worker `uv run pytest <file>`.

## Review Focus

1. **A film missing from the cutoff day's chart** (it left theaters, or BOM skipped it) → it keeps its last cumulative gross, not 0. → D1 test.
2. **Derived box office above the official total** (estimate drift, finding 3) → film and member bars clamp, awards show 0 and not a negative, and the film is listed for admins. → D1 test, F1 test.
3. **A pre-season release with a matching title** (Spider-Man, Resident Evil) → 0 box-office points. → D1 test.
4. **A BOM page with no table yet, or a changed layout** → no page row is stored, the job gets an error entry, the other pages still store, and the next run retries. → B1 test, B2 test.
5. **No box-office data yet, a NULL `vulture_updated_on`, or an admin-set `score_cutoff`** → "This week" and the split are hidden (not shown as 0 / all-awards); the cutoff falls back to `captured_at` in ET; a manual cutoff wins. → D1 test, D2 test.

---

## PR A — schema (bpdiscord)

### Task A1: migration and Drizzle schema

**Files:**
- Create: `supabase/migrations/<timestamp>_mflv_box_office.sql` (write the file directly; `supabase migration new` hangs here)
- Modify: `src/server/db/schema.ts`, `AGENTS.md`
- Test: `src/server/__tests__/mflvBoxOfficeSchema.test.ts`

**Interfaces — Produces** (SQL, mirrored in Drizzle):
- `mflv_bom_pages`
  - Columns: `id bigserial PK`, `kind text CHECK IN ('daily','weekend')`, `page_key text NOT NULL` (`2026-11-29`, or `2026W48`: the Friday's year + `W` + its two-digit week of that year, Jan 1–7 = W01, as BOM numbers it (not ISO; Fri Jan 1 2027 = 2027W01); W48 = Nov 27–29), `url text NOT NULL`, `fetched_at timestamptz NOT NULL DEFAULT now()`, `content_hash text NOT NULL` (SHA-256 of the parsed chart; the HTML has per-request ids), `raw_path text NOT NULL`.
  - `UNIQUE (kind, page_key, content_hash)`.
- `mflv_bom_releases`
  - Columns: `release_id text PK` (`rl2490269697`), `title text NOT NULL`, `release_start date NOT NULL`.
  - Index on `title`.
- `mflv_box_office`
  - Columns: `release_id text REFERENCES mflv_bom_releases ON DELETE CASCADE`, `date date`, `gross_to_date bigint NOT NULL CHECK >= 0`, `is_estimate boolean NOT NULL`, `page_id bigint REFERENCES mflv_bom_pages ON DELETE SET NULL`.
  - `PK (release_id, date)`.
- `mflv_box_office_weekends`
  - Columns: `weekend_end date PK` (the Sunday), `release_id text NOT NULL REFERENCES mflv_bom_releases ON DELETE CASCADE`, `weekend_gross bigint NOT NULL`, `is_estimate boolean NOT NULL`, `page_id bigint REFERENCES mflv_bom_pages ON DELETE SET NULL`.
- `mflv_box_office_rules`
  - Columns: `id serial PK`, `kind text CHECK IN ('per_million','threshold','no1_weekend')`, `threshold_usd bigint` (`CHECK ((kind = 'threshold') = (threshold_usd IS NOT NULL))`), `points int NOT NULL`.
  - Seeded with the Global Constraints rows (10 rows).
- `mflv_box_office_overrides`
  - Columns: `film_slug text REFERENCES "MFLFilms"(film_slug) ON DELETE CASCADE`, `on_date date`, `gross_to_date bigint NOT NULL CHECK >= 0`, `reason text NOT NULL`, `created_by text NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
  - `PK (film_slug, on_date)`.
- `mflv_snapshots.score_cutoff date` (nullable).
- `"MFLFilms".bom_title text` (nullable) plus `CREATE UNIQUE INDEX mfl_films_bom_key ON "MFLFilms" (coalesce(bom_title, title))`.
- `mflv_jobs.kind` CHECK adds `'box_office'`; `CREATE UNIQUE INDEX mflv_jobs_one_running_box_office ON mflv_jobs ((true)) WHERE status = 'running' AND kind = 'box_office'`.
- RLS on for every new table, no policies.

- [ ] **Step 1: Write the failing test** `mflvBoxOfficeSchema.test.ts`. Run SQL through `db.execute`, `beforeEach(cleanDatabase)`, and extend `cleanDatabase` in `__tests__/setup.ts` to truncate the new tables:
  - `"seeds 10 box-office rules"`: `SELECT kind, threshold_usd, points FROM mflv_box_office_rules ORDER BY kind, threshold_usd` returns the Global Constraints values.
  - `"rejects a threshold rule without threshold_usd"`: insert `('threshold', NULL, 5)` → rejects with code `23514`.
  - `"allows one running box_office job beside a running snapshot job"`: insert running `vulture_snapshot` + running `box_office` → both succeed; a second running `box_office` → `23505`.
  - `"rejects two MFLFilms sharing a box-office key"`: film A `title='Ebenezer'`, film B `bom_title='Ebenezer'` → `23505`.
- [ ] **Step 2:** Run `NODE_ENV=test yarn test mflvBoxOfficeSchema`. Expected: FAIL (relation does not exist).
- [ ] **Step 3:** Write the migration and run `supabase db reset` (local). Mirror the schema in `schema.ts`. Before merge, check prod for duplicates: `SELECT coalesce(bom_title,title) k FROM "MFLFilms" GROUP BY 1 HAVING count(*)>1` → 0 rows.
- [ ] **Step 4:** Run the test. Expected: PASS. Run the full server suite. Expected: all pass.
- [ ] **Step 5:** Update AGENTS.md:
  - the `mflv_*` table notes: what each new table holds, that overrides are Studio-edited, and that `bom_title` works like `vulture_title`;
  - the migration list.
  - Commit and open PR A. **The migration must be applied before PR B merges** (Railway deploys on merge).

---

## PR B — Box Office Mojo ingest (moviemaestro)

### Task B1: page parsers

**Files:**
- Create: `app/mfl/bom_pages.py`, `tests/fixtures/bom_daily_2026-11-29.html`, `tests/fixtures/bom_weekend_2026W48.html` (fetched with the UA above, trimmed to `<table>` plus 3 rows)
- Test: `tests/test_bom_pages.py`

**Interfaces — Produces:**
- `class BomFormatError(ValueError)`
- `@dataclass(frozen=True) class DailyRow: release_id: str; title: str; gross_to_date: int; days: int; is_estimate: bool`
- `@dataclass(frozen=True) class WeekendTop: release_id: str; title: str; weekend_gross: int; is_estimate: bool`
- `parse_daily(html: str) -> list[DailyRow]`: returns `[]` when the page has no results table ("no data for this date").
- `parse_weekend_top(html: str) -> WeekendTop | None`: returns `None` with no table.
- Both raise `BomFormatError` when a table exists but a required header (`Release`, `To Date`, `Days`, `Estimated` / `Release`, `Gross`, `Estimated`) is missing. Columns are found by header text, not by position.

- [ ] **Step 1: Write failing tests:**
  - `test_parse_daily_reads_to_date_and_release`: the first row is `DailyRow("rl2490269697", "The Hunger Games: Sunrise on the Reaping", 231195915, 10, False)`.
  - `test_parse_daily_no_table_is_empty`: `parse_daily("<html><body>No data</body></html>") == []`.
  - `test_parse_daily_missing_header_raises`: the fixture with the `To Date` header renamed → `BomFormatError`.
  - `test_parse_weekend_top`: `WeekendTop("rl2490269697", "The Hunger Games: Sunrise on the Reaping", 56222186, False)`.
  - `test_title_entities_unescaped`: a row titled `Tom &amp; Jerry` → `"Tom & Jerry"`.
- [ ] **Step 2:** Run `uv run pytest tests/test_bom_pages.py`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement with `html.parser` from the stdlib (no new dependency): read `<th>` texts, then `<td>` cells; the release id comes from `href="/release/(rl\d+)`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit.

### Task B2: the job and the endpoint

**Files:**
- Create: `app/mfl/box_office_job.py`
- Modify: `app/main.py` (`POST /mfl/box-office`, the same shape as `/mfl/vulture-snapshot`), `AGENTS.md`
- Test: `tests/test_box_office_job.py` (use `tests/fakes.py` the way `test_snapshot_job.py` does)

**Interfaces:**
- Consumes: B1 parsers; A1 tables.
- Produces:
  - `MFL_SEASON_START = date(2026, 10, 2)`
  - `pages_to_fetch(today_et: date, fetched: set[tuple[str, str]]) -> list[tuple[str, str]]`: returns `(kind, page_key)` pairs.
    - Every daily date from `MFL_SEASON_START` to `today_et − 1` that is not in `fetched`, plus the last 7 such dates always.
    - Every weekend whose Sunday is in that range and not fetched, plus the last 2 always.
    - Daily pages before weekend pages (a weekend's release row comes from a daily page), each oldest first; capped at 120.
  - `async def run(supabase, job_id, *, http=None) -> None`: phase `box_office`, counters `pages`, `unchanged`, `rows`.
- Per page:
  1. Fetch, then compute `sha256` of the body.
  2. If the `(kind, page_key, hash)` row exists → `unchanged`, no writes.
  3. Else parse. `[]` / `None` → skip with no page row (so the page is retried). A parse error → `state.add_error("box_office", page_key, msg)`, continue.
  4. Else upload gzip to `mflv-raw` at `bom/<kind>/<page_key>/<hash>.html.gz` and insert the `mflv_bom_pages` row.
  5. Upsert `mflv_bom_releases` (`release_start = date − days + 1` for daily rows; a weekend row upserts only `title` for an id already known, and is skipped for an unknown id).
  6. Upsert `mflv_box_office` / `mflv_box_office_weekends` with `page_id`.
- Check cancellation before each page. Sleep 1 s between fetches (injectable for tests). An HTTP non-200 → error entry, continue.

- [ ] **Step 1: Write failing tests:**
  - `test_pages_to_fetch_backfills_then_refreshes`: today 2026-10-12 with nothing fetched → daily 10-02..10-11 and weekends `2026W40` (Oct 2–4), `2026W41` (Oct 9–11). With all of them fetched → daily 10-05..10-11 (the last 7) and both weekends (the last 2).
  - `test_daily_page_stores_raw_page_releases_and_facts`.
  - `test_unchanged_page_writes_nothing`.
  - `test_empty_page_is_skipped_and_retried`: no `mflv_bom_pages` row.
  - `test_format_error_records_job_error_and_continues`: the second page still stores.
  - `test_cancel_stops_before_next_page`.
- [ ] **Step 2:** Run `uv run pytest tests/test_box_office_job.py`. Expected: FAIL.
- [ ] **Step 3:** Implement. `today_et` comes from `datetime.now(ZoneInfo("America/New_York")).date()`.
- [ ] **Step 4:** Run the full `uv run pytest`. Expected: all pass. Update AGENTS.md (new endpoint, tables written, retry and raw-path rules). Commit and open PR B. Merge only after PR A's migration is applied.

---

## PR C — schedule and admin trigger (bpdiscord)

### Task C1: `box_office` job kind

**Files:**
- Modify:
  - `src/server/controllers/mflNewJobsController.ts`
  - `src/server/controllers/jobHelpers.ts` (worker path union)
  - `src/server/routes/mflNewRoutes.ts`
  - `vercel.json`
  - `src/client/types.ts` (`MflvJobKind`)
  - `src/client/components/MflNew/MflNewAdminPanel.tsx`
  - `AGENTS.md`
- Test: `src/server/__tests__/mflNewJobsController.test.ts`, `src/server/__tests__/mflNewRoutes.test.ts`, `src/client/__tests__/mflNewAdminPanel.test.tsx`

**Interfaces — Produces:**
- `MflvJobKind = "vulture_snapshot" | "box_office"`.
- `WORKER_PATHS: Record<MflvJobKind, string>` = `{ vulture_snapshot: "/mfl/vulture-snapshot", box_office: "/mfl/box-office" }`.
- `dbLatestMflvJobs()` returns a row per kind.
- `POST /internal/schedule/box-office` (same `verifyCronSecret` and 200-on-running behaviour).
- The 409 message becomes `"Another <kind> job is already running"`.
- `vercel.json` schedule `box-office`: `"0 16 * * *"` (UTC; 11:00 ET, after BOM posts the previous day).
- Panel: a second button "Fetch box office" and a "Last run" line per kind. The two kinds run independently.

- [ ] **Step 1: Write failing tests:**
  - `"starts box_office on /mfl/box-office"`: the worker mock receives that path.
  - `"a running snapshot job does not block box_office"`.
  - `"latest jobs returns both kinds"`.
  - Route test: `"/internal/schedule/box-office"` is in the route list behind `verifyCronSecret`.
  - Panel test: `"Fetch box office triggers box_office"` and `"shows a last-run line per kind"`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the server and client suites. Expected: PASS. Update AGENTS.md (API map, schedule). Commit and open PR C. After deploy, trigger "Fetch box office" once and check that its counters show `pages` ≈ 75 on the backfill.

---

## PR D — box-office split and "This week" (bpdiscord)

### Task D1: derivation module

**Files:**
- Create: `src/server/controllers/mflvBoxOffice.ts`
- Test: `src/server/__tests__/mflvBoxOffice.test.ts`

**Interfaces — Produces:**
- `MFL_SEASON_START = "2026-10-02"`.
- `scoreCutoff(s: { scoreCutoff: string | null; vultureUpdatedOn: string | null; capturedAt: Date }): string` (ISO date).
- `interface BoxOfficeRule { kind: "per_million" | "threshold" | "no1_weekend"; thresholdUsd: number | null; points: number }`.
- `boxOfficePoints(gross: number, no1Weekends: number, rules: BoxOfficeRule[]): number` (pure).
- `interface FilmBoxOffice { filmSlug: string; matchTitle: string /* coalesce(vulture_title, title) */; gross: number; no1Weekends: number; points: number }`.
- `dbBoxOfficeAt(date: string): Promise<Map<string /* matchTitle */, FilmBoxOffice>>`:
  - one SQL statement for the films' gross (DISTINCT ON over facts ∪ overrides at `<= date`, matched as in Decisions, `release_start >= MFL_SEASON_START`) and the No. 1 counts;
  - rules loaded once per call.
  - Films with no box-office row are absent from the map.
- `dbBoxOfficeThrough(): Promise<string | null>`: `max(date)` of `mflv_box_office`.
- `splitOfficial(official: number | null, boxOffice: number): { boxOffice: number; awards: number | null; overshoot: number }`:
  - `boxOffice = official === null ? boxOffice : min(boxOffice, official)`;
  - `awards = official === null ? null : official − that`;
  - `overshoot = max(0, boxOffice − (official ?? Infinity))`.

- [ ] **Step 1: Write failing tests** (seed via a new `__tests__/helpers/bomSeed.ts`: `seedRelease`, `seedDaily`, `seedWeekendTop`, `seedOverride`):
  - `"boxOfficePoints matches Vulture for Hunger Games"`: `boxOfficePoints(231_195_915, 2, rules) === 401`; `(17_670_000, 0) === 17`; `(24_999_999, 0) === 24`; `(25_000_000, 0) === 35`.
  - `"scoreCutoff defaults to the Sunday before the update day"`: updated `2026-12-04` → `2026-11-29`; updated `2026-11-30` (a Monday) → `2026-11-29`; updated `2026-11-29` (a Sunday) → `2026-11-22`.
  - `"scoreCutoff falls back to captured_at in New York"`: `vultureUpdatedOn: null`, `capturedAt 2026-12-01T03:00:00Z` (Nov 30 in ET) → `2026-11-29`.
  - `"a manual score_cutoff wins"`.
  - `"gross carries forward when the film is missing from the cutoff day"` (Review Focus 1).
  - `"an override beats the fact on its date and later facts beat the override"`.
  - `"a pre-season release with the same title scores nothing"` (Review Focus 3): `release_start 2026-07-31` → absent from the map.
  - `"bom_title maps a differently spelt release"`: `Ebenezer` → `Ebenezer: A Christmas Carol`.
  - `"No. 1 weekends count only through the date"`.
  - `"splitOfficial clamps and reports overshoot"` (Review Focus 2): `(55, 57)` → `{ boxOffice: 55, awards: 0, overshoot: 2 }`; `(276, 136)` → `{ 136, 140, 0 }`; `(null, 12)` → `{ 12, null, 0 }`.
- [ ] **Step 2:** Run `NODE_ENV=test yarn test mflvBoxOffice`. Expected: FAIL.
- [ ] **Step 3:** Implement. `scoreCutoff` uses `Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" })` for the ET date.
- [ ] **Step 4:** Run the test. Expected: PASS. Commit.

### Task D2: standings carry the split and "This week"

**Files:**
- Modify:
  - `src/server/controllers/mflNewController.ts`
  - `src/client/types.ts`
  - `src/client/components/DataTable/columns.tsx`
  - `src/client/components/MflNew/MflNewPage.tsx`
  - `AGENTS.md`
- Test: `src/server/__tests__/mflNewController.test.ts`, `src/client/__tests__/mflNewPage.test.tsx`

**Interfaces — Produces:**
- `LeagueStandings.snapshot` gains `scoreCutoff: string`.
- `LeagueStandings` gains `boxOfficeThrough: string | null`.
- Each row gains `boxOffice: number | null`, `awards: number | null`, `thisWeek: number | null`. All three are `null` when `boxOfficeThrough` is null.
  - Member `boxOffice = min(Σ over roster films of boxOfficePoints at cutoff, officialTotal)`; `awards = officialTotal − boxOffice`.
  - `thisWeek = Σ (points at boxOfficeThrough − points at cutoff)` over roster films.
  - The film set comes from `mflv_players.films` joined on `matchTitle`.

- [ ] **Step 1: Write failing tests:**
  - Server:
    - `"rows carry box office, awards and this week"`: a two-film roster where film X has gross $30M at the cutoff and $40M now, film Y has no box office, and the score is 100 → `{ boxOffice: 40, awards: 60, thisWeek: 10 }` (`30 + 10 = 40` at cutoff; `40 + 10 = 50` now).
    - `"member box office never exceeds the official total"`.
    - `"split is null before any box office"` (Review Focus 5).
    - `"snapshot carries the score cutoff"`.
  - Client:
    - The subline reads `Vulture update Dec 4 · scored through Nov 29 · box office through Dec 6`.
    - "This week" renders `+10` and `—` for 0 or null.
    - A split bar per row with `role="img"` and `aria-label="40 box office, 60 awards"`, its widths in proportion.
    - With `boxOfficeThrough: null` there is no "This week" column, no bar, and the subline has no box-office part.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. The bar is two `<span>`s inside a fixed-width track, using `letterboxd-accent` (box office, green) and `letterboxd-warning` (awards, gold); if the contrast test rejects a pairing, add a token. Columns: `#, Δ, Member, Official, This week, Split`.
- [ ] **Step 4:** Run the server and client suites. Expected: PASS. Update AGENTS.md (standings fields). Commit and open PR D.

---

## PR E — film page and roster split (bpdiscord)

### Task E1: `GET /films/:filmSlug` and per-film split on `/members`

**Files:**
- Create: `src/server/controllers/mflNewFilmsController.ts`
- Modify: `src/server/controllers/mflNewMembersController.ts`, `src/server/routes/mflNewRoutes.ts`, `AGENTS.md`
- Test: `src/server/__tests__/mflNewFilmsController.test.ts`, `src/server/__tests__/mflNewMembersController.test.ts`, `src/server/__tests__/mflNewRoutes.test.ts`

**Interfaces — Produces:**
- `GET /films/:filmSlug` (public, `mflNewLimiter`, `validateFilmSlug` from `middleware/validation.ts`) returns `{ data: FilmDetail }`. It is 404 for a slug not in `MFLFilms` and 200 for a catalogue film nobody owns (`official: null`, `owners: []`).
- `interface FilmDetail`:
  - `filmSlug`, `title`, `vultureTitle` (`coalesce(vulture_title, title)`), `price`, `releaseDate`;
  - `snapshot: { id; vultureUpdatedOn; scoreCutoff } | null`;
  - `official: number | null`;
  - `boxOffice: { atCutoff: { gross; no1Weekends; points } | null; now: { gross; no1Weekends; points; through } | null }`;
  - `split: { boxOffice: number; awards: number | null } | null`;
  - `thisWeek: number | null`;
  - `owners: { playerId; displayName }[]` (league members owning it, name asc).
- `MemberRoster.films[]` gains `boxOffice: number | null`, `awards: number | null`, `thisWeek: number | null` (`splitOfficial` per film; all null before any box office).

- [ ] **Step 1: Write failing tests:**
  - `"returns the film with split, this week and league owners"`.
  - `"404 for an unknown slug"`.
  - `"an unowned catalogue film has null official and no owners"`.
  - `"a film with no box office has null boxOffice blocks and split equal to awards = official"`.
  - Members: `"roster films carry their split and this week"`.
  - Route: `/films/:filmSlug` is public and validated.
- [ ] **Step 2–4:** Fail → implement, reusing `dbLatestCompleteSnapshot`, `scoreCutoff`, `dbBoxOfficeAt`, `splitOfficial` → pass. Update AGENTS.md. Commit.

### Task E2: `/mfl-new/film/:filmSlug` page, roster columns, link repoint

**Files:**
- Create: `src/client/hooks/useMflNewFilm.ts`, `src/client/components/MflNew/MflNewFilmPage.tsx`
- Modify: `src/client/services/api.ts`, `src/client/types.ts` (`MFLNewFilmDetail`; `MFLNewMemberFilm` split fields), `src/client/App.tsx`, `src/client/components/routeTitles.ts` (`["/mfl-new/film/:filmSlug", "MFL film"]`), `src/client/components/DataTable/columns.tsx`
- Test: `src/client/__tests__/mflNewFilmPage.test.tsx`, `src/client/__tests__/useMflNewFilm.test.ts`, `src/client/__tests__/mflNewMemberPage.test.tsx`

**Interfaces:**
- `useMflNewFilm(filmSlug)` has the same shape as `useMflNewMember`. A slug failing `FILM_SLUG_PATTERN` (`/^[A-Za-z0-9._-]{1,200}$/`) gets "Film not found." with no request; a 404 gets "Film not found."
- Page:
  - an h1 title, then `Official 401 · Box office 401 · Awards 0 · This week +12`;
  - a box-office block: `Through Nov 29: $231.2M · 2 No. 1 weekends · 401 pts` and `Now (through Dec 6): $240.9M · 2 No. 1 weekends · 413 pts`;
  - "Owned by" member links to `/mfl-new/member/:playerId`;
  - a back link to `/mfl-new`.
- Roster columns become `Film, Price, Points, Box office, Awards, This week`. The Film link points to **`/mfl-new/film/:filmSlug`** (this closes `bpdiscord-uytw.7`).

- [ ] **Step 1: Write failing tests:**
  - The page renders the figures above.
  - Owners link to member pages.
  - "No box office yet" when both blocks are null.
  - The hook's invalid slug sends no request.
  - The roster film link `href` is `/mfl-new/film/sinners`.
  - The roster shows `—` for a null split.
- [ ] **Step 2–4:** Fail → implement → `yarn test:lite` all pass. Commit, open PR E with `Closes bpdiscord-uytw.7` in the commit trailer, and `bd close bpdiscord-uytw.7` after the merge.

---

## PR F — admin box-office flags (bpdiscord)

### Task F1: unmatched films and overshoot list

**Files:**
- Modify: `src/server/controllers/mflNewMembersController.ts` (beside `dbUnmappedTitles`), `src/server/routes/mflNewRoutes.ts`, `src/client/services/api.ts`, `src/client/components/MflNew/MflNewAdminPanel.tsx`, `AGENTS.md`
- Test: `src/server/__tests__/mflNewMembersController.test.ts`, `src/client/__tests__/mflNewAdminPanel.test.tsx`

**Interfaces — Produces:**
- `GET /admin/box-office-flags` (admin) returns `{ data: { unmatched: string[]; overshoot: { title: string; official: number; boxOffice: number }[] } }`.
  - `unmatched` = `MFLFilms` titles with `release_date <= scoreCutoff(latest)` and no box-office match, sorted.
  - `overshoot` = films whose derived points at the cutoff exceed their official points, sorted by gap desc.

- [ ] **Step 1: Write failing tests:**
  - Server: `"lists released films with no BOM match"`; `"lists films whose box office exceeds official"` (Review Focus 2: Primetime-like 57 > 55); `"empty before the first capture"`.
  - Panel:
    - `"2 released films have no box office: A, B"`.
    - `"Primetime: box office 57 > official 55"`, with the hint `Fix in Studio: set bom_title, or add a mflv_box_office_overrides row.`
    - Nothing renders for empty lists.
- [ ] **Step 2–4:** Fail → implement (fetch alongside `getMflNewUnmappedTitles` in the same effect) → pass. Update AGENTS.md. Commit, open PR F. After merge, close `bpdiscord-uytw.3`.

---

## Stopping points

- **After A–C:** "Fetch box office" backfills Oct 2 onward. Its counters show in the admin panel. `/mfl-new` looks unchanged.
- **After D:** standings show "This week" and a box-office/awards bar per member. Each bar's total equals the member's official score.
- **After E:** a roster film opens `/mfl-new/film/:slug`. The Hunger Games shows Official 401 = Box office 401 + Awards 0 at the Nov 29 cutoff.
- **After F:** admins see films with no box-office match and films whose box office exceeds Vulture's number, with the Studio fix for each.
