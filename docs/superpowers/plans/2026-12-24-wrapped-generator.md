# Wrapped 2026 Generator (PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `yarn wrapped:generate --year 2026` writes `src/client/data/wrapped2026.json`, the only data source for the `/wrapped-2026` page.

**Architecture:** One shared type and runtime check in `src/shared/wrapped.ts`. Metric SQL lives in three server modules, each one function per slide, all taking a Drizzle transaction and the year. A CLI script runs them in one `READ ONLY` transaction, checks the result, and writes sorted JSON. DB tests seed a small fixture and pin each data rule.

**Tech Stack:** TypeScript, Drizzle (`postgres-js`, `db.execute(sql\`…\`)`), Vitest against the local Supabase test DB.

**Spec:** `docs/superpowers/specs/2026-12-24-wrapped-2026-design.md` (slide table = data rules). Draft SQL to port: `docs/superpowers/specs/assets/wrapped-2026/sql/`.

## Global Constraints

- Discord profiles only: join `"Users" u ON u.lbusername = de.lbusername AND u.is_discord`.
- A log is a `user_diary_entries` row with `watched_on >= '<year>-01-01' AND watched_on < '<year+1>-01-01'`.
- TV excluded: `Films.tmdb_link LIKE '%/tv/%'` or slug in `('stranger-things-5-the-finale', 'twin-peaks')`.
- Log totals count every log, rewatches included. Rating figures use one rating per member per film: the latest that year (`DISTINCT ON (lbusername, film_slug) … ORDER BY watched_on DESC, viewing_id DESC`), rating `IS NOT NULL`.
- Film title = `coalesce(ag_films.title, "Films".title, film_slug)`; release year = `coalesce("Films".release_year, ag_films.release_year)`; poster = `ag_films.poster_path` (TMDB path or null).
- Every ordering ends in a stable key (title, then slug; or date), so a rerun on the same data gives a byte-identical file.
- Averages and shares are rounded in SQL (`round(x::numeric, 2)`) and emitted as numbers; counts are integers. No wall-clock time in the file.
- Group numbers only: no `lbusername` ever leaves SQL.
- `ACTOR_EXCLUDED_SLUGS = ['the-odyssey-2026']`; `ODYSSEY_SLUG = 'the-odyssey-2026'` (exported for the page's stamps).
- Comments: at most 2 consecutive lines (AGENTS.md).

## Review Focus

- **A film with no `ag_films` row** (not enriched): must still count in totals, show its slug-derived title, `poster: null`, and never crash a `NOT NULL` assumption. Test in Task 2.
- **Ties at a cut-off** (5th and 6th film equal): ordering is decided by the stable key, and actors keep ties (rank shared). Tests in Tasks 2 and 3.
- **A member with only non-2026 or only TV logs**: absent from `members` and from every per-member figure. Test in Task 2.
- **A runtime that is NULL**: excluded from hours, not counted as 0 minutes that drag `perMember`. Test in Task 2.
- **Empty result for a ranked list** (e.g. no film meets ≥ 15 raters on a small DB): the check in Task 1 fails the run with the slide id, and nothing is written. Test in Task 4.

---

### Task 1: Shared type and shape check

**Files:**
- Create: `src/shared/wrapped.ts`
- Test: `src/server/__tests__/wrappedShape.test.ts`

**Interfaces:**
- Produces (exact names; all later tasks and PR 2 import these):

```ts
export const WRAPPED_VERSION = 1;
export const ODYSSEY_SLUG = "the-odyssey-2026";
export interface FilmRef { slug: string; title: string; poster: string | null }
export interface Wrapped {
  version: typeof WRAPPED_VERSION;
  year: number;
  dataThrough: string;                       // YYYY-MM-DD, max watched_on in scope
  intro: { posters: string[] };              // 72, most logged films with a poster
  hours: { hours: number; members: number }; // page derives days and per-member
  ratings: { ratings: number; reviews: number; logs: number; reviewers: number; members: number };
  rewatch: { rewatches: number; logs: number; top: (FilmRef & { rewatches: number; members: number })[] }; // 5
  heat: { date: string; logs: number; members: number }[];                 // every date with a log
  when: { months: number[]; weekdays: number[] };                           // 12 logs; 7 logs, Monday first
  days: { date: string; members: number; logs: number; film: (FilmRef & { logs: number }) | null }[]; // 5
  opening: (FilmRef & { releaseDate: string; logs: number })[];            // 5
  decades: { logs: { decade: number; logs: number }[]; oldestYear: number; top: (FilmRef & { decade: number; logs: number })[] };
  genres: { logs: number; top: { genre: string; logs: number; film: FilmRef | null }[];  // 10
            highest: { genre: string; avg: number; logs: number }; lowest: { genre: string; avg: number; logs: number } };
  lang: { logs: number; allLogs: number; films: number; languages: number;
          top: { code: string; logs: number; film: FilmRef & { logs: number } }[];   // 7
          other: { languages: number; logs: number; film: FilmRef & { logs: number; code: string } } };
  solo: { films: number; solo: number; tenPlus: number; members: number; membersWithSolo: number; medianSolo: number };
  directors: { names: string[]; face: string | null; logs: number; films: number; members: number; avg: number; topFilm: FilmRef & { logs: number } }[]; // 5
  actors: { rank: number; name: string; face: string | null; logs: number; films: number; members: number }[];
  rate: { stars: number; count: number; ratings: number; films: number; topFilm: FilmRef & { count: number; ratings: number } };
  divisive: (FilmRef & { ratings: number[] })[];                            // 5, ratings ascending
  lb: { films: number; below: number; more: (FilmRef & { ours: number; letterboxd: number })[]; less: (FilmRef & { ours: number; letterboxd: number })[] }; // 3 each
  hater: (FilmRef & { members: number; ratings: number[]; avg: number })[];  // 5, winner first then by avg
  foty: (FilmRef & { members: number; ratings: number[]; avg: number })[];   // 5, winner first then rank order
}
export function assertWrapped(w: Wrapped): void;
```

- [ ] **Step 1: Write the failing tests** in `wrappedShape.test.ts` (no DB):
  - `accepts a complete file` — a builder `validWrapped()` returning a minimal valid object passes.
  - `rejects NaN anywhere` — set `w.rate.count = NaN` → throws `/rate\.count/`.
  - `rejects a short ranked list` — `w.rewatch.top = []` → throws `/rewatch\.top: expected 5, got 0/`.
  - `rejects a wrong month count` — `w.when.months = [1]` → throws `/when\.months: expected 12/`.
  - `rejects an empty title` — `w.foty[0].title = ""` → throws `/foty\[0\]\.title/`.

- [ ] **Step 2: Run** `cd src/server && yarn vitest run __tests__/wrappedShape.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** the type above and `assertWrapped`: a recursive walk that throws on `undefined`, non-finite numbers and empty `title`/`slug` strings, with the dotted path in the message; then a table of exact lengths: `intro.posters` 72, `rewatch.top` 5, `when.months` 12, `when.weekdays` 7, `days` 5, `opening` 5, `genres.top` 10, `lang.top` 7, `directors` 5, `divisive` 5, `lb.more` 3, `lb.less` 3, `hater` 5, `foty` 5; `actors` length ≥ 8.

- [ ] **Step 4: Run** the same command — Expected: PASS (5 tests).

- [ ] **Step 5: Commit** `feat(wrapped): shared file type and shape check (bpdiscord-jc8m.2)`.

---

### Task 2: Fixture and activity metrics (slides 1–8)

**Files:**
- Create: `src/server/wrapped/base.ts`, `src/server/wrapped/activity.ts`, `src/server/__tests__/helpers/wrappedSeed.ts`
- Test: `src/server/__tests__/wrappedActivity.test.ts`

**Interfaces:**
- Consumes: `Wrapped`, `FilmRef` from Task 1.
- Produces:
  - `base.ts`: `type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]`; `logsCte(year: number): SQL` (CTE `logs(lbusername, film_slug, watched_on, rating, rewatch, has_review, viewing_id, title, poster, release_year, runtime, lang, genres, tmdb_id)`, Discord + year + TV rules applied); `ratingsCte(year: number): SQL` (CTE `mr(lbusername, film_slug, rating, title, poster, release_year)`, latest rating rule); `filmRef(row): FilmRef`.
  - `activity.ts`: `intro`, `hours`, `ratings`, `rewatch`, `heat`, `when`, `days`, `opening`, each `(tx: Tx, year: number) => Promise<Wrapped[K]>`; plus `dataThrough(tx, year): Promise<string>`.
  - `wrappedSeed.ts`: `seedWrappedFixture(): Promise<void>` and its constants (film slugs `wf-a` … `wf-h`, members `wm1`–`wm3` Discord, `wnd` non-Discord, TV slug `wf-tv` with a `/tv/` link). Throws, never asserts (unit-tests.md rule 4).

Fixture contents (the tests' numbers depend on these; keep them exact):
- `wm1`: `wf-a` 2026-02-14 rating 4 (review), `wf-a` 2026-07-18 rewatch rating 4.5, `wf-b` 2026-02-14 rating 2, `wf-c` 2025-12-31 rating 5.
- `wm2`: `wf-a` 2026-02-14 rating 3, `wf-d` (no `ag_films` row) 2026-03-01 rating null and again 2026-03-02 as a rewatch, `wf-tv` 2026-03-01 rating 5.
- `wm3`: `wf-b` 2026-07-18 rating 1 (review), `wf-e` (runtime NULL) 2026-12-23.
- `wnd` (non-Discord): `wf-a` 2026-02-14 rating 0.5.
- `ag_films` runtimes: `wf-a` 120, `wf-b` 90, `wf-c` 100, `wf-e` NULL. `MFLFilms.release_date` for `wf-a` = 2026-07-17 (Friday).

- [ ] **Step 1: Write the failing tests:**
  - `hours counts 2026 Discord logs with a runtime` — `hours()` → `{ hours: 9, members: 3 }` (wm1 120+120+90, wm2 120, wm3 90 = 540 min; wf-d and wf-e have no runtime; wf-c is 2025; TV and wnd excluded).
  - `ratings use the latest rating per member per film` — `ratings()` → `ratings: 4` (wm1 wf-a, wm1 wf-b, wm2 wf-a, wm3 wf-b), `reviews: 2`, `logs: 8`, `reviewers: 2`, `members: 3`.
  - `rewatch counts rewatch logs` — `rewatches: 2`, `logs: 8`, `top[0]` = `{ slug: "wf-a", rewatches: 1, members: 1 }` (ties break by title).
  - `a film without ag_films keeps a slug title and null poster` — `top[1]` = `{ slug: "wf-d", title: "wf-d", poster: null, rewatches: 1, members: 1 }`.
  - `heat lists members and logs per date` — 2026-02-14 → `{ logs: 3, members: 2 }`; no 2025-12-31 entry.
  - `when counts months and Monday-first weekdays` — `months[1] = 3`, `months[6] = 2`; 2026-02-14 and 2026-07-18 are Saturdays → `weekdays[5] = 5`.
  - `days rank by members then logs, film only when a unique leader has 3+ logs` — 2026-02-14 first with `film: null` (wf-a has 2 logs there).
  - `opening counts Thursday through Sunday of the US release` — `opening[0]` = `{ slug: "wf-a", releaseDate: "2026-07-17", logs: 1 }` (wm1 rewatch on 07-18).
  - `dataThrough is the last in-scope watched_on` — `"2026-12-23"`.

- [ ] **Step 2: Run** `cd src/server && yarn vitest run __tests__/wrappedActivity.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** `base.ts`, `activity.ts`, `wrappedSeed.ts`. Port from `sql/wrapped-metrics.sql` (#1, #2, #3, #15a–c, #16a–b) and `sql/dayfilms.sql`. Fixed limits: `intro` 72, `rewatch.top` 5, `days` 5, `opening` 5. Day film rule: the top film by logs that day, only if its count ≥ 3 and strictly greater than the second film's. Opening window: `watched_on BETWEEN release_date - 1 AND release_date + 2`, `MFLFilms.release_date` in the year.

- [ ] **Step 4: Run** the same command — Expected: PASS. Then `yarn vitest run __tests__/wrappedShape.test.ts` still passes.

- [ ] **Step 5: Commit** `feat(wrapped): activity metrics with DB fixture tests (bpdiscord-jc8m.2)`.

---

### Task 3: Breadth and people metrics (slides 9–15)

**Files:**
- Create: `src/server/wrapped/breadth.ts`
- Modify: `src/server/__tests__/helpers/wrappedSeed.ts` (add genres, languages, directors, cast to the fixture)
- Test: `src/server/__tests__/wrappedBreadth.test.ts`

**Interfaces:**
- Consumes: `Tx`, `logsCte`, `ratingsCte`, `filmRef` from Task 2.
- Produces: `decades`, `genres`, `lang`, `solo`, `directors`, `actors`, `rate`, each `(tx: Tx, year: number) => Promise<Wrapped[K]>`.

- [ ] **Step 1: Write the failing tests** (add to the fixture: `wf-a` genres `{Drama}` lang `en`, `wf-b` `{Drama,Horror}` lang `ja`, release years 1931/2026; director rows where two people share the exact film set; cast with billing orders 0–16 on `wf-a`; one actor only in `the-odyssey-2026`):
  - `decades bucket by release decade` — 1930s and 2020s present; `oldestYear` = 1931.
  - `genres count a film in each of its genres` — Drama logs ≥ Horror logs, and `wf-b` counts in both.
  - `lang counts only non-English logs` — `lang.logs` = logs of `wf-b`; `allLogs` = all in-scope logs.
  - `solo counts films logged by exactly one member` — `wf-d` and `wf-e` are solo in the base fixture; assert the count including any films the Task 3 additions make solo.
  - `directors with identical film sets merge into one row` — `directors[k].names` has 2 names, sorted.
  - `actors exclude the Odyssey and billing past 15` — the Odyssey-only actor and the billing-16 actor are absent.
  - `actors keep ties` — two actors with equal logs share `rank`.
  - `rate picks the most used star value` — `rate.stars` and `count` match the fixture's latest ratings.

- [ ] **Step 2: Run** `cd src/server && yarn vitest run __tests__/wrappedBreadth.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** `breadth.ts`, porting #5, #11, #12, #13, #14 from `wrapped-metrics.sql`, `breadth.sql` (solo), `rating.sql` (rate). Rules from the spec table: decades pre-1960 are emitted per decade (the page groups them); top film per decade from 1920 on, tie → higher group average, then title. Genres: top 10 by logs; highest/lowest need ≥ 150 logs; each genre's film = highest average with ≥ 8 ratings, each film assigned to one genre only (its first genre in the top-10 order). Lang: top 7 + other. Directors top 5. Actors: billing order < 15, exclude `ACTOR_EXCLUDED_SLUGS`, keep every actor whose rank ≤ 8 (`rank()`).

- [ ] **Step 4: Run** the same command and Task 2's test — Expected: PASS.

- [ ] **Step 5: Commit** `feat(wrapped): breadth and people metrics (bpdiscord-jc8m.2)`.

---

### Task 4: Ranked film metrics (slides 16–19)

**Files:**
- Create: `src/server/wrapped/rankings.ts`
- Modify: `src/server/__tests__/helpers/wrappedSeed.ts` (add a `seedRankingFixture(n)` that creates n 2026 films × up to 20 raters)
- Test: `src/server/__tests__/wrappedRankings.test.ts`

**Interfaces:**
- Consumes: Task 2's `Tx`, `ratingsCte`, `logsCte`, `filmRef`.
- Produces: `divisive`, `lb`, `hater`, `foty`, each `(tx: Tx, year: number) => Promise<Wrapped[K]>`.

- [ ] **Step 1: Write the failing tests:**
  - `divisive ranks by the smaller camp share` — a film rated `[1,1,1,5,5,5,…]` (10 raters) ranks above one rated `[1,5,5,5,5,…]`; a 9-rater film is absent; ratings emitted ascending.
  - `lb needs 15 raters and a Letterboxd average` — a film with 14 raters or `lb_rating` 0 is absent; `below` counts films where ours < Letterboxd; `more` gaps are all positive, `less` all negative.
  - `hater and foty need 10 members and a 2026 release` — a 2025 film with 20 raters is absent from both.
  - `foty score rewards reach` — of two films with equal averages, the one with more members ranks higher.
  - `a ranked list shorter than 5 fails the shape check` — with 3 eligible films, `assertWrapped` on the assembled object throws `/foty: expected 5, got 3/`.

- [ ] **Step 2: Run** `cd src/server && yarn vitest run __tests__/wrappedRankings.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** `rankings.ts` from `camps.sql` (divisive: low ≤ 2, high ≥ 4; order `least(lo,hi)/raters DESC, (lo+hi)/raters DESC, stddev DESC, title`), `lb.sql` (10a only, top 3 each way), `hater.sql` and `foty26.sql` (prior weight 5.0, prior mean = average of all `mr` ratings; score `± (bayes − c) × ln(1 + members)`; `members >= 10`; release year = the year). `hater` returns the winner first, then the other four sorted by `avg` ascending.

- [ ] **Step 4: Run** all three DB test files — Expected: PASS.

- [ ] **Step 5: Commit** `feat(wrapped): ranked film metrics (bpdiscord-jc8m.2)`.

---

### Task 5: CLI, generated file, docs

**Files:**
- Create: `src/server/scripts/generateWrapped.ts`, `src/client/data/wrapped2026.json` (generated)
- Modify: `src/server/package.json` (script `"wrapped:generate": "ts-node-dev --transpile-only --exit-child --no-notify scripts/generateWrapped.ts"`), root `package.json` (`"wrapped:generate": "cd src/server && yarn wrapped:generate"`), `AGENTS.md`
- Test: `src/server/__tests__/wrappedGenerate.test.ts`

**Interfaces:**
- Consumes: every metric function from Tasks 2–4; `assertWrapped`, `WRAPPED_VERSION`; `confirm`, `getDbHost`, `parsePosInt` from `scripts/seedActorGraph`.
- Produces: `parseArgs(argv: string[]): { year: number; yes: boolean; out: string }` (default `out` = `src/client/data/wrapped<year>.json` resolved from the repo root); `buildWrapped(tx: Tx, year: number): Promise<Wrapped>`; `serialize(w: Wrapped): string` (keys sorted recursively, 2-space indent, trailing newline).

- [ ] **Step 1: Write the failing tests:**
  - `parseArgs reads --year, --yes and --out` and rejects unknown flags (exit like `enrichFilms.parseArgs`).
  - `serialize sorts keys at every depth` — `serialize({b:1,a:{d:1,c:2}} as never)` === `'{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}\n'`.
  - `buildWrapped is deterministic` — on the ranking fixture, two runs give identical `serialize` output.
  - `buildWrapped runs in a read-only transaction` — inside it, an `INSERT` into `"Users"` rejects with SQLSTATE `25006`.

- [ ] **Step 2: Run** `cd src/server && yarn vitest run __tests__/wrappedGenerate.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** `generateWrapped.ts`: print `Target DB: <getDbHost()>`, `confirm()` unless `--yes`; `db.transaction(async (tx) => { await tx.execute(sql\`SET TRANSACTION READ ONLY\`); return buildWrapped(tx, year); })`; `assertWrapped`; write `serialize(w)`; print the slide count and `dataThrough`. Never print the database URL.

- [ ] **Step 4: Run** the test, then the full server suite `cd src/server && yarn test:lite` and `yarn lint` at the root — Expected: all PASS.

- [ ] **Step 5: Generate against production**: `yarn wrapped:generate --year 2026` (answer the prompt after checking `Target DB:` names the prod pooler user). Expected: file written, `dataThrough` ≥ `2026-12-23`. Spot-check against the mockup: hours ≈ 18,108, ratings 8,699, rewatches 1,981, FOTY No. 1 "You Can See Everything", hater No. 1 "Madden". A mismatch is a query bug: fix the metric and its test before going on.

- [ ] **Step 6: AGENTS.md** — under *Architecture*, add: Wrapped reads a generated, committed file (`yarn wrapped:generate --year YYYY`, after the diary backfill), an exception to "every client-facing endpoint is a DB query"; the file is checked by `assertWrapped` and written with sorted keys.

- [ ] **Step 7: Commit** `feat(wrapped): yarn wrapped:generate and the 2026 data file (bpdiscord-jc8m.2)`; then the AGENTS.md self-review gate (`/simplify`, `/code-review`), quality gates, push, PR referencing `bpdiscord-jc8m.2`.
