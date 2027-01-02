# Agent Instructions

Source of truth for anyone, human or agent, working on this repo. `CLAUDE.md` imports this file, so every tool reads the same rules. It records what the code does not say: the reasons, the traps, the workflow. For parameters, response shapes and rate limits, read the route and controller files.

More committed docs (re-included from the otherwise-ignored `.claude/`). Read the one for an area before changing it:

- `.claude/security.md` — authorization, mutation safety, input validation, client token handling.
- `.claude/unit-tests.md` — test layout, the shared fetch-hook factory, helper rules.
- `.claude/wrapped.md` — Wrapped generation, rendering and editions.
- `.claude/tmdb-enrichment.md` — TMDB caching, `enrich:films`, release dates, retries.
- `.claude/mflv.md` — every `mflv_*` table.

Anything else under `.claude/` is local-only. Do not rely on it in docs or tooling.

# Code style

- ES modules only. Destructure imports where you can.
- **Fetching a resource**: use `hooks/useFetchResource.ts` (key, `fetch(signal)`, options). It aborts on key change and unmount, and its state carries its key, so no render shows another key's result. A `null` key skips the request. Write the effect by hand only for what it cannot express (polling, debounced search, parallel advisory loads).
- **Async in `useEffect`** (hand-written): a named inner function (not an IIFE), an `AbortController` made in the effect, abort unconditionally in cleanup, ignore `isAbortError` (`lib/apiError`) in the catch. Shape: `hooks/useFetchResource.ts`. Add an optional `signal?: AbortSignal` to `apiService` methods as you touch them; do not retrofit all at once.
- **Before adding a `useEffect`**, check each point. A value computable from props or state is computed in render (`useMemo` if costly), not stored by an effect. A response to a user action goes in the handler. The dependency array holds only what starts the external work, never data the effect only reads. A hand-written fetch passes the signal to `apiService` and sets `loading` false only if `!signal.aborted`. A page does not mount a hook for data it never reads, and a child does not fetch again what its parent holds: pass it down. `react-hooks/set-state-in-effect` (plugin v7) stays off: it flags the hand-written fetch shape above (29 hits).
- **`useReducer`** when two or more booleans are mutually exclusive phases (`loading`/`saving`/`deleting`), one handler calls three or more setters, or a component holds more than six `useState`. Model phases as one discriminated union; derive computable values during render. Worked example: `components/MovieFantasyLeague/myPicksReducer.ts`, tested in `__tests__/mflMyPicksReducer.test.ts`. Adding a state or data-fetching library is a repo-wide decision with its own issue.
- **Colour** comes from `letterboxd-*` tokens, never raw Tailwind palette classes. `src/client/__tests__/palette.contrast.test.ts` gates every token pairing; a raw colour escapes it. ESLint `no-restricted-syntax` enforces this at `error`, no exemptions. A new colour needs a new token.
- **Typography** comes from `type-*` role classes (`src/client/THEME.md`), never raw `text-*`/`font-*` sizes or weights. A decorative glyph gets a named `@utility` (e.g. `.icon-glyph`) that `@apply`s a token — **never** an arbitrary value like `text-[10px]`, which only slips past the regex. `tailwind-ban/no-raw-typography` at `error`. Sole exception: `components/ui/Button.tsx` (tailwind-merge primitive), suppressed per line.
- **Spacing**: `tailwind-ban/no-raw-spacing` stays at **`warn`** on purpose. Use a primitive (`pad-card`, `pad-control`, `gutter-*`, `section-gap`) when the spacing names a repeated role or a grid gutter. Do **not** rewrite `flex … gap-*` into `stack-*`/`cluster-*`. Leave incidental spacing raw. A warning is not a build failure.
- **Accessibility**: `eslint-plugin-jsx-a11y` runs every rule at **`error`** on every `**/*.tsx` in both workspaces, tests and e2e included; both configs take the block from the root `eslint.a11y.mjs`. If a rule cannot express a legitimate shape, widen its **options** for that file and keep `error` (example: `components/RatingDistributionHistogram.tsx`). Never downgrade a file.
- **Tooltip or popover, never both.** Tooltip: hover or `:focus-visible` opens it; pointer-leave, blur or Esc closes it; a click never pins it. Popover: activation or Esc toggles it, with `aria-expanded`. Both (WCAG 1.4.13): Esc on `document` (`hooks/useDocumentEscape`), focus gate `lib/isKeyboardFocus`, and the panel is a DOM descendant of the trigger with the gap as padding inside it, so the pointer can reach it. In a clipping scroll box, position the panel `fixed` from the trigger's rect. Examples: `RatingDistributionHistogram.tsx` and `MflNew/SplitBar.tsx`, proven by `e2e/histogram.spec.ts` and `splitbar.spec.ts` (jsdom has no `:focus-visible` or layout).
- **Comments**: default to none. Non-obvious WHY only. **Hard ceiling: 2 consecutive comment lines outside JSDoc.** JSDoc on exported APIs may be longer. Narrative goes in the PR or commit body. Scan the diff for 3+-line blocks before opening a PR.

