# Agent Instructions

Source of truth for anyone — human or agent — working on this repository. Deliberately tool-neutral: `CLAUDE.md` is a one-line import of this file, so Claude Code and every other agent read the same instructions.

# Other md files

Both are committed — `.gitignore` re-includes them out of an otherwise-ignored `.claude/`, so they ship with a clone and get reviewed like code.

- `.claude/security.md` — authorization, mutation safety, input validation, client token handling. Every rule maps to a real incident in this codebase.
- `.claude/unit-tests.md` — test file layout, the shared fetch-hook factory, and helper rules.

Anything else under `.claude/` (settings, hooks, worktrees) is local-only and must not be relied on in docs or tooling.

# Code style

- Use ES modules (import/export) syntax, not commonJS (require)
- Destructure imports when possible (e.g. import { foo } from 'bar')
- Async work inside `useEffect`: declare a named inner function and call it (not an IIFE). Pass `AbortSignal` from a controller created in the effect, abort unconditionally in the cleanup, and ignore `AbortError` in the catch. Named functions show in stack traces; AbortController cancels the actual request instead of just discarding the response. See `src/client/hooks/useCompatibilityExtremes.ts` for the canonical shape. Extend `apiService` methods with an optional `signal?: AbortSignal` parameter as you touch them — don't retrofit all at once.
- Component state: reach for `useReducer` when any of these holds — two or more booleans describe phases that cannot be true together (`loading` / `saving` / `deleting`), one event handler calls three or more setters, or a component holds more than six `useState`. Model the phases as one discriminated union, and derive anything computable from other state during render instead of storing it. Separate setters for coupled state drift apart: MyPicks once showed one roster's picks under another's name and let Save write them. `components/MovieFantasyLeague/myPicksReducer.ts` is the worked example, tested as a pure function in `__tests__/mflMyPicksReducer.test.ts`. A state or data-fetching library is a repo-wide decision with its own issue, not a side effect of one component's refactor.
- Colour comes from the `letterboxd-*` tokens, never a raw Tailwind palette class (`text-red-400`, `bg-slate-800`). Raw colours bypass `src/client/__tests__/palette.contrast.test.ts`, which reads the tokens and gates every pairing — a colour it cannot see is a colour nothing checks. Enforced at `error` by `no-restricted-syntax` in `src/client/eslint.config.mjs` across every `.ts`/`.tsx` file, with no exemptions. New surfaces or text colours need a token, and the contrast test picks them up automatically.
- Typography comes from the `type-*` role classes (`type-h1`, `type-body`, `type-caption`, … — see `src/client/THEME.md`), never a raw Tailwind `text-*`/`font-*` size or weight. Each role owns one canonical weight per size, so the roles keep the scale consistent instead of letting every call site pick its own. A decorative glyph that needs a size gets a named `@utility` (e.g. `.icon-glyph`, `.jar-glyph`) that `@apply`s the token — **never** an inline arbitrary value (`text-[10px]`), which only slips past the rule because the regex ignores arbitrary values. Enforced at `error` by `tailwind-ban/no-raw-typography` in `src/client/eslint.config.mjs` across every `.ts`/`.tsx`. The one exception is `components/ui/Button.tsx`, a tailwind-merge primitive that needs raw utilities so a caller's `className` can override them — suppressed per-line, not file-wide.
- Spacing has intent primitives (`pad-card`/`pad-control` for role padding, `gutter-*` for grid gaps, `section-gap`, and `stack-*`/`cluster-*` — see `src/client/THEME.md`), but `tailwind-ban/no-raw-spacing` deliberately stays at **`warn`**, not `error`. Spacing is not typography: a `text-*` always has a semantic role, whereas much raw spacing has no reusable intent, and a primitive for it would only alias a Tailwind number. Reach for a primitive when the spacing names a repeated **role** (`pad-control`, `pad-card`) or a real grid **gutter**. Do **not** rewrite explicit `flex … gap-*` layout into `stack-*`/`cluster-*` — the markup is clearer with the flow written out, and the codebase already favours it; those primitives exist but are not the goal. Leave incidental spacing (`mt-1`, an off-scale `gap-3`, a `p-0` reset) raw. The warning is a prompt to check for intent, so new raw spacing is allowed to land — don't treat a `no-raw-spacing` warning as a build failure.
- Accessibility lint (`eslint-plugin-jsx-a11y`) runs at **`error` across `**/*.tsx`** — every rule, every file, including tests and the e2e harness. There is no per-file promotion list: it enumerated what was protected rather than what wasn't, and an unmatched flat-config `files` pattern is silent, so a `git mv` dropped a file back to `warn` with nothing printed and a zero exit. If a rule genuinely cannot express a legitimate shape, widen its **options** for that file and keep the severity at `error` — `components/RatingDistributionHistogram.tsx` is the worked example. Never downgrade a file wholesale.
- Hover- or focus-revealed content is a **tooltip** or a **popover**, never both. A tooltip opens on hover and on *keyboard* focus, closes on pointer-leave, blur or Esc, and is never pinned by a click — gate the focus branch on `:focus-visible` so pointer-derived focus cannot latch it. A popover opens on activation, closes on activation again or Esc, and carries `aria-expanded`. WCAG 1.4.13 applies to both: Esc must dismiss without moving the pointer (a hovering user holds no focus, so that listener goes on `document`), and the pointer must be able to travel onto the panel — put the visual gap *inside* the panel wrapper as padding and make the panel a DOM descendant of its trigger, so neither geometry nor hit-testing interrupts the trip. `RatingDistributionHistogram.tsx` is the worked example; `src/client/e2e/histogram.spec.ts` is what proves it, because jsdom has no `:focus-visible` and no layout.
- Comments: default to none. When an inline comment is warranted (non-obvious WHY only — workaround, hidden constraint, surprising invariant), keep it to ≤2 lines. **Hard ceiling: no more than 2 consecutive comment lines outside JSDoc** — a 3+-line non-JSDoc comment block is a policy violation, trim it. JSDoc on exported APIs is fine at any reasonable length since IDEs surface it on hover. Multi-paragraph narrative explanations belong in the PR description or commit body, not in source — they bloat files and rot in place. Before opening a PR, scan the diff for comment blocks over two lines that restate the code and delete them.

