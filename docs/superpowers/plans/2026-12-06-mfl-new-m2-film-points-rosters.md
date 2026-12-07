# MFL-new Milestone 2 — per-film solve, title mapping, roster view, movement — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Solve each snapshot's per-film official points, map Vulture titles to `MFLFilms`, show each member's roster with per-film points, and show rank movement vs. the previous snapshot at `/mfl-new`.

**Architecture:** Four PRs. **PR A** (bpdiscord) adds the schema (`last_seen_at`, solve columns, `mflv_snapshot_film_points`, `MFLFilms.vulture_title`), orders snapshots by `last_seen_at`, and adds movement to standings; stopping point: a `Δ` column at `/mfl-new`, `—` until a second snapshot. **PR B** (moviemaestro) fixes duplicate handling (`bpdiscord-b3u7`) and solves per-film points on every run, including the existing snapshot on its next duplicate fetch. **PR C** (bpdiscord) adds the member-roster and unmapped-titles endpoints. **PR D** (bpdiscord) adds the roster page, links standings names to it, and lists unmapped titles in the admin panel; stopping point. PR A's migration must be applied before PR B deploys.

**Tech Stack:** Express 4 + Drizzle + Vitest (server), React 19 + Vite + Vitest (client), FastAPI + supabase-py + numpy + pytest (worker), Supabase Postgres.

**Spec:** `docs/superpowers/specs/2026-12-03-mfl-new-design.md` (milestone 2; "Key findings" 1, "Derivations", "Identity"). Issues: `bpdiscord-uytw.2`, `bpdiscord-b3u7`.

## Decisions this plan makes (spec is silent or deferred them)

- **Solved points live per snapshot** in `mflv_snapshot_film_points`, keyed by Vulture title, not in the spec's `mflv_film_points`. That table holds the box-office/awards split by date, which needs M3's box office; it will read these rows as its `official` basis.
- **Undetermined films store `points = NULL`.** Films that are never owned, or only ever owned together, cannot be separated (spec finding 1). The minimum-norm `lstsq` value for them is arbitrary, so it is not shown.
- **Revert handling uses `last_seen_at`**, not a second row per content: `content_hash` stays unique, a duplicate fetch bumps `last_seen_at`, and every "latest"/"previous" read orders by it. A→B→A then shows A, with movement against B.
- **Title mapping is exact.** On 2026-12-06, 215 of 221 Vulture titles equal `MFLFilms.title`; 1 is a retitle (`The Adventures of Cliff Booth` → `The Further Misadventures of Cliff Booth`); 5 have no `MFLFilms` row. Films match on `coalesce(vulture_title, title)`, so `vulture_title` is set only for the retitle and future misses, in Supabase Studio, like every `MFLFilms` edit. Unmapped titles are listed for admins, never dropped.

## Global Constraints