# BPDiscord

Full-stack TypeScript app for Letterboxd rating data: React 19 + Vite client, Express server, Supabase Postgres and auth, Yarn workspaces. The Vite dev proxy fronts the API.

**Node 24**, pinned once in `.nvmrc`. CI reads it (`node-version-file`) and `engines` matches the Vercel runtime (24.x). Run locally on the same major: `Intl` output differs between majors, so a test can pass on one and fail on another.

## Architecture

- **Read path**: every client-facing endpoint is a DB query. No Letterboxd calls, no browser, no fallback scraping in a request.
- **Write path**: scraping runs in a separate Python worker, **moviemaestro** (Railway, `WORKER_URL=https://moviemaestro-production.up.railway.app`). Puppeteer in a Vercel function was too fragile, so the Node tier only orchestrates. A change that spans both repos gets a separate review of each diff.
- **Exception**: `/api/actor-graph` is cache-through to TMDB. A miss writes TMDB-backed tables only, bounded to the top-15 cast. It is public despite writing (public source, per-IP limits); 503 without `TMDB_READ_API_TOKEN`.

Worker handoff (`controllers/jobHelpers.ts`):

1. Insert a `status='running'` row into `user_scrape_jobs` (per user) or `refresh_jobs` (admin bulk). A partial unique index makes it single-flight.
2. POST `{job_id, …}` to the worker with `Authorization: Bearer ${WORKER_SHARED_SECRET}` (10s timeout). Return `202 {job_id}`; the client polls the job row every 2s until `completed`/`failed`/`cancelled`.
3. The worker writes `Users`/`UserRatings`/`UserFilms`/`Films` with the service-role key and updates the job row.
4. **If the handoff fails, roll the row to `failed`** so the unique index releases and the next trigger works.
5. A worker that exits mid-job (redeploy, OOM, `uvicorn --reload`) writes no terminal status. A `running` row idle past `STALE_RUNNING_MS` is failed on the next start (which then retries once) or poll. The threshold must stay above the worker's longest gap between writes: one item, the largest profile's user scrape plus block retries.

## Database — the traps

Columns live in `src/server/db/schema.ts`; the SQL migrations are the source of truth.

**Users**

- `Users.lbusername` is **lowercase-canonical**. The PK is case-sensitive, so the `lowercase_lbusername` `BEFORE INSERT` trigger folds every insert, including the worker's. `normalizeLbusername` mirrors it; read handlers lowercase `:username`. Never store or query mixed case.
- FKs to `Users.lbusername`: `UserFilms`, `UserRatings`, `MFLRosters` cascade on delete (a profile takes its films, ratings, rosters and picks with it); `app_users` is `SET NULL`. All four cascade on update, so a rename carries the children. `deleteUserCompletely` (`lib/deleteUser.ts`) removes the profile and the login account.
- `Users.is_discord` (`NOT NULL`, default `true`) is the **Stats audience gate**: every Stats query filters `is_discord = true`. Any account-linked profile is `true`. Non-Discord profiles show in hater rankings, Compare and the film page's opt-in view; Movie Swap refuses them (400). UI marks them with `NonDiscordMark` (after the name, outside any link, never in an `<option>`).
- `UserFilms.rating` uses both `0` and `NULL` for unrated. "Rated" means `rating > 0`.

**Actor graph**

