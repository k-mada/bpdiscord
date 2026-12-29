# Agent Instructions

Source of truth for anyone, human or agent, working on this repo. `CLAUDE.md` imports this file, so every tool reads the same rules. It records what the code does not say: the reasons, the traps, the workflow. For parameters, response shapes and rate limits, read the route and controller files.

Two more committed docs (re-included from the otherwise-ignored `.claude/`):

- `.claude/security.md` — authorization, mutation safety, input validation, client token handling.
- `.claude/unit-tests.md` — test layout, the shared fetch-hook factory, helper rules.

Anything else under `.claude/` is local-only. Do not rely on it in docs or tooling.

# Code style

- ES modules only. Destructure imports where you can.
- **Async in `useEffect`**: a named inner function (not an IIFE), an `AbortController` made in the effect, abort unconditionally in cleanup, ignore `AbortError` in the catch. Canonical shape: `src/client/hooks/useCompatibilityExtremes.ts`. Add an optional `signal?: AbortSignal` to `apiService` methods as you touch them; do not retrofit all at once.
- **`useReducer`** when two or more booleans are mutually exclusive phases (`loading`/`saving`/`deleting`), one handler calls three or more setters, or a component holds more than six `useState`. Model phases as one discriminated union; derive computable values during render. Worked example: `components/MovieFantasyLeague/myPicksReducer.ts`, tested in `__tests__/mflMyPicksReducer.test.ts`. Adding a state or data-fetching library is a repo-wide decision with its own issue.
- **Colour** comes from `letterboxd-*` tokens, never raw Tailwind palette classes. `src/client/__tests__/palette.contrast.test.ts` gates every token pairing; a raw colour escapes it. ESLint `no-restricted-syntax` enforces this at `error`, no exemptions. A new colour needs a new token.
- **Typography** comes from `type-*` role classes (`src/client/THEME.md`), never raw `text-*`/`font-*` sizes or weights. A decorative glyph gets a named `@utility` (e.g. `.icon-glyph`) that `@apply`s a token — **never** an arbitrary value like `text-[10px]`, which only slips past the regex. `tailwind-ban/no-raw-typography` at `error`. Sole exception: `components/ui/Button.tsx` (tailwind-merge primitive), suppressed per line.
- **Spacing**: `tailwind-ban/no-raw-spacing` stays at **`warn`** on purpose. Use a primitive (`pad-card`, `pad-control`, `gutter-*`, `section-gap`) when the spacing names a repeated role or a grid gutter. Do **not** rewrite `flex … gap-*` into `stack-*`/`cluster-*`. Leave incidental spacing raw. A warning is not a build failure.
- **Accessibility**: `eslint-plugin-jsx-a11y` runs every rule at **`error`** on every `**/*.tsx` in both workspaces, tests and e2e included; both configs take the block from the root `eslint.a11y.mjs`. If a rule cannot express a legitimate shape, widen its **options** for that file and keep `error` (example: `components/RatingDistributionHistogram.tsx`). Never downgrade a file.
- **Tooltip or popover, never both.** Tooltip: opens on hover and keyboard focus (gate on `:focus-visible`), closes on pointer-leave, blur or Esc, never pinned by click. Popover: opens and closes on activation or Esc, carries `aria-expanded`. For both (WCAG 1.4.13): the Esc listener goes on `document`; the visual gap is padding *inside* the panel wrapper and the panel is a DOM descendant of the trigger, so the pointer can reach it. Use `hooks/useDocumentEscape` for the Esc listener and `lib/isKeyboardFocus` for the focus gate. Inside a clipping scroll box, make the panel `position: fixed` from the trigger's rect (`MflNew/SplitBar.tsx`). Examples: `RatingDistributionHistogram.tsx` and `SplitBar.tsx`, proven by `src/client/e2e/histogram.spec.ts` and `splitbar.spec.ts` (jsdom has no `:focus-visible` or layout).
- **Comments**: default to none. Non-obvious WHY only. **Hard ceiling: 2 consecutive comment lines outside JSDoc.** JSDoc on exported APIs may be longer. Narrative goes in the PR or commit body. Scan the diff for 3+-line blocks before opening a PR.