- League: `btrim(league_name) = 'bigpicdiscord'` (`MFL_LEAGUE_NAME`), exact case.
- Reads use only `load_status = 'complete'` snapshots; "latest" = max `last_seen_at`; for movement, "previous" = the newest earlier one whose league `(player, score)` rows differ.
- Solve: rows with ≥1 film only; least squares; reject if any row's `|Ax − b| > 0.5`; points are integers (`round`).
- Rank: competition rank by score within the league (`rank() OVER (ORDER BY score DESC)`), per snapshot. Movement = previous rank − current rank; `null` when there is no previous snapshot or the player was not in the league in it.
- Old `/mfl` behaviour unchanged. `MFLFilms` gains only the additive `vulture_title` column.
- New tables prefixed `mflv_`, RLS on, no policies. SQL lands as `supabase/migrations/*.sql`; Drizzle schema mirrors it.
- Branches: `feat/mfl-new-film-points-schema-bpdiscord-uytw.2` (A), `feat/mfl-film-solve-bpdiscord-uytw.2` (B, moviemaestro), `feat/mfl-new-members-api-bpdiscord-uytw.2` (C), `feat/mfl-new-roster-page-bpdiscord-uytw.2` (D). Each branches from `main` after the previous PR merges — never stack (moviemaestro #12 was stranded that way).
- PR ≤ ~10 files / ~400 added lines; description ≤ ~200 words per `.github/pull_request_template.md`.
- Client: `letterboxd-*` tokens, `type-*` roles, jsx-a11y at `error`, reuse `DataTable`/`Spinner`/`Card`/`Notification`; types prefixed `MFLNew*`; async `useEffect` per `src/client/hooks/useMflNewStandings.ts`.
- Comments: none by default; never more than 2 consecutive non-JSDoc lines.
- Update `AGENTS.md` (schema notes, API map, migration list) in the PR that changes them.

## Review Focus

1. **Films that cannot be separated** (never owned, or always co-owned) → `points` NULL, shown as `—`; the roster total still equals the player's official score. → Task B2 test, Task C1 test.
2. **Feed is inconsistent mid-update** (a residual > 0.5) → no film points written, `solve_error` set, job still completes with an error entry; standings unaffected; roster page says per-film points are unavailable. → Task B3 test, Task D1 test.
3. **Vulture title with no `MFLFilms` match** (new film, retitle) → roster row shows the Vulture title unlinked with no price; the title appears in the admin unmapped list. → Task C1 test, Task C2 test.
4. **Feed reverts A→B→A, or the hub date updates after the content** → latest is A with movement vs. B; the snapshot's `vulture_updated_on` moves to the later hub date. → Task B1 test, Task A2 test.
5. **Unknown or non-league player id** (`/members/999`, `/members/abc`) → 404 for an id not in the latest snapshot, 400 for a non-integer. Non-league players in the snapshot are viewable. → Task C1 test.

---

## PR A — schema, `last_seen_at` ordering, movement (bpdiscord)

### Task A1: migration and Drizzle schema

**Files:**
- Create: `supabase/migrations/<timestamp>_mflv_film_points.sql` (`supabase migration new mflv_film_points`)
- Modify: `src/server/db/schema.ts` (`mflvSnapshots`, `mflFilms`, new `mflvSnapshotFilmPoints` + type)
- Modify: `src/server/__tests__/setup.ts` (delete `mflvSnapshotFilmPoints` before `mflvSnapshots`)
- Modify: `AGENTS.md` (mflv schema notes; migration list)

**Interfaces:**
- Produces: columns `mflv_snapshots.last_seen_at timestamptz NOT NULL`, `solved_at timestamptz NULL`, `solve_error text NULL`; table `mflv_snapshot_film_points (snapshot_id bigint REFERENCES mflv_snapshots(id) ON DELETE CASCADE, vulture_title text NOT NULL, points integer NULL, PRIMARY KEY (snapshot_id, vulture_title))`; column `"MFLFilms".vulture_title text NULL` with unique index `mfl_films_vulture_key (coalesce(vulture_title, title))`; partial index `mflv_snapshot_players_bigpicdiscord (snapshot_id) WHERE btrim(league_name) = 'bigpicdiscord'`. Drizzle: `mflvSnapshotFilmPoints`, `MflvSnapshotFilmPoint`, `mflvSnapshots.lastSeenAt/solvedAt/solveError`, `mflFilms.vultureTitle`.

- [ ] **Step 1:** Write the migration: add `last_seen_at` nullable, `UPDATE … SET last_seen_at = captured_at`, then `SET NOT NULL` + `DEFAULT now()`; replace index `mflv_snapshots_complete_captured` with `mflv_snapshots_complete_last_seen (last_seen_at DESC) WHERE load_status = 'complete'`; add `solved_at`, `solve_error`; create `mflv_snapshot_film_points` with RLS enabled; add nullable `vulture_title` with the unique `coalesce` index; add the partial league index.
- [ ] **Step 2:** Mirror in `schema.ts`; update `cleanDatabase`.
- [ ] **Step 3:** Run `supabase db reset && cd src/server && yarn test`. Expected: all pass.
- [ ] **Step 4:** Update `AGENTS.md`; commit `feat(mfl-new): film points schema, last_seen_at, vulture_title (bpdiscord-uytw.2)`.

### Task A2: standings ordered by `last_seen_at`, with movement

**Files:**
- Modify: `src/server/controllers/mflNewController.ts`
- Test: `src/server/__tests__/mflNewController.test.ts`

**Interfaces:**
- Consumes: A1 columns.
- Produces: `dbLatestCompleteSnapshot(): Promise<MflvSnapshot | undefined>` (newest `last_seen_at`); `LeagueStandings.rows[i].movement: number | null`.

- [ ] **Step 1: Write the failing tests**

```ts
it("orders snapshots by last_seen_at, so a reverted feed is latest", async () => {
  // A captured t0, B captured t1, A.last_seen_at = t2
  expect((await dbGetLeagueStandings()).snapshot?.id).toBe(snapshotA);
});
it("movement is previous rank minus current rank", async () => {
  // prev: Ada 1, Bo 2 · latest: Bo 1, Ada 2
  expect(rows.map((r) => [r.displayName, r.movement])).toEqual([["Bo", 1], ["Ada", -1]]);
});
it("movement is null with one snapshot, and for a player new to the league", …);
```

- [ ] **Step 2:** Run `yarn test mflNewController`. Expected: FAIL.
- [ ] **Step 3:** Implement: fetch the two latest complete snapshots; rank both with the existing league query (extract it as `leagueRanks(snapshotId): Promise<Map<number, {rank, displayName, score}>>`); join by `player_id`.
- [ ] **Step 4:** Run tests. Expected: PASS. Commit `feat(mfl-new): rank movement vs previous snapshot (bpdiscord-uytw.2)`.

### Task A3: `Δ` column

**Files:**
- Modify: `src/client/types.ts` (`MFLNewStandingsRow.movement: number | null`), `src/client/components/DataTable/columns.tsx`
- Test: `src/client/__tests__/mflNewPage.test.tsx`

- [ ] **Step 1: Write the failing test**: rows with movement `2`, `-1`, `0`, `null` render `▲2`, `▼1`, `—`, `—`; the `▲2` cell has accessible name `up 2`, `▼1` → `down 1`.
- [ ] **Step 2:** Run `yarn test:lite mflNewPage`. Expected: FAIL.
- [ ] **Step 3:** Add a `movement` column between `#` and `Member`: `customLabel` renders `Δ` `aria-hidden` plus `sr-only` "Rank change"; cell uses `aria-label`; colour `text-letterboxd-success` / `text-letterboxd-error`, `—` in `text-letterboxd-text-muted`; `customSort` via `compareNullable`.
- [ ] **Step 4:** Run tests. Expected: PASS. Commit; open PR A. **Approve the migration job after merge, before PR B deploys.**

---

## PR B — duplicate handling + per-film solve (moviemaestro)

### Task B1: duplicate fetch bumps `last_seen_at` and the hub date (`bpdiscord-b3u7`)

**Files:**
- Modify: `app/mfl/snapshot_job.py` (`_store`, `run`)
- Test: `tests/test_snapshot_job.py`

**Interfaces:**
- Produces: `_store(...) -> tuple[StoreOutcome, int]` — the snapshot id for both outcomes. New snapshots insert `last_seen_at = captured_at`.

- [ ] **Step 1: Write the failing tests**: `test_duplicate_bumps_last_seen_at` (existing complete row → `last_seen_at` = new `captured_at`, returns its id); `test_duplicate_moves_vulture_updated_on_forward` (stored `2026-12-03`, fetched `2026-12-04` → `2026-12-04`; fetched `None` or earlier → unchanged).
- [ ] **Step 2:** Run `uv run pytest tests/test_snapshot_job.py -q`. Expected: FAIL.
- [ ] **Step 3:** Implement in the duplicate branch of `_store`: one update on `mflv_snapshots` by id.
- [ ] **Step 4:** Run tests. Expected: PASS. Commit `fix(mfl): duplicate fetch refreshes last_seen_at and hub date (bpdiscord-b3u7)`.

### Task B2: solver

**Files:**
- Create: `app/mfl/film_solve.py`
- Modify: `pyproject.toml`, `uv.lock` (`numpy>=2`)
- Test: `tests/test_film_solve.py`

**Interfaces:**
- Produces:

```python
class SolveRejected(Exception): ...   # message names the max residual

def solve_film_points(rows: Sequence[FeedRow]) -> dict[str, int | None]:
    """Vulture title -> official points; None where the title cannot be separated."""
```

- [ ] **Step 1: Write the failing tests**

```python
def test_exact_integers():          # A=10, B=5 from rosters {A}:10, {A,B}:15 → {"A": 10, "B": 5}
def test_always_coowned_is_none():  # {A,B}:15 only → {"A": None, "B": None}
def test_rows_without_films_ignored():
def test_inconsistent_rejected():   # {A}:10, {A}:11 → raises SolveRejected
```

- [ ] **Step 2:** Run `uv run pytest tests/test_film_solve.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. Columns = sorted distinct titles; `A` dense float64, `b` = scores.

```python
x, *_ = np.linalg.lstsq(A, b, rcond=None)
if np.abs(A @ x - b).max() > 0.5: raise SolveRejected(...)
_, s, vt = np.linalg.svd(A, full_matrices=False)
null = vt[s <= s.max() * max(A.shape) * np.finfo(float).eps]
determined = np.linalg.norm(null, axis=0) < 1e-9   # all True when null is empty
```

- [ ] **Step 4:** Run tests. Expected: PASS. Commit `feat(mfl): solve per-film official points (bpdiscord-uytw.2)`.

### Task B3: solve inside the snapshot job

**Files:**
- Modify: `app/mfl/snapshot_job.py`, `AGENTS.md`
- Test: `tests/test_snapshot_job.py`

**Interfaces:**
- Consumes: B1 `_store` id, B2 `solve_film_points`, `SolveRejected`.
- Produces: `_ensure_solved(supabase, snapshot_id: int, rows: Sequence[FeedRow], state: JobState) -> None` — no-op when the snapshot has `solved_at` or `solve_error`; otherwise writes `mflv_snapshot_film_points` in `BATCH_SIZE` chunks and sets `solved_at`, or on `SolveRejected` sets `solve_error` and calls `state.add_error("solve", f"snapshot {snapshot_id}", exc)`.

- [ ] **Step 1: Write the failing tests**: `test_stored_snapshot_is_solved`; `test_duplicate_of_unsolved_snapshot_is_solved` (the production snapshot from M1); `test_solved_snapshot_not_resolved`; `test_rejected_solve_sets_solve_error_and_completes`.
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Call `_ensure_solved` from `run` after `_store` for both outcomes, via `asyncio.to_thread`; add a `solved` counter to progress.
- [ ] **Step 4:** Run `uv run pytest -q`. Expected: all pass. Update `AGENTS.md`; commit; open PR B. After deploy, one capture (admin or hourly) solves snapshot 1.

---

## PR C — member and unmapped-title endpoints (bpdiscord)

### Task C1: `GET /members/:playerId`

**Files:**
- Create: `src/server/controllers/mflNewMembersController.ts`
- Modify: `src/server/routes/mflNewRoutes.ts`, `src/server/__tests__/mflNewRoutes.test.ts`, `AGENTS.md`
- Test: `src/server/__tests__/mflNewMembersController.test.ts`

**Interfaces:**
- Consumes: A2 `dbLatestCompleteSnapshot`.
- Produces: `dbGetMember(playerId: number): Promise<MemberRoster | null>`; route `GET /members/:playerId` (public, `mflNewLimiter`, `validateIntParam("playerId")`) → `{ data: MemberRoster }`, 404 when null.

```ts
export interface MemberRoster {
  playerId: number;
  displayName: string;
  leagueName: string | null;
  snapshot: { id: number; vultureUpdatedOn: string | null };
  officialTotal: number;
  pointsAvailable: boolean;          // snapshot solved_at set
  films: Array<{ vultureTitle: string; filmSlug: string | null; price: number | null; points: number | null }>;
}
```

- [ ] **Step 1: Write the failing tests**: mapped film carries slug + price; unmapped title has `filmSlug: null`, `price: null`; undetermined film `points: null`; unsolved snapshot → `pointsAvailable: false`, every `points: null`; films ordered points desc, nulls last, then title; unknown id → `null`; non-league player in the snapshot → returned. Route test: `GET /members/:playerId` is listed with the limiter and int validator.
- [ ] **Step 2:** Run `yarn test mflNewMembers mflNewRoutes`. Expected: FAIL.
- [ ] **Step 3:** Implement: player's row in the latest snapshot joined to `mflv_players.films`; `unnest(films)` left-joined to `mflv_snapshot_film_points` and to `"MFLFilms"` on `coalesce(vulture_title, title)`.
- [ ] **Step 4:** Run tests. Expected: PASS. Commit.

### Task C2: `GET /admin/unmapped-titles`

**Files:**
- Modify: `src/server/controllers/mflNewMembersController.ts`, `src/server/routes/mflNewRoutes.ts`, `src/server/__tests__/mflNewRoutes.test.ts`, `AGENTS.md`
- Test: `src/server/__tests__/mflNewMembersController.test.ts`

**Interfaces:**
- Produces: `dbUnmappedTitles(): Promise<string[]>` — distinct titles across all players in the latest complete snapshot with no `"MFLFilms"` match on `coalesce(vulture_title, title)`, sorted; route `GET /admin/unmapped-titles` (`authenticateToken`, `authorizeAdmin`) → `{ data: string[] }`.

- [ ] **Step 1: Write the failing tests**: returns only unmatched titles, sorted; `[]` before any snapshot. Route test: admin-only, auth before admin.
- [ ] **Step 2–4:** Fail → implement → pass. Commit; open PR C.

---

## PR D — roster page, standings links, unmapped list (bpdiscord)

### Task D1: `/mfl-new/member/:playerId`

**Files:**
- Create: `src/client/hooks/useMflNewMember.ts`, `src/client/components/MflNew/MflNewMemberPage.tsx`
- Modify: `src/client/services/api.ts`, `src/client/types.ts` (`MFLNewMemberRoster`), `src/client/App.tsx`, `src/client/components/routeTitles.ts` (title = display name is not known at route time → `"MFL member"`), `src/client/components/DataTable/columns.tsx` (Member cell links to the page; new `mflNewRosterColumns`)
- Test: `src/client/__tests__/mflNewMemberPage.test.tsx`

**Interfaces:**
- Consumes: C1 `MemberRoster` (client copy `MFLNewMemberRoster`).
- Produces: `useMflNewMember(playerId: string)` → `{ data, loading, error }`, same shape and abort handling as `useMflNewStandings`.

- [ ] **Step 1: Write the failing tests**: heading = display name; subline `Official total 1,455 · Vulture update Dec 4`; mapped film links to `/mfl/film/:filmSlug`, unmapped shows plain title; `points: null` renders `—`; `pointsAvailable: false` shows "Per-film points aren't available for this update." above the table; 404 error renders the hook's message; standings Member cell links to `/mfl-new/member/:playerId`.
- [ ] **Step 2:** Run `yarn test:lite mflNewMemberPage mflNewPage`. Expected: FAIL.
- [ ] **Step 3:** Implement with `DataTable` (`Film`, `Price`, `Points`, sortable, initial sort points desc), `Spinner`, back link to `/mfl-new`.
- [ ] **Step 4:** Run tests. Expected: PASS. Commit.

### Task D2: unmapped titles in the admin panel

**Files:**
- Modify: `src/client/components/MflNew/MflNewAdminPanel.tsx`, `src/client/services/api.ts`
- Test: `src/client/__tests__/mflNewAdminPanel.test.tsx`

- [ ] **Step 1: Write the failing test**: with `["NAZA", "Terrestrial"]` the panel shows "2 Vulture titles have no MFLFilms match: NAZA, Terrestrial"; with `[]` it shows nothing; reloads after a job completes.
- [ ] **Step 2–4:** Fail → fetch alongside the latest-jobs load → pass. Commit; open PR D; update `AGENTS.md` if any route description changed.

---

## Stopping points

- **After PR A:** `/mfl-new` shows a `Δ` column of `—`.
- **After PR B deploys:** the next capture solves the existing snapshot; the first new Vulture update fills `Δ`.
- **After PR D:** clicking a member opens their roster with per-film points that sum to their official total (except `—` rows, whose combined value is the remainder).