- `ag_actors`/`ag_films` carry `fully_fetched`/`cast_fully_fetched`. Lightweight inserts leave it `false`; only a full TMDB fetch sets `true`. **Never let a lightweight upsert clobber a richer row's flag back to `false`.**
- `ag_films.details_fetched` marks a full `/movie/{id}` fetch (runtime, `original_language`, `countries`); the same no-clobber rule applies. Directors live in `ag_film_directors`, never `ag_actors`, so they stay out of actor search and paths. Only `yarn enrich:films` writes `ag_films.us_*_date`. Caching, recheck and retry rules: `.claude/tmdb-enrichment.md`.
- The DB client turns prepared statements off (`db/index.ts`): Supabase's transaction pooler does not support them, and with them on, transactions returned their rows and never committed.
- The path-finder BFS needs `idx_ag_acted_in_movie_actor` `(movie_tmdb_id, actor_tmdb_id)`; search needs the `pg_trgm` GIN indexes.
- Error handling diverges on purpose: graph helpers throw and handlers route through `classifyError`; `dataController`/`eventDataController` use the `dbOperation` result type. Do not unify.
- In-process coalescing dedupes same-id ingestion per instance; cross-instance races fall through to `ON CONFLICT DO UPDATE`. Harmless. Concurrent fetches that share rows must lock in one order or Postgres deadlocks them: `ag_actors`, then `ag_films`, then edges, each multi-row upsert sorted by id (`byId`).

**Diary (Wrapped)**

- `user_diary_entries`: one row per Letterboxd diary viewing, keyed by Letterboxd's `viewing_id`, written by moviemaestro's bulk refresh (`diary_sync`, current year plus the admin page's optional backfill year) and its diary backfill CLI, both on the local worker (Letterboxd blocks Railway's IP for HTML). It holds only viewing facts: `watched_on`, the rating **as logged** (not `UserFilms.rating`, which is current), `rewatch`, `has_review`. Film facts come from `Films` and `ag_films`, the like from `UserFilms.liked`. `rating` is NULL when unrated, never `0`. FKs to `Users` cascade like `UserFilms`; no FK to `Films`.
- `user_diary_syncs`: one row per member and year, `complete` / `failed` / `suspect_empty`. Only a `complete` scrape may delete a member's missing entries for that year. A failed re-run overwrites the status, so readers that need `complete` (the profile's `/api/film-users/:username/diary-pace`) drop the member until the next complete run.
- `upsert_film_and_merge_duplicates` rewrites diary slugs with `UserFilms`; `get_missing_films*` include diary slugs.
- `Films.tmdb_id` is a stored generated column: the TMDB movie id parsed from `tmdb_link`, NULL for `/tv/` links and placeholders. Join on it, never re-parse the link.
- **Wrapped** (`/wrapped-2026`) is a committed static page: `yarn wrapped:generate` writes the data in one READ ONLY transaction, `yarn wrapped:render` the HTML. Edit the components, renderer or edition, never the output (`wrappedRender.test.ts` fails when page and JSON disagree). No member names or lbusernames in the data. Read `.claude/wrapped.md` before changing it.

**MFL (`/api/mfl`)**

- `MFLFilms` is the season catalogue. **No write endpoint**: it is loaded through Supabase Studio CSV import, so the `mfl_films_price_non_negative` CHECK is the only guard on `price`. No FK to `Films` (a film may not be scraped yet). No season key; rollover is a manual truncate. External titles match on `coalesce(<source>_title, title)`, unique: `vulture_title` (Vulture), `bom_title` (Box Office Mojo), `award_title` (Wikipedia awards, compared lowercased). Set one in Studio only where that source spells a film differently.
- `MFLRosters`: many per user, cap **10** enforced in `dbCreateRoster` under a per-user `pg_advisory_xact_lock`. At most one `is_official` per user (partial unique index); `setOfficialRoster` clears then sets in one transaction.
- `MFLUserPicks` keyed `(roster_id, film_slug)`. `roster_id` cascades; `film_slug` → `MFLFilms` is **`ON DELETE RESTRICT`**, so fixing a mistyped slug cannot wipe rosters. No `lbusername` column; ownership goes through `MFLRosters`.
- `MFLScoringMetrics.award_date` is required when `is_event_dated` by a `NOT VALID` CHECK: old undated rows stay, but any update to one must supply a date.
- `MFLScoringTally`: a film may hold one metric more than once (two nominees in one category), so `(film_slug, metric_id)` is not unique and each row scores. The admin UI notes a repeat but does not block it. `points_awarded = 0` is valid, so validate types, not truthiness.
- Roster routes resolve identity from the JWT and return **404** for an unowned `:rosterId` so ids cannot be probed. Writes under `/mfl/admin/*` need editor or admin (`authorizeEditor`).