# BPDiscord

Full-stack TypeScript app for Letterboxd rating data: React 19 + Vite client, Express server, Supabase Postgres and auth, Yarn workspaces. The Vite dev proxy fronts the API.

**Node 24**, pinned once in `.nvmrc`. CI reads it (`node-version-file`) and `engines` matches the Vercel runtime (24.x). Run locally on the same major: `Intl` output differs between majors, so a test can pass on one and fail on another.

## Architecture

- **Read path**: every client-facing endpoint is a DB query. No Letterboxd calls, no browser, no fallback scraping in a request.
- **Write path**: scraping runs in a separate Python worker, **moviemaestro** (Railway, `WORKER_URL=https://moviemaestro-production.up.railway.app`). Puppeteer in a Vercel function was too fragile, so the Node tier only orchestrates.
- **Exception**: `/api/actor-graph` is cache-through to TMDB. It writes on a miss, only to TMDB-backed tables, bounded per request.

Worker handoff (`controllers/jobHelpers.ts`):

1. Insert a `status='running'` row into `user_scrape_jobs` (per user) or `refresh_jobs` (admin bulk). A partial unique index makes it single-flight.
2. POST `{job_id, …}` to the worker with `Authorization: Bearer ${WORKER_SHARED_SECRET}` (10s timeout). Return `202 {job_id}`; the client polls the job row every 2s until `completed`/`failed`/`cancelled`.
3. The worker writes `Users`/`UserRatings`/`UserFilms`/`Films` with the service-role key and updates the job row.
4. **If the handoff fails, roll the row to `failed`** so the unique index releases and the next trigger works.

## Database — the traps

Columns live in `src/server/db/schema.ts`; the SQL migrations are the source of truth.

**Users**

- `Users.lbusername` is **lowercase-canonical**. The PK is case-sensitive, so the `lowercase_lbusername` `BEFORE INSERT` trigger folds every insert, including the worker's. `normalizeLbusername` mirrors it; read handlers lowercase `:username`. Never store or query mixed case.
- FKs to `Users.lbusername`: `UserFilms`, `UserRatings`, `MFLRosters` are `ON DELETE CASCADE` (deleting a profile deletes its films, ratings, rosters and picks); `app_users` is `SET NULL`. All four are `ON UPDATE CASCADE`, so a rename carries the children with it. `deleteUserCompletely` (`lib/deleteUser.ts`) removes both the profile and the login account.
- `Users.is_discord` (`NOT NULL`, default `true`) is the **Stats audience gate**: every Stats query filters `is_discord = true`. Any account-linked profile is `true`. Non-Discord profiles show in hater rankings, Compare and the film page's opt-in view; Movie Swap refuses them (400). UI marks them with `NonDiscordMark` (after the name, outside any link, never in an `<option>`).
- `UserFilms.rating` uses both `0` and `NULL` for unrated. "Rated" means `rating > 0`.

**Actor graph**