# BPDiscord

Full-stack TypeScript app that analyzes Letterboxd rating data. React 19 + Vite client, Express + TypeScript server, Supabase Postgres, JWT auth via Supabase. Yarn workspaces. Vite dev proxy fronts the API.

Scraping is **not** in this Node process — it runs in a separate Python worker (**moviemaestro**, deployed on Railway). This server is a thin orchestrator that inserts a job row and POSTs to the worker.

## Scraping pipeline (moviemaestro worker)

All Letterboxd scraping is performed by moviemaestro (`WORKER_URL=https://moviemaestro.up.railway.app`). The Node server **does not** run Puppeteer, Cheerio, or any browser. A refresh works like:

1. Insert a row into `user_scrape_jobs` (per-user) or `refresh_jobs` (admin bulk) with `status='running'`. A partial unique index makes the insert single-flight.
2. POST `{job_id, ...}` to moviemaestro with `Authorization: Bearer ${WORKER_SHARED_SECRET}`. 10s fetch timeout.
3. Return `202 {job_id}` to the client; the client polls `GET /api/scrape-user/jobs/:id` (or `/api/admin/refresh-rankings/:id`) every 2s.
4. moviemaestro scrapes Letterboxd with `letterboxdpy`, writes to `Users` / `UserRatings` / `UserFilms` / `Films` directly using the Supabase service-role key, and updates the job row's `status` / `phase` / `progress` / `errors` as it progresses.
5. Terminal states (`completed` / `failed` / `cancelled`) stop the client's polling loop.

If the worker handoff fails (502, timeout, etc.), the controller rolls back the job row to `status='failed'` so the partial unique index releases and the next trigger can succeed.

**Why this architecture:** Puppeteer in a Vercel function is fragile (cold-start, memory, Chromium binary) and drove most of the server's complexity and prod failures. A long-lived Python worker runs scraping on hardware sized for it and keeps the Node tier a thin orchestrator.

**Worker handoff security**: `WORKER_SHARED_SECRET` Bearer token on every server→worker call. Job rows scoped by `started_by`; partial unique indexes prevent concurrent duplicate work at the DB level.

## Database schema — non-obvious bits

Tables `Users`, `UserRatings`, `Films`, `UserFilms` are straightforward — see `src/server/db/schema.ts` and `supabase/migrations/` for columns. One non-obvious edge: `UserFilms.lbusername` and `UserRatings.username` are FKs to `Users.lbusername` with `ON DELETE CASCADE` (added late — the columns predate the constraint), so deleting a `Users` row takes its movie data with it. `MFLRosters.lbusername` cascades too (and its picks cascade from the roster); `app_users.lbusername` is `SET NULL`. Deleting the login account is separate — `deleteUserCompletely` (`src/server/lib/deleteUser.ts`) removes both sides at once. All four FKs also carry **`ON UPDATE CASCADE`**, so a key rename propagates to the children.

`Users.is_discord` (`NOT NULL`, default `true`) splits profiles into **Discord members** and **non-Discord profiles** added for comparison only. It is the Stats audience gate: every Stats query filters `is_discord = true`, and any profile linked to a site account is `true` (signup and admin-link force it). Non-Discord profiles appear in hater rankings, Compare, and the film page's opt-in view, and are refused by Movie Swap. Lists mark them with `NonDiscordMark` (⭐ after the name, outside any link; never in an `<option>`).

`Users.lbusername` is **lowercase-canonical**. Letterboxd usernames are case-insensitive but the PK is case-sensitive, so a `BEFORE INSERT` trigger (`lowercase_lbusername`) folds every insert to lowercase — the one guard that stops a case-twin from any writer, including the external moviemaestro worker. `normalizeLbusername` mirrors it in app code, and read-path handlers lowercase the `:username` param before lookup. Never store or query a mixed-case lbusername.

The **actor-graph** tables have semantics that aren't obvious from the columns:

- **`ag_actors`** / **`ag_films`** — both carry a `fully_fetched` / `cast_fully_fetched` flag. Lightweight inserts (e.g. a film discovered via an actor's filmography, or an actor discovered via a movie's cast) leave the flag `false`. Only a full `/person/:id?append_to_response=movie_credits` or `/movie/:id?append_to_response=credits` hydrates the row and sets it `true`. **Never let a lightweight upsert clobber a richer row's flag back to false.**
- **`ag_acted_in`** — actor↔film edges. `billing_order` (lower = more prominent) is used by the path-finder to prune long-tail credits (extras, voice roles). The reverse-direction index `idx_ag_acted_in_movie_actor` on `(movie_tmdb_id, actor_tmdb_id)` is required by the BFS, which joins on `movie_tmdb_id` to find co-stars. Created in `supabase/migrations/20260505013813_add_ag_graph_indexes.sql` alongside `pg_trgm` GIN indexes on `ag_actors.name` / `ag_films.title` that power the search endpoint.

The **MFL** tables also have semantics the columns don't show:

- **`MFLFilms`** is the season's catalogue — every film available to pick, whether or not anyone picked it. Admin upload populates it; scraping never does. Deliberately **no FK to `Films`**: an MFL film may not be scraped yet, and `Films` carries a release year where MFL needs a full date. There is no season key, so rollover is a manual truncate. A film matches a Vulture feed title on `coalesce(vulture_title, title)` (unique index `mfl_films_vulture_key`). `vulture_title` stays NULL unless Vulture spells the film differently; set it in Studio for those, so a catalogue import needs no extra step.
- **`MFLRosters`** is the named-roster parent — one row per roster, many per user. `lbusername` FKs to `Users` **`ON DELETE CASCADE`**; `UNIQUE (lbusername, name)` stops a user owning two rosters with the same name; a `CHECK` keeps the trimmed name 1–80 chars. A user may own up to **10** rosters — the cap is enforced in `dbCreateRoster` under a per-user `pg_advisory_xact_lock` so concurrent creates can't race past it. `is_official` marks the one roster ranked on the main "Standings" list; a **partial unique index** `mfl_rosters_one_official_per_user (lbusername) WHERE is_official` limits it to one per user (zero is allowed). The official switch is a clear-then-set inside `dbUpdateRoster`/`dbCreateRoster`'s transaction (`setOfficialRoster`): it clears the caller's current official before setting the new one, so moving official from roster A to B is one atomic call and never trips the index.
- **`MFLUserPicks`** is the roster edge, keyed on **`(roster_id, film_slug)`** — `roster_id` FKs to `MFLRosters` **`ON DELETE CASCADE`** (so delete flows user → rosters → picks), `film_slug` FKs to `MFLFilms` **`ON DELETE RESTRICT`** (deleting a rostered film is refused, so correcting a mistyped slug can't silently wipe rosters). The same film may appear in two of a user's rosters, but not twice in one. It carries **no `lbusername`** — the owner is reached through `MFLRosters`.
- **`MFLScoringMetrics`** carries `award_date` (the day the award was announced) and `is_event_dated` (`NOT NULL`, default `true`). Box-office metrics set `is_event_dated = false` because they have no single date. The CHECK `mfl_metrics_dated_requires_award_date` requires a date on every event-dated metric. It is `NOT VALID`, so legacy rows with no date stay until a Studio backfill dates them, but any update to such a row must supply the date.
- **`MFLScoringTally`** holds one row per film per awarded metric, unique on that pair: a film can be awarded a given metric once. Both columns are `NOT NULL` so that uniqueness actually holds — Postgres treats repeated NULLs as distinct.

The **`mflv_*`** tables back the `/mfl-new` rebuild, which scores the league from Vulture's own leaderboard feed instead of hand-entered tallies. They are written only by the moviemaestro worker (service role) and read by the API; RLS is on with no policies.

- **`mflv_snapshots`** — one row per distinct feed body, unique on `content_hash` (sha256 of the decoded JSON), so an unchanged feed never makes a second row. A repeat fetch of a stored body bumps `last_seen_at` instead, and every "latest"/"previous" read orders by `last_seen_at`, so a feed that reverts A→B→A shows A again. `solved_at` / `solve_error` record the per-film solve. The raw body is kept gzipped in the private Storage bucket **`mflv-raw`** at `raw_path`. `load_status` is `loading` until every player row is in; **reads must filter `load_status = 'complete'`**, and a retry deletes a leftover `loading` snapshot before reloading.
- **`mflv_players`** — a surrogate identity per Vulture entrant. Display names and league names change between snapshots, so identity is matched by the worker (name + film set, then name, then unique film set), never keyed on the name. Old spellings live in **`mflv_player_aliases`**. The `first_seen`/`last_seen` snapshot FKs deliberately do **not** cascade: deleting a `loading` snapshot requires the worker to remove the players it created first.
- **`mflv_snapshot_film_points`** — per-snapshot official points per Vulture title, PK `(snapshot_id, vulture_title)`, solved by the worker by least squares over every roster. `points` is NULL for a film the solve cannot separate (never owned, or only ever owned with the same other films).
- **`mflv_snapshot_players`** — per-snapshot score, league name and flags, PK `(snapshot_id, player_id)`. League membership is `btrim(league_name) = 'bigpicdiscord'`, case-sensitive. The partial index `mflv_snapshot_players_bigpicdiscord` serves it only when a query writes that predicate as a literal, not a bind parameter.
- **`mflv_jobs`** — worker job rows, single-flight as **one running snapshot job** through the partial unique index `mflv_jobs_one_running_snapshot`. The schema reserves `kind = vulture_wayback` and `source = wayback` for a later import; no code path writes them yet. `started_by` is nullable because scheduled runs have no user.

## API surface

Routes are defined under `src/server/routes/`. Quick map:

- `/api/auth` — signup / login / forgot-password (server-mediated). `GET /me` is JWT-authed and returns the account's identity joined with its linked Letterboxd profile (`{ id, email, role, lbusername, displayName }`); `lbusername` is null when unclaimed. It's how the client resolves the logged-in user's own lbusername (e.g. to link to their public `/user/:lbusername` page) — resolved by the `AuthProvider` context (`useAuth()`), the single owner of the token + `CurrentUser`.
- `/api/film-users` — **public, DB-only reads** of Letterboxd data. 404 on miss (hint user to trigger a refresh). No fallback scraping; the legacy `?fallback=scrape` query param was removed when Puppeteer was retired.
- `/api/films/:filmSlug` — public, DB-only read powering the `/film/:filmSlug` page. Aggregates (`watchedCount` / `ratedCount` / `averageRating`) and the rater list are scoped to `Users.is_discord = true` unless `?includeNonDiscord=true` (each rater carries `isDiscord`); **existence is never scoped**, so a slug logged only by non-Discord users still returns 200 with zeroed stats and 404 means the slug is in neither `Films` nor `UserFilms`. "Rated" is `rating IS NOT NULL AND rating > 0` — `UserFilms.rating` uses 0 for unrated alongside NULL. Rate-limited 200 req / 5 min per IP.
- `/api/scrape-user` — **JWT-authed** per-user refresh job (trigger / poll / cancel). Delegates to moviemaestro. Per-username rate limit 10 req / 5 min; poll 120 req / 60s per IP.
- `/api/admin/refresh-rankings` — **admin only** bulk refresh, same delegation pattern.
- `/api/comparison` — public read endpoints powering the compare + hater-rankings pages. The username list and hater rankings carry `isDiscord` per user. `movie-swap` returns **400** when either user is a non-Discord profile; an unknown username keeps the old empty-result behaviour.
- `/api/stats` — public, DB-only reads powering the Stats page. Rate-limited 200 req / 5 min per IP (skipped outside production). `top-films/:year?`, `rating-deviation/:year?`, and `total-ratings/:year?` share the optional Express-4 `:year?` shape (bare → all-time, `/:year` → that release year; 400 on a year outside 1870–2100); the year-scoped branch adds an inner join to `Films` on `film_slug` + `releaseYear`, while the bare query keeps **no** `Films` join so its total is unchanged and still counts rows whose film has no `Films` row.
  - **The Stats year filter scopes only the release-year sections** — deviations + top-films lists. The histogram and the headline count (`user-films-count`, all-time, no `:year?`) stay all-time: they read as rating/watch *activity*, which there is no date to scope by (`UserFilms.watched` is unpopulated). `total-ratings` keeps its unused `:year?` branch for a future feature.
  - `rating-deviation` — films whose Discord-scoped average diverges most above (`over`) and below (`under`) `Films.lb_rating`, one winner per side expanding to ≤3 on an exact tie; the sign gate is server-side. Min ratings **20** all-time / **10** per-year — higher than top-films' 5 because it's a raw extremum with no Bayesian weighting to damp low-N noise.
  - `most-watched` — every Discord-scoped film with **≥40 watchers** ("The BPD 40 Club"), most-watched first and **unbounded** (`dbGetTopUserFilms` with `minWatched: 40, limit: null`; `null` skips the `LIMIT`, `undefined` keeps the default 25). Powers the `/bpd-40-club` poster grid; API path stays `/api/stats/most-watched`.
- `/api/actor-graph` — public, **cache-through to TMDB** for the Six-Degrees feature:
  - `path-finder/:a1/:a2` — layer-by-layer BFS over `ag_acted_in` (one indexed self-join per layer, global visited map; O(V+E) over the connected component). Rate-limited tighter: 20 req / 5 min per IP.
  - `search?q=...` — merges DB hits (pg_trgm GIN, ILIKE wildcards `%`/`_`/`\` escaped) with TMDB `/search/person`+`/search/movie`. Either source degrades gracefully on the other's failure. `q` length clamped 2–80. Rate-limited 60 req / 5 min per IP.
  - `actors/:id`, `movies/:id`, `actors/:id/costars`, `actors/:a1/common-movies/:a2` — cache-through; ingestion rate-limited 120 req / 5 min per IP.
  - Public despite being cache-through writers: writes are bounded (top-15 cast per ingestion), source is TMDB (itself public), per-IP rate limiters cap abuse. Requires `TMDB_READ_API_TOKEN` (503 if unset).
- `/api/users` — JWT-protected CRUD for app accounts (admin-only for list/edit/delete of others).
- `/api/admin/users` — **admin only**. `GET /` returns a `kind`-tagged union: `account` rows (auth users) plus `profile` rows — every `Users` row no account claims, Discord or not, with `isDiscord`. `POST /profiles {name, lbusername}` adds a non-Discord profile: `INSERT … DO NOTHING`, so any existing row (a Discord member above all) is a **409** and is never flipped to `false`; it then hands a scrape job to the worker best-effort (`scrape.started` in the 201 body; a failed handoff keeps the profile). `PUT /profiles/:lbusername {name?, lbusername?}` edits **unclaimed** profiles only (claimed → 404) and never changes `is_discord`. A username change **deletes the old profile's data and recreates it** under the new key in one transaction, then rescrapes — the `ON UPDATE CASCADE` rename would carry the old person's films across; it is a 409 if the new key exists or the profile owns MFL rosters. `DELETE /profiles/:lbusername` deletes an **unclaimed** profile and its data (claimed → 404). The UI must use it, not `DELETE /by-lbusername/:lbusername`, which also deletes the linked login account.
- `/api/mfl` — Movie Fantasy League. The catalogue/member reads are **public**; the two writes require **editor or admin** (`authorizeEditor`) and live under `/mfl/admin/*` (the path keeps its `admin` name for backwards compatibility).
  - `GET /leaderboard` — public. Returns **two ranked lists** `{ official, all }`: `all` is every roster ("Sicko Mode" tab), `official` only the `is_official` ones ("Standings" tab). **One row per roster** (a multi-roster user appears several times), ranked by total points desc. Totals reuse `dbGetMFLMovies`'s `MFLScoringTally` aggregation grouped by `roster_id`, so ranks match the films table. Only rosters holding films appear; an all-unscored roster ranks at 0. Ties get **competition rank** computed **per list** (equal totals share a rank, the next distinct total skips); order is total desc, then name asc, then lbusername asc. Each row: `rank`, `rosterId`, `name`, `lbusername`, `displayName`, `totalPoints` — client renders `name (lbusername)`.
  - `GET /rosters/:rosterId` — **public**, read-only roster view: the roster's name, owner, and each film with its price and accumulated points, plus the roster total (same aggregation as `dbGetMFLMovies`, scoped to the roster). 404 when no such roster; an existing empty roster is a 200 with `picks: []`. Powers the `/mfl/roster/:rosterId` page the standings link to.
  - `GET /rosters`, `POST /rosters`, `GET /rosters/:rosterId/picks`, `PUT /rosters/:rosterId`, `DELETE /rosters/:rosterId` — **JWT-authed** roster CRUD. Identity resolves from the JWT (never the request body); every `:rosterId` route verifies the roster belongs to the caller and returns **404** otherwise, so an unowned id can't be probed. `POST` takes `{name, filmSlugs?, isOfficial?}` and returns `201 {rosterId}`; `PUT` takes `{name?, filmSlugs?, isOfficial?}` (at least one). `isOfficial: true` makes this the caller's official roster and clears the previous one in the same transaction; `false` clears it, leaving none. A duplicate name **or** the 10-roster cap is **409**; a slug not in `MFLFilms` is **404**; the account with no linked `lbusername` is **409**. Picks are replaced whole in one transaction, so a rejected submit leaves the previous picks intact. Integrity cap: ≤20 films per roster, no duplicate slug (roster size/budget are the client's rules). `GET /rosters` returns `{rosterId, name, isOfficial}` per roster.
  - `POST /admin/movie-score`, `DELETE /admin/movie-score/:scoringId` — **editor or admin**; both write `MFLScoringTally`, a film's award of one scoring metric, despite the legacy "scoring metric" naming that survived until bpdiscord-ayy. A repeat award hits the `mfl_scoring_tally_film_metric_key` constraint and returns **409**; `points_awarded` of 0 is legitimate, so the handler validates types rather than truthiness. Editing the metrics themselves is bpdiscord-s6t and does not exist yet.
  - The season catalogue in `MFLFilms` has **no write endpoint**. It is loaded and corrected through Supabase Studio's CSV import, so the app is a reader of that table only. The `mfl_films_price_non_negative` CHECK is therefore the sole guard on `price` — a Studio import runs no application validation.
- `/api/mfl-new` — the Vulture-fed MFL rebuild, built beside `/api/mfl` until cutover. `GET /standings` is public (200 req / 5 min per IP, skipped outside production) and returns the `bigpicdiscord` league from the latest **complete** snapshot: `{ league, snapshot, rows }`, each row `rank` (competition rank by score), `playerId`, `displayName`, `officialTotal`, and `movement` (rank in the previous league update minus current rank — the newest earlier complete snapshot whose league `(player, score)` rows differ, so a feed change outside the league does not reset it; `null` when there is none or the player was not in the league in it). `snapshot` is `null` and `rows` empty before the first capture.
  - `GET /members/:playerId` — public, same limiter. The player's roster in the latest complete snapshot, any league: each Vulture title with its `MFLFilms` slug and price (matched on `coalesce(vulture_title, title)`, null when unmapped) and solved `points` (null when the solve cannot separate the film). `pointsAvailable` is false until the worker solves the snapshot. 404 when the player is not in that snapshot; 400 for a non-integer id.
  - `GET /admin/unmapped-titles` — **admin only**. Distinct titles owned in the latest complete snapshot with no `MFLFilms` match on `coalesce(vulture_title, title)`, sorted; `[]` before the first capture. Fix each by adding the film or setting its `vulture_title` in Studio.
  - `POST /internal/schedule/vulture-snapshot` — no JWT; `verifyCronSecret` (`middleware/cronAuth.ts`) requires `Authorization: Bearer ${CRON_SECRET}`, compared timing-safe, 401 when the env var is unset. Starts a `vulture_snapshot` job; an already-running job answers **200** `{ data: { skipped: "already_running" } }` so the schedule run does not show as failed.
  - `POST /admin/jobs/:kind` (`vulture_snapshot` only; any other kind is 400), `GET /admin/jobs` (latest `vulture_snapshot` row), `GET /admin/jobs/:id`, `POST /admin/jobs/:id/cancel` — **admin only**. Start returns `202 { data: { job_id } }`, or **409** `{ error, data: { existing_job_id } }`: `mflv_jobs` is single-flight, though a running row whose `updated_at` is over 30 minutes old (`MFLV_STALE_RUNNING_MS`) is marked `failed` (`stale: worker stopped reporting`) and the start retried once. A failed worker handoff rolls the row to `failed` (502). Read and cancel are not owner-scoped, so an admin can clear a stuck scheduled job (`started_by` is null; `trigger` is `schedule` or `admin`).
  - The Vercel Schedule `vulture-snapshot` (`vercel.json` top-level `schedules`, not legacy `crons`) POSTs hourly (`0 * * * *`, UTC) to the schedule path. **`CRON_SECRET` is required in production** (≥ 16 chars, no trailing newline); Vercel sends it as `Authorization: Bearer` and a change takes effect only after a redeploy. Vercel does not verify path targets, so the middleware is the only gate.
- `/api/og/film/:filmSlug.png` — public, the generated link-preview card for a film page (see *Link-preview embeds*). Only the current `?v=` renders; anything else 302s to it.
- `/api/events` — public award-show/event reads plus `POST /picks` for any logged-in user; everything under `/events/admin/*` is admin only. The reference for how a mixed public/admin router applies middleware **per route** rather than via `router.use`.

### Actor-graph controller error handling

Diverges from the rest of the codebase. Pure-DB helpers throw; handlers wrap in try/catch and route everything (DB errors, `TmdbNotFoundError`, `TmdbUnavailableError`, `AxiosError`) through `classifyError` → 404 / 503 / 502 / 429 / 500. `dataController` and `eventDataController` keep using the `dbOperation` result type. Don't try to unify these.

### Cross-instance ingestion races

In-process request coalescing dedupes concurrent same-id ingestions within a single Node instance. Cross-instance races (e.g. Vercel parallel lambdas) fall through to `ON CONFLICT DO UPDATE` — bounded cost, no correctness impact.

## Database-first architecture

1. **Read path** — all client-facing endpoints are DB queries. No synchronous calls to Letterboxd, no Puppeteer, no fallback scraping in the request lifecycle.
2. **Write path** — refresh jobs are async, delegated to moviemaestro. The Node server is a thin orchestrator.
3. **TMDB cache-through** — `/api/actor-graph` is the one exception. Writes on cache miss, but only to TMDB-backed tables, and bounded per request.

## Link-preview embeds

The client is a static SPA, and chat-app unfurlers (Discordbot, Slackbot, iMessage, …) don't run JS, so they'd only ever see `index.html`'s defaults. A `vercel.json` route matches link-preview bot user agents (exact-case tokens, no `(?i)`) and sends **page** paths to the Express function instead of the static build; everyone else still gets the SPA from the CDN.

- `routes/embedRoutes.ts`, mounted after the `/api` routers, renders a meta-only HTML page (`embeds/renderMetaHtml.ts`). Unknown `/api` paths are excluded so they keep their JSON 404.
- To give a page its own card, add an entry to `embedPages` in `embeds/pages.ts` (types live in `embeds/registry.ts`): an Express path matching the client route plus a resolver returning `PageMeta`. No `vercel.json` change. A `null` or throwing resolver falls back to the site defaults — a bot always gets a valid card, never a 404/500.
- **`Cache-Control: private, no-store` is load-bearing.** People and bots request the same URL; a CDN-cached bot page would serve a blank meta-only document to a person.
- `PageMeta` fields left out emit **no tag** (an empty tag still renders a line in Discord). Image URLs must be absolute; the origin comes from the request host, so a preview deploy points at itself.
- The rate limit is generous on purpose: Discord's fetchers share a handful of IPs.
- Colours the server renders come from `embeds/palette.ts`, which mirrors `letterboxd-*` token values; `__tests__/embedsRenderMetaHtml.test.ts` fails if one drifts from `src/client/index.css`.
- **Film pages** (`embeds/filmEmbed.ts`): title `The Big Picture Discord - <Title> (<year>)`, `summary_large_image`, the card below as `og:image`, and deliberately no site name or description.
- **Film card image**: a 900×470 PNG drawn by satori + resvg (`embeds/renderFilmCard.ts`, loaded by dynamic import so other API routes skip its init cost) — poster left, `N rated` / our average / Letterboxd average right, Discord-scoped like the film page. Fonts and the logo fallback live in `src/server/assets/`, shipped by `includeFiles` in `vercel.json`; satori needs TTF/OTF, not WOFF2. `yarn start` (the `dist/` build) doesn't copy `assets/`, so the route only works from source, which is how Vercel runs it.
- The image URL carries `?v=<ratedCount>-<avg>-<lb>` (`filmCardVersion`) so new numbers get a new CDN key. The route renders **only** the current version and 302s any other `v` (or a mixed-case slug) to it, so cycling `v` can't force renders past the CDN.
- Posters are fetched only from `https://*.ltrbxd.com` (the URL comes from scraper-written rows), JPEG/PNG only, 3s timeout, 2 MB cap; anything else falls back to the logo.

## Authentication — non-obvious bits

- **Role lives in `app_metadata.role`**, not `user_metadata`. `user_metadata` is end-user-writable through the anon-key SDK (`supabase.auth.updateUser({ data })`), so a role kept there is a self-promotion vector; `app_metadata` is service-role-write-only. Read it **only** through `resolveRole` (`src/server/middleware/auth.ts`) — it reads `app_metadata.role` and nothing else; `user_metadata.role` is never consulted. Absent means non-admin. Signup doesn't write a role (the anon client can't touch `app_metadata`); an admin grants one via the admin SDK, and `yarn backfill:roles` seeded existing accounts. Reads are fresh because `supabase.auth.getUser(token)` revalidates against GoTrue, so a role change takes effect on the next request, not on JWT refresh.
- **Login / signup** are on **separate routes** (`/login` and `/signup`), not a single combined page.
- **Password reset is client-direct via the Supabase JS SDK** (not server-mediated like login/signup). The recovery email link lands in the browser, not on the server, so:
  1. `POST /api/auth/forgot-password` → server calls `supabase.auth.resetPasswordForEmail` → Supabase emails the user
  2. Email link → `/reset-password#access_token=...&type=recovery`
  3. SDK auto-extracts the code from the URL hash and establishes an **in-memory** session (`persistSession: false`)
  4. After `updateUser({ password })` succeeds, **sign out the recovery session** before navigating to `/login` — we don't want an email-link click alone to grant an authenticated session
  - Requires `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` on the client.
- **Admin editing own email** → server returns `requiresReauth: true`; the page clears the token and redirects to `/login` (the old JWT just rotated).
- **Admin user table** lists accounts and unclaimed profiles together. Profile rows show Email/Role as `N/A`; a non-Discord profile carries the ⭐ `NonDiscordMark`, an unregistered Discord one an "(unregistered)" label. "Add non-discord person" opens the create modal; a profile's Edit opens `EditProfileModal` (`components/admin/ProfileModals.tsx`). The unclaimed-lbusername datalist is `GET /api/film-users` minus the lbusernames of **account** rows only — a profile row has no account, so its username stays linkable (linking promotes it to Discord). The currently-edited account's own lbusername is intentionally included even though it's "claimed" so the current value stays valid.
- **Admin self-delete is disabled** in the UI (forced to use Supabase Studio; the FK cascade would invalidate the in-flight JWT mid-request).
- **Role assignment** lives in the Edit Account modal: a dropdown (`member`/`editor`/`admin`) on `PUT /api/admin/users/:id`. The server writes the role to `app_metadata` (never `user_metadata`), validates the enum (400 otherwise), and **refuses an admin changing their own role** (403) — this blocks self-demotion and the last-admin lockout it would cause. The dropdown is disabled when editing yourself. `member` is the base role; an account with no `app_metadata.role` reads as `member` in the admin table.
- The page-level admin gate (`useAuth().user?.role === 'admin'`, sourced from `/me`) is **UX only**. The real gate is the server-side `authorizeAdmin` middleware.

## Development

```bash
yarn install:all
yarn dev          # PROD Supabase — normal workflow with real data
yarn dev:local    # LOCAL Supabase — smoke environment with fixtures
yarn build
```

Env-var templates: `src/server/.env.example`, `src/server/.env.smoke.example`, `src/client/.env.example`, `src/client/.env.smoke.example`.

### Local smoke testing

`yarn dev` always points at the **prod** Supabase — that's the day-to-day workflow. The local smoke environment exists only for PR testing and is **explicit opt-in**. File presence alone never switches the mode.

**One-time bootstrap** (idempotent):

```bash
supabase start            # local Postgres + Auth + Studio on :54321
yarn setup:local          # writes src/server/.env.smoke + src/client/.env.smoke
                          # from `supabase status -o env`, then seeds an admin
                          # user + fixture Discord users / films / ratings
```

- `src/server/.env.smoke` (gitignored) — loaded by `loadEnv.ts` *before* `.env` **only when `SMOKE_LOCAL=1`** (i.e. `yarn dev:local`).
- `src/client/.env.smoke` (gitignored) — loaded by Vite **only when started with `--mode smoke`** (i.e. `yarn dev:client:local`).

The deliberate non-collision with `.env.local` is so Vite's "always-auto-load `.env.local`" convention can't silently point normal dev at the local stack. Setup deletes legacy `.env.local` files for the same reason.

Seeded admin lives in **local** Supabase only:
- email: `admin@local.test` / password: `dev-admin-pw` / role: `admin`
- override with `yarn setup:local --email <x> --password <y> --name <z> --lbusername <n> [--force]`

Fixtures: 5 fake Discord users, 20 films, ~75 UserFilms. Idempotent upsert. Skip with `--no-fixtures`. **Known limitation**: the "Highest rated movies (20+ ratings)" homepage section stays empty — its threshold is impossible with 5 fake users.

Server startup breadcrumb confirms which mode:
```
[env] .env only             → REMOTE https://bvadmlitqvahdatjtpgz.supabase.co
[env] .env.smoke + .env     → LOCAL  http://127.0.0.1:54321
```

**Known limitation**: `WORKER_URL` is unset in `.env.smoke` by design. `/api/scrape-user/*` and `/api/admin/refresh-rankings` return 500 *"Worker not configured"* in smoke mode — test worker scenarios in staging or against prod with a non-prod Letterboxd username.

**Test DB note**: smoke-seeded fixtures live in the same local Supabase instance the test suite uses. The suite tolerates that — every DB-backed test file resets what it touches — so the two can be run in either order. See `.claude/unit-tests.md` before changing test parallelism or a `beforeEach`.

## Database migrations

Managed via the Supabase CLI under `supabase/migrations/`. Files are timestamped (`YYYYMMDDhhmmss_*.sql`) and tracked in `supabase_migrations.schema_migrations`.

> **Drizzle vs. Supabase CLI.** `src/server/db/schema.ts` declares tables, columns, and indexes for Drizzle's query builder + type inference, but `drizzle-kit push`/`drizzle-kit migrate` is **not** part of the deploy pipeline. SQL changes must land as a `supabase/migrations/*.sql` file or they won't exist in any DB. Treat Drizzle schema declarations as documentary; the SQL migration is the source of truth.

Layout notes:
- `20260502215921_remote_schema.sql` — baseline from `supabase db pull`. Never edit re-creatively; treat as a frozen snapshot. Drop targeted DDL via follow-ups.
- `20260505013813_add_ag_graph_indexes.sql` — `pg_trgm` extension + reverse-direction edge index + GIN trigram indexes. Required for path-finder + search perf.
- `20260505015531_drop_ag_acted_in_clone.sql` — drops a dev artifact captured by the initial `db pull`.
- `20260908020619_add_user_data_cascade_fks.sql` — sweeps orphaned `UserFilms`/`UserRatings` rows, then adds the `ON DELETE CASCADE` FKs to `Users` (via `NOT VALID` + `VALIDATE`) so a profile delete no longer orphans its movie data.
- `20260923180218_mfl_multi_roster.sql` — adds `MFLRosters`, backfills one `'My Picks'` roster per existing member, then repoints `MFLUserPicks` onto `roster_id` (drops the `lbusername` column and its FK, swaps the PK to `(roster_id, film_slug)`). Multiple rosters per user.
- `20260924151502_mfl_official_roster.sql` — adds `MFLRosters.is_official` (default false), backfills each user's oldest roster as official, and creates the partial unique index `mfl_rosters_one_official_per_user (lbusername) WHERE is_official`.
- `20261004195702_merge_case_duplicate_doogiefeeneydo.sql` — one-off data merge of the lone case-duplicate profile (`DoogieFeeneyDO` → `doogiefeeneydo`): copies NULL-only scalars onto the lowercase survivor, moves its extra `UserFilms`/`UserRatings` (`ON CONFLICT DO NOTHING`), deletes the loser. Idempotent.
- `20261004204232_canonicalize_lbusername_lowercase.sql` — lowercases the remaining mixed-case `Users` keys, adds `ON UPDATE CASCADE` to the four `Users.lbusername` FKs (so the rename propagates), and installs the `lowercase_lbusername` `BEFORE INSERT` trigger that keeps every future insert lowercase.
- `20261016195046_merge_duplicate_obsession_slug.sql` — one-off data merge of a duplicate film slug (`obsession-2025-2` → `obsession-2025`, both TMDB 1339713, re-slugged by Letterboxd mid-scrape): repoints the lone dash2-only `UserFilms` row to the canonical slug, drops the overlapping dash2 rows, deletes the stale `Films` row. Survivor ratings win on conflict. Idempotent. Generalized by the next migration.
- `20261017143344_dedupe_films_by_tmdb.sql` — generalizes the above across every `Films` group that shares one valid non-zero `tmdb_link` (`/movie/{id}` or `/tv/{id}`), the authoritative one-film key. Canonical slug = newest `Films.created_at`, tiebroken by most `UserFilms` rows then slug asc; `UserFilms` repoint onto it (one promoted per owner when no canonical row exists), loser `UserFilms` / `FilmRatings` / `Films` rows deleted. Skips the `/tv/0` placeholder id and TMDB 1084409 (a suspected Letterboxd mislink of two different films) — both left for manual review. Idempotent: once a group holds one slug the grouping no longer matches. Root cause is the moviemaestro worker re-slugging without retiring the old slug.
- `20261115202207_users_is_discord_not_null.sql` — sets `is_discord = true` on every account-linked profile, folds NULL to `false` (already excluded from Stats), then `SET NOT NULL`. A no-op on prod data at the time.
- `20261202061048_mfl_metrics_award_date.sql` — adds `MFLScoringMetrics.award_date` and `is_event_dated`, plus the `NOT VALID` CHECK that ties them. No backfill: prod dates go in through Studio.
- `20261205163746_mflv_snapshots.sql` — adds the five `mflv_*` tables (RLS on, no policies) and the private `mflv-raw` Storage bucket for `/mfl-new`. No existing table changes.
- `20261206233037_mflv_film_points.sql` — adds `mflv_snapshots.last_seen_at` (backfilled from `captured_at`; the complete-snapshot index moves to it), `solved_at`, `solve_error`; the `mflv_snapshot_film_points` table; `MFLFilms.vulture_title` with the unique `coalesce(vulture_title, title)` index; and the partial league index `mflv_snapshot_players_bigpicdiscord`.

Local: `supabase start`, `supabase status`, `supabase db reset`, `supabase migration new <name>`.

Production: a push to `main` touching `supabase/migrations/**` triggers `.github/workflows/migrations.yml` — a `plan` job (`supabase migration list --remote`) followed by a manual-approval `migrate` job (`supabase db push --remote --yes` — CLI v3 refuses to write a hosted database without a TTY unless `--yes` is passed, so the environment approval is the confirmation) gated on the `production` GitHub environment. The CLI version is pinned in the workflow; bump it deliberately, since `latest` is what broke the push when v3 added that prompt. **That environment must have required reviewers configured** in repo Settings → Environments, otherwise the gate is a silent no-op.

Required repo secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`.

**One-time prod baseline repair** (already done; documented for reference): because the baseline was generated from `supabase db pull` against a populated prod, applying it would error on duplicate constraints. It was marked applied without running via `supabase migration repair --status applied 20260502215921`.

## Git workflow — never commit directly to main

**All code changes must land on `main` via a pull request from a feature branch. Direct commits or pushes to `main` are not allowed under any circumstances.**

If the user asks for changes while the local branch is `main`:

1. **First**, create a new branch — e.g. `git checkout -b <topic>` — using a short kebab-case name. If there's a beads issue, include its short code (e.g. `feat/scrape-removal-bpdiscord-5rn`).
2. Make the changes, commit, and `git push -u origin <branch>` on the new branch.
3. Open a pull request with `gh pr create`. Reference the beads issue in the PR body.
4. **Do not** `git push` to `main` even if the working branch is `main`. If you realise you've committed on `main` by mistake, before pushing: create the branch from `HEAD`, then reset `main` back to `origin/main` (`git branch <topic>` + `git reset --hard origin/main`), then push the new branch.

This rule has no exceptions — not for tiny fixes, not for "obvious" changes, not for docs-only commits. PR-only workflow is enforced because (a) it preserves the review trail visible in `git log`, (b) it keeps CI gates intact, and (c) it gives the user a chance to catch problems before they hit `main`.

### Resolving PR conflicts

**Never resolve a conflict in GitHub's web editor.** Merge locally instead:

```bash
git checkout <branch>
git merge origin/main   # resolve anything reported, then commit
git push
```

GitHub then sees the branch as mergeable.

This matters most for `.beads/issues.jsonl`, a generated export that `bd` rewrites with unstable line order. A **clean filter** canonicalises it to sorted order so git never sees that churn, and a **merge driver** unions by record id so branches touching unrelated issues don't collide. The merge driver works **only locally** (GitHub can't run repo-supplied merge code), so GitHub may still report the file as conflicted — ignore that and merge locally.

Resolving it by hand duplicates records. If you must, take either side and run `bd export --all -o .beads/issues.jsonl` — the local Dolt DB is the source of truth.

One-time per clone. Both are named by `.gitattributes`, and git **silently skips** either one when it isn't configured — an unconfigured clone commits unsorted exports and reintroduces the churn for everyone else:

```bash
git config merge.beads-jsonl.name "beads JSONL union merge"
git config merge.beads-jsonl.driver "node scripts/merge-beads-jsonl.mjs %O %A %B"
git config filter.beads-jsonl.clean "LC_ALL=C sort"
git config filter.beads-jsonl.smudge cat
```

The filter only changes what git stores; the working-tree file stays in whatever order `bd` last wrote. `git diff` on a file `bd` has just rewritten should be empty — if it isn't, check `git check-attr filter -- .beads/issues.jsonl` and the config above. `LC_ALL=C` is required: a locale-dependent sort is not the same canonical form on every machine.

### PR descriptions

**Hard ceiling: ~200 words.** A reviewer should get the shape of the change in about 30 seconds. Follow `.github/pull_request_template.md`.

- Lead with what changed and why. Tables over prose for anything enumerable.
- Include only what the diff cannot say: deviations from the ticket, decisions a reviewer would question, and findings that came out of the work.
- Cut process narration ("first I…, then I…"), restatements of the diff, and measurements that support a decision rather than being the decision.
- Detailed reasoning that doesn't fit goes in the **commit body**, not the description. The description is for reviewing; the commit body is for the archaeology later.
- **Keep it self-contained.** Describe the change on its own terms, so a reviewer needs nothing but the diff and the description. Don't name other issues, branches or PRs to carry the explanation — say "a later change drops this table", not the issue id. Cite one only when it is a real dependency a reviewer must act on, such as a PR that has to merge first. Issue ids belong in the title and the commit trailer, where they are already tracked.

## Pull request size

A PR is read by a person. Keep it small enough that one can hold it in their head, and treat these as a prompt to think rather than a rule to obey — a mechanical rename can be 900 lines and trivially reviewable, while 24 unfamiliar files across two workspaces is not.

**Roughly 10 files or 400 added lines is the point to stop and reconsider.**

Two moments to check, not one:

1. **When planning.** If a task looks like it will exceed that, say so in the plan, propose a split, and either recommend one or ask which is preferred. Do not start and discover it.
2. **When scope changes mid-branch.** A branch that started small and grew through three rounds of feedback needs the same conversation. The estimate up front cannot catch this; only re-checking can.

Split along seams that stand alone. A server endpoint with its tests and no consumer yet is a reviewable PR; the screen that calls it is the next one. Later UI changes then land as small PRs against a merged base instead of more commits on an already-large one.

## Verify a push before reporting it

`git checkout -b` branches from wherever you are, and a preceding `git checkout main` can fail silently on an uncommitted file. Confirm what landed rather than assuming:

```bash
git branch --show-current      # the branch you think you are on
gh pr diff <n> --name-only     # the files the PR actually contains
```

A PR carrying files you did not touch means the branch was cut from the wrong base. Rebase it onto `main` and force-push with `--force-with-lease`.

## Keeping this file in sync

AGENTS.md is the source-of-truth for engineers (and AI agents) starting on the project, so doc-code drift is a real cost (e.g. docs saying React 18 while the code is on 19).

Before opening any PR, check whether the changes affect anything documented here. If yes, update AGENTS.md as part of the **same PR**.

Watch for: stack versions (React, Tailwind, Drizzle, etc.), table/schema/FK/RLS changes, route topology, new required env vars, convention changes.

# Agent workflow

## Non-Interactive Shell Commands

`cp`/`mv`/`rm` may be aliased to `-i` and hang waiting for y/n — always force: `cp -f`, `mv -f`, `rm -f`, `rm -rf`, `cp -rf`. Other prompts: `scp`/`ssh` need `-o BatchMode=yes`, `apt-get` needs `-y`, `brew` needs `HOMEBREW_NO_AUTO_UPDATE=1`.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->