**`mflv_*` (`/mfl-new`, scored from Vulture's leaderboard feed)** — written only by the worker (service role); RLS on, no policies. Read `.claude/mflv.md` before changing a query or migration on them.

- **Reads must filter `mflv_snapshots.load_status = 'complete'`.**
- League membership is `btrim(league_name) = 'bigpicdiscord'`. Write it as a literal, never a bind parameter, or the partial index does not apply.
- The worker only inserts award events and categories, so a Studio fix is never overwritten. Box-office and award points are derived at read time; nothing stores them.

## API — the non-obvious parts

Routes: `src/server/routes/`, mounted in `src/server/server.ts`.

- `/api/auth/me` returns the account plus its linked `lbusername` (null if unclaimed). The client reads it through `useAuth()` (`AuthProvider`), the single owner of token and current user.
- `/api/films/:filmSlug`: stats are Discord-scoped unless `?includeNonDiscord=true`, but **existence is not**: 404 only when the slug is in neither `Films` nor `UserFilms`.
- `/api/stats`: the `:year?` filter scopes only release-year sections (deviations, top films). The histogram and headline count stay all-time (there is no watch date). The bare query has **no** `Films` join, so it still counts films with no `Films` row. `rating-deviation` needs 20 ratings (10 per year), higher than top films, because it is a raw extremum with no Bayesian damping. `most-watched` passes `limit: null` for no `LIMIT`; `undefined` means the default 25.
- `/api/admin/users` (admin): lists accounts and unclaimed profiles as a `kind`-tagged union. `POST /profiles` is `INSERT … DO NOTHING`, so an existing row is a 409 and a Discord member is never flipped to non-Discord. Changing a profile's username **deletes and recreates** it, because the `ON UPDATE CASCADE` rename would carry the old person's films across. To delete a profile, the UI must use `DELETE /profiles/:lbusername`; `DELETE /by-lbusername/:lbusername` also deletes the login account.
- `/api/events` is the reference for a mixed public/admin router: middleware **per route**, not `router.use`.
- `/api/mfl-new` (beside `/api/mfl` until cutover):
  - `/standings`, `/members/:playerId` and `/films/:filmSlug` are public (rate-limited); `/admin/*` is admin; `/internal/*` takes the cron secret.
  - Every read uses the latest **complete** snapshot. `/standings` `movement` compares with the newest earlier snapshot whose league `(player, score)` rows differ, so a feed change outside the league does not reset it.
  - The box-office split (`controllers/mflvBoxOffice.ts`) is derived per request and stays null until box office (a BOM fact or an override) reaches the cutoff. An override always scores, even for a pre-season film. Rows carry both the official and the current numbers; the page's "As of / Including this week" control only picks one, and hides rank change in the current view.
  - `/admin/unmapped-titles` and `/admin/box-office-flags` list what to fix in Studio (`vulture_title`, `bom_title` or an override); `/mfl-new/admin` shows them beside the job controls. Pre-season films never match BOM.
  - `/admin/jobs`: start is 409 on a running job of the same kind, but a stale row is failed and the start retried once (Worker handoff step 5; 30 min for `mflv_jobs`). Read and cancel are not owner-scoped, so an admin can clear a stuck scheduled job.
  - `/internal/schedule/*`: no JWT; `verifyCronSecret` checks `Bearer ${CRON_SECRET}` timing-safe, 401 if unset. A job already running answers **200** `skipped` so the schedule run does not show as failed. Vercel Schedules (`vercel.json` `schedules`, not `crons`) call them; `box-office` runs at 16:00 UTC, after BOM posts the previous day. **`CRON_SECRET` is required in production**: ≥ 16 chars, no trailing newline, live only after a redeploy. Vercel does not verify the path, so the middleware is the only gate.

## Link-preview embeds

Chat unfurlers do not run JS. A `vercel.json` route matches bot user agents (exact-case tokens) and sends page paths to Express; people still get the SPA from the CDN.

- `routes/embedRoutes.ts` renders meta-only HTML. To give a page a card, add an entry to `embedPages` in `embeds/pages.ts`; no `vercel.json` change. A null or throwing resolver falls back to site defaults.
- **`Cache-Control: private, no-store` is load-bearing.** Bots and people share URLs; a CDN-cached bot page would serve a blank page to a person.
- An omitted `PageMeta` field emits no tag (an empty tag still renders in Discord). Image URLs are absolute, built from the request host.
- Server colours in `embeds/palette.ts` mirror the tokens; `__tests__/embedsRenderMetaHtml.test.ts` fails on drift.
- Film card PNG (`embeds/renderFilmCard.ts`, satori + resvg, dynamic import): fonts must be TTF/OTF; `src/server/assets/` ships via `includeFiles` in `vercel.json`, and `yarn start` (the `dist/` build) does not copy it. Any `?v=` but the current one, or a mixed-case slug, 302s to the current URL, so `v` cannot force renders. Poster limits: `embeds/posterImage.ts`.

## Authentication

- **Role lives in `app_metadata.role` only.** `user_metadata` is user-writable, so a role there is a self-promotion hole. Read it only through `resolveRole` (`src/server/middleware/auth.ts`). Absent means `member`. `getUser(token)` revalidates each request, so role changes apply at once.
- An admin cannot change their own role (403): this prevents last-admin lockout. Admin self-delete is disabled in the UI because the cascade would kill the in-flight JWT. Editing one's own email returns `requiresReauth: true`.
- Client role checks are UX only. The real gates are `authorizeAdmin`/`authorizeEditor`. An admin-only page uses `<ProtectedRoute adminOnly>`: a non-admin gets "Page not found" and the page never mounts.
- **Password reset is client-direct.** The email link lands at `/reset-password#access_token=…&type=recovery`; the SDK makes an in-memory session (`persistSession: false`). After `updateUser({ password })`, **sign out the recovery session** before going to `/login`, so the link alone never grants a session. Needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- In the admin table, the unclaimed-lbusername datalist excludes only **account** rows; profile rows stay linkable (linking makes them Discord).

## Development

```bash
yarn install:all
yarn dev          # PROD Supabase, the normal workflow
yarn dev:local    # LOCAL Supabase smoke environment
yarn build
```

**Local smoke mode is explicit opt-in**; file presence never switches it. One-time setup: `supabase start`, then `yarn setup:local` (writes the `.env.smoke` files, seeds fixtures and admin `admin@local.test` / `dev-admin-pw`; flags in `scripts/setupLocalSmoke.ts`).

- `src/server/.env.smoke` loads only when `SMOKE_LOCAL=1`; `src/client/.env.smoke` only with `--mode smoke`. The name avoids `.env.local`, which Vite always auto-loads.
- The server's `[env]` startup line says REMOTE or LOCAL.
- `WORKER_URL` is unset in smoke mode, so scrape and refresh endpoints return 500 "Worker not configured". The Stats "20+ ratings" section stays empty with 5 fake users.
- Smoke fixtures share the local DB with the test suite; see `.claude/unit-tests.md` before changing test parallelism or a `beforeEach`.

## Database migrations

- SQL files in `supabase/migrations/` are the source of truth. `src/server/db/schema.ts` (Drizzle) is for types and queries only; `drizzle-kit push`/`migrate` is not in the pipeline. A schema change without a migration file exists in no database.
- `20260502215921_remote_schema.sql` is a frozen `db pull` baseline, already marked applied on prod. **Never edit it**; change things in follow-up migrations.
- Local: `supabase start`, `supabase db reset`, `supabase migration new <name>`.
- Production: a push to `main` touching `supabase/migrations/**` runs `.github/workflows/migrations.yml`: `plan`, then a manual-approval `migrate` on the `production` environment. `--yes` is there because CLI v3 needs it without a TTY; the approval is the confirmation. The CLI version is **pinned**; bump it deliberately. **The `production` environment must have required reviewers**, or the gate silently does nothing.

## Git workflow — never commit to main

**Every change reaches `main` through a PR from a feature branch. No exceptions**, not for tiny or docs-only changes.

1. Branch first: `git checkout -b <topic>` (kebab-case, include the beads id, e.g. `feat/scrape-removal-bpdiscord-5rn`).
2. Implement the issue, with tests, until the quality gates pass.
3. **Self-review, every issue, no exceptions:** first a simplification pass (reuse, simplification, efficiency, altitude), then a correctness review of the whole diff. In Claude Code: `/simplify`, then `/code-review`. Fix what they find (a bug fix gets a test that fails first), skip false positives, and re-run the quality gates.
4. Commit, `git push -u origin <branch>`, `gh pr create`, reference the beads issue. Say in the PR body what the self-review fixed and what it skipped.
5. Committed on `main` by mistake? Before pushing: `git branch <topic>`, `git reset --hard origin/main`, push the branch.

### Resolving PR conflicts

**Never use GitHub's web editor.** Merge locally:

```bash
git checkout <branch>
git merge origin/main   # resolve, commit
git push
```

`.beads/issues.jsonl` is a `bd` export with unstable line order. A clean filter sorts it and a merge driver unions it by record id. The driver runs only locally, so GitHub may still show a conflict; merge locally. Never hand-resolve it (that duplicates records); if forced, take either side and run `bd export --all -o .beads/issues.jsonl`.

One-time per clone. Git **silently skips** both when not configured:

```bash
git config merge.beads-jsonl.name "beads JSONL union merge"
git config merge.beads-jsonl.driver "node scripts/merge-beads-jsonl.mjs %O %A %B"
git config filter.beads-jsonl.clean "LC_ALL=C sort"
git config filter.beads-jsonl.smudge cat
```

`LC_ALL=C` is required for one canonical order on every machine. If `git diff` on a freshly written export is not empty, check `git check-attr filter -- .beads/issues.jsonl`.

### PR descriptions

**About 200 words maximum.** Follow `.github/pull_request_template.md`.

- Lead with what changed and why. Tables for anything enumerable.
- Include only what the diff cannot say: deviations, questionable decisions, findings.
- No process narration, no restating the diff. Long reasoning goes in the commit body.
- Self-contained: do not lean on other issues or PRs to explain. Cite one only for a real dependency (e.g. a PR that must merge first).

### PR size

**About 10 files or 400 added lines: stop and reconsider.** It is a prompt to think, not a hard rule. Check when planning (propose a split up front) and again when scope grows mid-branch. Split along seams that stand alone, e.g. an endpoint with tests first, the UI that calls it next.

### Verify a push before reporting it

A failed `git checkout main` can leave you branching from the wrong base.

```bash
git branch --show-current
gh pr diff <n> --name-only
```

Files you did not touch mean a wrong base: rebase onto `main` and `git push --force-with-lease`.

## Keep this file in sync

Before opening a PR, check whether it changes anything stated here (stack versions, schema/FK/RLS, route topology, required env vars, conventions). If so, update AGENTS.md in the **same PR**.

# Agent workflow

Shell: `cp`/`mv`/`rm` may be aliased to `-i` and hang. Use `-f` (`cp -f`, `mv -f`, `rm -rf`). `ssh`/`scp` need `-o BatchMode=yes`, `apt-get` `-y`, `brew` `HOMEBREW_NO_AUTO_UPDATE=1`.

## Working rules

- **Size to the site.** A few dozen members. Take the simple solution; add statistical or architectural machinery only on request.
- **Prod data.** Count with `COUNT(*)` or an unbounded filter, never from a `LIMIT`ed "recent" query. Before a delete or bulk update, save the rows to a CSV outside the repo and report the counts before and after.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

Use **bd (beads)** for ALL task tracking — not TodoWrite, TaskCreate or markdown TODOs. Run `bd prime` for the full command reference. Use `bd remember` for persistent knowledge, not MEMORY.md files.

```bash
bd ready                # available work
bd show <id>
bd update <id> --claim
bd close <id>
```

## Session Completion

Work is NOT complete until `git push` succeeds.

1. File issues for remaining work.
2. Run quality gates if code changed (tests, lint, build), and the self-review (Git workflow step 3).
3. Update issue status.
4. Push — mandatory:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. Clear stashes, prune remote branches.
6. Hand off context for the next session.

Never stop before pushing, never say "ready to push when you are". If the push fails, resolve and retry.
<!-- END BEADS INTEGRATION -->