- `ag_actors`/`ag_films` carry `fully_fetched`/`cast_fully_fetched`. Lightweight inserts leave it `false`; only a full TMDB fetch sets `true`. **Never let a lightweight upsert clobber a richer row's flag back to `false`.**
- `ag_films.details_fetched` marks a full `/movie/{id}` fetch with runtime, `original_language` and `countries`. It is separate from `cast_fully_fetched` because older full fetches never stored those columns; the same no-clobber rule applies. Directors live in `ag_film_directors`, never `ag_actors`, so they stay out of actor search and paths. `ensureMovieWithCast` stores them on every TMDB fetch and treats a row as cached only when both flags are true, so an older cast-only film is refetched once on its next view (if that fails, the stored cast is served; batch callers pass `fallbackToCache: false` to retry and count it). `yarn enrich:films` does the same for every film members logged that year; moviemaestro's diary backfill runs it (`--yes`, no prompt) after every real run, so it rarely needs running by hand. `ag_films.us_limited_date`/`us_wide_date`/`us_digital_date` hold the earliest US release of TMDB types 2, 3 and 4: facts only, and a consumer applies its own rule. Only `enrich:films` writes them, through `/movie/{id}/release_dates`, so the actor graph never pays for them; lightweight upserts and `ensureMovieWithCast` never touch them. It checks every logged film of the year once, then again after 20 hours while the film is open: until 180 days past its latest US date, or with none, past the end of its release year. A date TMDB stops listing keeps its stored value. TMDB ids that answer 404 (merged or deleted on TMDB) go in `tmdb_missing_movies` and are skipped on later runs; `--retry-missing` retries them. Batch scripts raise the TMDB timeout to 20s (`setTmdbTimeout`; the request path keeps 5s), and `withTmdbRetry` retries timeouts and dropped connections as well as 429/5xx. The DB client turns prepared statements off (`db/index.ts`): Supabase's transaction pooler does not support them, and with them on about two thirds of enrich transactions returned their rows and never committed. `--retry-missing` also clears a resolved film from `tmdb_missing_movies`. `Target DB:` names the pooler user, because the shared pooler host is the same for every project in a region.
- The path-finder BFS needs `idx_ag_acted_in_movie_actor` `(movie_tmdb_id, actor_tmdb_id)`; search needs the `pg_trgm` GIN indexes.
- Error handling diverges on purpose: graph helpers throw and handlers route through `classifyError`; `dataController`/`eventDataController` use the `dbOperation` result type. Do not unify.
- In-process coalescing dedupes same-id ingestion per instance; cross-instance races fall through to `ON CONFLICT DO UPDATE`. Harmless. Concurrent fetches that share rows must lock in one order or Postgres deadlocks them: `ag_actors`, then `ag_films`, then edges, each multi-row upsert sorted by id (`byId`).

**Diary (Wrapped)**

- `user_diary_entries`: one row per Letterboxd diary viewing, keyed by Letterboxd's `viewing_id`, written by moviemaestro's local diary backfill (Letterboxd blocks Railway's IP for HTML). It holds only viewing facts: `watched_on`, the rating **as logged** (not `UserFilms.rating`, which is current), `rewatch`, `has_review`. Film facts come from `Films` and `ag_films`, the like from `UserFilms.liked`. `rating` is NULL when unrated, never `0`. FKs to `Users` cascade like `UserFilms`; no FK to `Films`.
- `user_diary_syncs`: one row per member and year, `complete` / `failed` / `suspect_empty`. Only a `complete` scrape may delete a member's missing entries for that year.
- `upsert_film_and_merge_duplicates` rewrites diary slugs with `UserFilms`; `get_missing_films*` include diary slugs.
- `Films.tmdb_id` is a stored generated column: the TMDB movie id parsed from `tmdb_link`, NULL for `/tv/` links and placeholders. Join on it, never re-parse the link.
- **Wrapped** (`/wrapped-2026`) reads a committed static file, not the API. `yarn wrapped:generate --year 2026` runs every metric (`src/server/wrapped/`) in one READ ONLY transaction against whatever `DATABASE_URL` points at, fills director photos from TMDB (directors are not in `ag_actors`), checks the shape (`assertWrapped`, `src/shared/wrapped.ts`), records the thresholds it applied (`WRAPPED_RULES`) in the file's `rules`, and writes `src/client/data/wrapped2026.json` with sorted keys, so a rerun on unchanged data gives an empty diff. Group numbers only: no member names or lbusernames in the file. The page is React components rendered once to static HTML (`renderToStaticMarkup`), so the browser gets no React: `src/server/wrapped/page/render.tsx` renders the page shell and `page/slides.tsx` (shared pieces in `parts.tsx`, the reel art in `Reel.tsx`, the focusable month chart in `MonthColumns.tsx`), inlines `wrapped.css`, `wrapped.js` and `end.webp` from the same folder, and writes `src/client/public/wrapped-2026/index.html`; `yarn wrapped:render` redoes only that step. `renderWrapped` calls each slide body once, in page order, before the single render: that numbers the sighting stamps and collects the heatmap notes, and a stamp knows it is the last when it renders. So call `ctx.sightings` from a slide's own body, never from a child component. Wrapped keeps its own palette in `wrapped.css`, separate from the site's `letterboxd-*` tokens. Opening weekends take the US opening from `ag_films` (the earlier of the limited and wide date, else digital), never from `MFLFilms`. Page copy that states a threshold reads it from `w.rules`, never a literal, and the heatmap colour bins are the quintiles of members per day. Edit the components or renderer, never the output; `wrappedRender.test.ts` fails when the committed page and JSON disagree. Every word that is copy for one year (slide titles, day and heatmap notes, the thank-you films, the Odyssey sightings, the actor exclusion) is an **edition**, `src/server/wrapped/editions/<year>.tsx` (markup in copy is JSX, so every string is escaped), registered in `wrapped/edition.ts`; the slides, parts and `page/kit.ts` stay year-neutral, so a new year is a new edition, not a fork; its route still needs adding by hand in `vercel.json`, `WRAPPED_PATH` in `src/client/vite.config.js` and `embeds/wrappedEmbed.ts`. An edition's `rules` merge over `WRAPPED_RULES` at generate time. A list that no longer holds the sighting film loses its stamp and the rest renumber. The stamps are hidden for now by the 2026 edition's `css`; empty it to show them. The page script reads its data from the `#wrapped-data` JSON element, so `wrapped.js` is plain JS that ESLint checks. `vercel.json` routes `/wrapped-2026` to the file, after the bot route so Discord still gets the embed card. Vite serves `public/` files only by exact path, so a plugin in `src/client/vite.config.js` rewrites the same paths in dev and preview.

**MFL (`/api/mfl`)**

- `MFLFilms` is the season catalogue. **No write endpoint**: it is loaded through Supabase Studio CSV import, so the `mfl_films_price_non_negative` CHECK is the only guard on `price`. No FK to `Films` (a film may not be scraped yet). No season key; rollover is a manual truncate. Vulture titles match on `coalesce(vulture_title, title)` (unique); set `vulture_title` in Studio only where Vulture spells a film differently. `bom_title` works the same way for Box Office Mojo (`coalesce(bom_title, title)`, unique), and `award_title` for Wikipedia award results (`lower(coalesce(award_title, title))`, unique, case-insensitive).
- `MFLRosters`: many per user, cap **10** enforced in `dbCreateRoster` under a per-user `pg_advisory_xact_lock`. At most one `is_official` per user (partial unique index); `setOfficialRoster` clears then sets in one transaction.
- `MFLUserPicks` keyed `(roster_id, film_slug)`. `roster_id` cascades; `film_slug` → `MFLFilms` is **`ON DELETE RESTRICT`**, so fixing a mistyped slug cannot wipe rosters. No `lbusername` column; ownership goes through `MFLRosters`.
- `MFLScoringMetrics.award_date` is required when `is_event_dated` by a `NOT VALID` CHECK: old undated rows stay, but any update to one must supply a date.
- `MFLScoringTally`: a film may hold one metric more than once (two nominees in one category), so `(film_slug, metric_id)` is not unique and each row scores. The admin UI notes a repeat but does not block it. `points_awarded = 0` is valid, so validate types, not truthiness.
- Roster routes resolve identity from the JWT and return **404** for an unowned `:rosterId` so ids cannot be probed. Writes under `/mfl/admin/*` need editor or admin (`authorizeEditor`).

**`mflv_*` (`/mfl-new`, scored from Vulture's leaderboard feed)** — written only by the worker (service role); RLS on, no policies.

- `mflv_snapshots`: one row per distinct feed body (unique `content_hash`); raw body gzipped in private bucket `mflv-raw`. **Reads must filter `load_status = 'complete'`.** A retry deletes a leftover `loading` snapshot first. A repeat fetch bumps `last_seen_at`, and "latest" orders by it, so an A→B→A revert shows A. `solved_at` / `solve_error` record the per-film solve.
- `mflv_snapshot_film_points`: solved points per `(snapshot_id, vulture_title)`; `points` NULL where the rosters cannot separate a film.
- `mflv_players`: surrogate identity, matched by the worker (name + film set, then name, then film set), never keyed on the name. Old spellings in `mflv_player_aliases`. `first_seen`/`last_seen` FKs do **not** cascade: the worker deletes its new players before deleting a `loading` snapshot.
- `mflv_snapshot_players`: league membership is `btrim(league_name) = 'bigpicdiscord'`, case-sensitive. The partial index `mflv_snapshot_players_bigpicdiscord` applies only when queries write that predicate as a literal, not a bind parameter.
- `mflv_jobs`: one running job each of `vulture_snapshot`, `box_office` and `awards` (separate partial unique indexes). `started_by` is nullable for scheduled runs. `kind = vulture_wayback` is reserved and unused.
- `mflv_snapshots.score_cutoff`: the box-office date an update scored through. NULL means the default, the Sunday before `vulture_updated_on`; set it in Studio when Vulture used another day.
- Box Office Mojo facts: `mflv_bom_pages` (one row per distinct page body, raw gzipped in `mflv-raw`), `mflv_bom_releases`, `mflv_box_office` (cumulative domestic gross per release per day), `mflv_box_office_weekends` (the No. 1 release per weekend, keyed on its Sunday). Box-office points are derived at read time, so nothing stores them.
- `mflv_box_office_rules`: seeded scoring rules (per million, thresholds, No. 1 weekend). `mflv_box_office_overrides`: a hand-set cumulative gross per film and date, edited in Studio; it wins over a BOM figure on the same date. `cleanDatabase` leaves the rules alone.
- Awards: `mflv_award_events` (one row per `(season, name, kind)`, `kind` `nominations` or `winners`) and `mflv_award_categories` (points per Vulture label; label `'*'` is the event's catch-all; `wiki_categories` holds Studio aliases) come from Vulture's hub calendar. The worker **only inserts** them, so a Studio fix is never overwritten. `mflv_award_results` holds one row per nominee: the worker replaces its own `source = 'wikipedia'` rows per event, and `source = 'manual'` rows are added in Studio for events it cannot parse. `mflv_award_suppressions` hides one Wikipedia row by `(event, category, nominee_text)`; it never hides a manual row (delete those in Studio). Award points are derived at read time.

## API — the non-obvious parts

Routes: `src/server/routes/`, mounted in `src/server/server.ts`.

- `/api/auth/me` returns the account plus its linked `lbusername` (null if unclaimed). The client reads it through `useAuth()` (`AuthProvider`), the single owner of token and current user.
- `/api/films/:filmSlug`: stats are Discord-scoped unless `?includeNonDiscord=true`, but **existence is not**: 404 only when the slug is in neither `Films` nor `UserFilms`.
- `/api/stats`: the `:year?` filter scopes only release-year sections (deviations, top films). The histogram and headline count stay all-time (there is no watch date). The bare query has **no** `Films` join, so it still counts films with no `Films` row. `rating-deviation` needs 20 ratings (10 per year), higher than top films, because it is a raw extremum with no Bayesian damping. `most-watched` passes `limit: null` for no `LIMIT`; `undefined` means the default 25.
- `/api/actor-graph` is public despite writing: writes are bounded (top-15 cast), the source is public TMDB, and per-IP limits cap abuse. 503 without `TMDB_READ_API_TOKEN`.
- `/api/admin/users` (admin): lists accounts and unclaimed profiles as a `kind`-tagged union. `POST /profiles` is `INSERT … DO NOTHING`, so an existing row is a 409 and a Discord member is never flipped to non-Discord. Changing a profile's username **deletes and recreates** it, because the `ON UPDATE CASCADE` rename would carry the old person's films across. To delete a profile, the UI must use `DELETE /profiles/:lbusername`; `DELETE /by-lbusername/:lbusername` also deletes the login account.
- `/api/events` is the reference for a mixed public/admin router: middleware **per route**, not `router.use`.
- `/api/mfl-new` (beside `/api/mfl` until cutover):
  - `GET /standings` (public) reads the latest **complete** snapshot; `snapshot: null` before the first. `movement` compares with the newest earlier snapshot whose league `(player, score)` rows differ, so a feed change outside the league does not reset it. Box-office split (`controllers/mflvBoxOffice.ts`, derived per request): `snapshot.scoreCutoff`, `boxOfficeThrough`, and per row `boxOffice` (points at the cutoff, clamped to the official total), `awards` (the rest), `thisWeek` (points gained since the cutoff), and `currentTotal` / `currentRank` / `currentBoxOffice` (official plus this week; ties share a rank). All are null until box office (a BOM fact or an override) reaches the cutoff. Every row carries both numbers; the page's "As of / Including this week" control only picks which it shows and ranks by, and hides rank change (an official update-to-update move) in the current view. An override always scores, even for a pre-season film.
  - `GET /members/:playerId` (public): the player's roster in the latest complete snapshot, any league. Each title carries its `MFLFilms` slug and price (null when unmapped) and solved `points` (null when the solve cannot separate it); `pointsAvailable` is false until the worker solves the snapshot. 404 when absent; 400 on a non-integer id. Powers `/mfl-new/member/:playerId`, linked from the standings. Each film also carries `boxOffice`, `awards` and `thisWeek` (null until box office reaches the cutoff).
  - `GET /films/:filmSlug` (public): one `MFLFilms` film with its latest official points, box office at the cutoff and now, the split, `thisWeek` and its league owners. 404 for a slug not in `MFLFilms`; a film nobody owns has `official: null` and no split. Powers `/mfl-new/film/:filmSlug`, linked from roster films. `FILM_SLUG_PATTERN` lives in `src/shared/utilities.ts`.
  - `GET /admin/unmapped-titles` (admin): owned titles in the latest complete snapshot with no `MFLFilms` match; fix each in Studio. The `/mfl-new/admin` page lists them; job triggers and status live there too, not on the standings.
  - `GET /admin/box-office-flags` (admin), as of the latest complete snapshot's cutoff: `unmatched` (`MFLFilms` released between `MFL_SEASON_START` and the cutoff with no BOM match or override; pre-season films never match) and `overshoot` (films whose box-office points exceed their solved official points, largest gap first). Fix each in Studio with `bom_title` or an override. `/mfl-new/admin` lists both.
  - `POST /internal/schedule/vulture-snapshot` and `/internal/schedule/box-office`: no JWT; `verifyCronSecret` (`middleware/cronAuth.ts`) checks `Bearer ${CRON_SECRET}` timing-safe, 401 if unset. An already-running job answers **200** `skipped: "already_running"` so the schedule run does not show as failed.
  - `/admin/jobs/*` (admin): start, read, cancel. `GET /admin/jobs` returns the latest row per kind. Start is 409 on a running job of the same kind (the two kinds run independently), but a row idle over `MFLV_STALE_RUNNING_MS` (30 min) is marked failed and the start retried once. Read and cancel are not owner-scoped, so an admin can clear a stuck scheduled job.
  - Vercel Schedules (`vercel.json` `schedules`, not `crons`): `vulture-snapshot` hourly; `box-office` daily at 16:00 UTC (11:00 EST), after BOM posts the previous day. **`CRON_SECRET` is required in production**: ≥ 16 chars, no trailing newline, takes effect only after a redeploy. Vercel does not verify the path, so the middleware is the only gate.

## Link-preview embeds

Chat unfurlers do not run JS. A `vercel.json` route matches bot user agents (exact-case tokens) and sends page paths to Express; people still get the SPA from the CDN.

- `routes/embedRoutes.ts` renders meta-only HTML. To give a page a card, add an entry to `embedPages` in `embeds/pages.ts`; no `vercel.json` change. A null or throwing resolver falls back to site defaults.
- **`Cache-Control: private, no-store` is load-bearing.** Bots and people share URLs; a CDN-cached bot page would serve a blank page to a person.
- An omitted `PageMeta` field emits no tag (an empty tag still renders in Discord). Image URLs are absolute, built from the request host.
- Server colours in `embeds/palette.ts` mirror the tokens; `__tests__/embedsRenderMetaHtml.test.ts` fails on drift.
- Film card PNG (`embeds/renderFilmCard.ts`, satori + resvg, dynamic import): fonts must be TTF/OTF; `src/server/assets/` ships via `includeFiles` in `vercel.json`, and `yarn start` (the `dist/` build) does not copy it. The `?v=` key changes with the numbers; any other `v` or a mixed-case slug 302s to the current one, so `v` cannot force renders. Posters only from `https://*.ltrbxd.com`, JPEG/PNG, 3s, 2 MB, else the logo.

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

Env templates: `src/server/.env.example`, `src/server/.env.smoke.example`, `src/client/.env.example`, `src/client/.env.smoke.example`.

**Local smoke mode is explicit opt-in**; file presence never switches it. One-time setup: `supabase start`, then `yarn setup:local` (writes the `.env.smoke` files and seeds fixtures plus admin `admin@local.test` / `dev-admin-pw`; flags `--email`, `--password`, `--no-fixtures`, `--force`).

- `src/server/.env.smoke` loads only when `SMOKE_LOCAL=1`; `src/client/.env.smoke` only with `--mode smoke`. The name avoids `.env.local`, which Vite always auto-loads.
- The server's `[env]` startup line says REMOTE or LOCAL.
- `WORKER_URL` is unset in smoke mode, so scrape and refresh endpoints return 500 "Worker not configured". The Stats "20+ ratings" section stays empty with 5 fake users.
- Smoke fixtures share the local DB with the test suite; see `.claude/unit-tests.md` before changing test parallelism or a `beforeEach`.

## Database migrations

- SQL files in `supabase/migrations/` are the source of truth. `src/server/db/schema.ts` (Drizzle) is for types and queries only; `drizzle-kit push`/`migrate` is not in the pipeline. A schema change without a migration file exists in no database.
- `20260502215921_remote_schema.sql` is a frozen `db pull` baseline, already marked applied on prod. **Never edit it**; change things in follow-up migrations.
- Local: `supabase start`, `supabase db reset`, `supabase migration new <name>`.
- Production: a push to `main` touching `supabase/migrations/**` runs `.github/workflows/migrations.yml`: `plan` (`supabase migration list --remote`), then a manual-approval `migrate` (`supabase db push --remote --yes`) on the `production` environment. CLI v3 needs `--yes` without a TTY; the approval is the confirmation. The CLI version is **pinned**; bump it deliberately. **The `production` environment must have required reviewers**, or the gate silently does nothing. Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`.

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

Then report the PR URL. If a hook or a failing gate blocks the push, say so: the work is not done.

## Keep this file in sync

Before opening a PR, check whether it changes anything stated here (stack versions, schema/FK/RLS, route topology, required env vars, conventions). If so, update AGENTS.md in the **same PR**.

# Agent workflow

Shell: `cp`/`mv`/`rm` may be aliased to `-i` and hang. Use `-f` (`cp -f`, `mv -f`, `rm -rf`). `ssh`/`scp` need `-o BatchMode=yes`, `apt-get` `-y`, `brew` `HOMEBREW_NO_AUTO_UPDATE=1`.

## Working rules

- **Measure before you recommend.** Record a baseline first (timings, bundle sizes, query plans), then benchmark each change against it. Recommend only what the numbers support, and say so when a measurement overturns a plan.
- **Size to the site.** A few dozen members. Take the simple solution; add statistical or architectural machinery only on request.
- **Prod data.** Count with `COUNT(*)` or an unbounded filter, never from a `LIMIT`ed "recent" query. Before a delete or bulk update, save the rows to a CSV outside the repo and report the counts before and after.
- **Processes.** Stop only what you started, by PID. Before starting a dev server, check whether one already holds the port.
- **Two repos.** A change that spans bpdiscord and moviemaestro gets a separate review of each repo's diff.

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
