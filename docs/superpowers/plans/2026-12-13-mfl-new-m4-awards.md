# MFL-new M4 — award events, Wikipedia results, award gains, film award breakdown — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ingest the season's award events and category points from Vulture's hub calendar and per-event results from Wikipedia. Add award points gained since the cutoff to "This week" and Current. List upcoming events, and break down each film's award points on `/mfl-new/film/:filmSlug`.

**Architecture:** One moviemaestro job (`awards`) parses the hub calendar into events and category points (insert-only, so Studio edits stick). It then fetches each event's Wikipedia wikitext and replaces that event's `wikipedia` result rows when the revision changes. bpdiscord derives award points **at read time**, as M3 does for box office. It matches result categories to calendar labels and result films to `MFLFilms`, so a Studio fix shows on the next request.

**Tech Stack:** Postgres (Supabase migrations), Drizzle, Express + Vitest, React 19 + Vitest, Python 3.11 + httpx + pytest (moviemaestro).

**Spec:** `docs/superpowers/specs/2026-12-03-mfl-new-design.md` (milestone 4; Tables → `mflv_award_events`, `mflv_award_results`, `mflv_award_category_points`, `mflv_overrides`; Derivations → Current totals). Owner decision 2026-12-13: build M4 ingest before the film page's per-award breakdown (`bpdiscord-uytw.11` keeps the rest of the film redesign). Rank by Official / Current shipped in #342.

## Findings this plan rests on (2026-12-13)

1. **Hub calendar.** `https://www.vulture.com/movies-league` is server-rendered. After "See the calendar below", each event is `<strong>Event name</strong>`, then a date line, then lines of these shapes:
   - "Nomination in the following categories: N points" followed by `➼ Category` lines.
   - "Win in the following categories: N points" followed by `➼ Category` lines.
   - "Nomination for Best Movie for Grown-ups: 10 points" (one category in the line).
   - "Nomination in any other category: 5 points", "Win in any category: 30 points", "Placement on any shortlist: 5 points" (catch-all).
   - Events are separated by "—".
   
   About 26 events, from Gotham nominations (2026-10-27) to the Oscars (2027-03-14). WebFetch is blocked on vulture.com; httpx with the worker UA works.
2. **Wikipedia.** Raw wikitext comes from `https://en.wikipedia.org/w/api.php?action=parse&page=<title>&prop=wikitext|revid&format=json&formatversion=2`.
   - GG, CCA and the Oscars use a wikitable whose cells start with `{{Award category|#color|[[Link|Category]]}}`.
   - The winner is the first bullet, in bold (`'''…'''`; the Oscars also add `‡`). Other nominees are bullets one level deeper.
   - Films are italic links (`''[[Target|Display]]''`). Acting lines read `Person – ''Film'' as Character`. CCA has `{{efn|…}}` footnotes.
   - Critics groups (NYFCC, LAFCA, NSFC, NBR), AARP and the Oscar shortlists use other layouts, which are not verified.
3. **No hub rule covers two nominees from one film in one category.** The old MFL scored each row (`MFLScoringTally`, #338).
4. **Nine events are past** (Gotham nominations through GG nominations). Vulture's solved per-film points minus box office are the awards points it gave. This is the oracle for every guess above (Task G1).

## Decisions this plan makes (spec is silent, or this deviates)

- **Wikipedia is parsed for `{{Award category}}` table pages only.** Each event's page is verified in Task B2. Events whose layout the parser cannot read (critics groups, AARP, Oscar shortlists, and any other) get result rows entered in Studio with `source = 'manual'`. The admin page lists every past event with no results. Cost if wrong: a second parser for heading-and-bullet pages, which is one more B task.
- **Overrides are typed tables edited in Studio**, as in M3: manual rows live in `mflv_award_results` (`source = 'manual'`, never touched by the worker), and suppressions live in `mflv_award_suppressions`. There is no `mflv_overrides` JSON table.
- **Calendar rows are insert-only** (`ON CONFLICT DO NOTHING`). The hub is parsed once per season, as the spec says, and an admin's Studio fix to a date, points or aliases is never overwritten.
- **Category and film matching happen at read time in bpdiscord**, not in the worker:
  - **Category.** Match on `normCategory(result.category)` equals `normCategory(label)` or `normCategory` of any `wiki_categories` alias (one label can cover several Wikipedia categories, e.g. GG "Best Picture (Drama, Musical/Comedy)"). If no label matches, use the event's catch-all row. If there is no catch-all either, the result scores 0 and is flagged.
  - **Film.** Match `coalesce("MFLFilms".award_title, title)` against `film_title` (the display text) or `film_link` (the link target with a trailing ` (… film)` removed). The match ignores case. `award_title` works like `bom_title`.
- **Each nominee row scores**, so two nominees from one film in one category score twice, as #338 does. Task G1's mismatch list proves or disproves this against Vulture. Cost if wrong: count distinct `(event, category, film)` instead, a one-line change in `awardPointsAt`.
- **A winners event scores only the bold rows. A nominations event scores every row on the same page.** One Wikipedia page feeds both events, and `kind` selects the rows.
- **Award gains are dated by `announced_on` against the update day, not the box-office cutoff.** The award window starts at `updateDay(snapshot)` (`vulture_updated_on`, else `captured_at` in ET):
  - An event with `updateDay < announced_on <= today (ET)` counts in "This week".
  - An event with `announced_on <= updateDay` is treated as part of Vulture's official number. Starting the window at the box-office Sunday would count an award announced between that Sunday and the update twice (GG nominations on Mon Dec 7, before the Dec 11 update).
  - Cost if wrong: an award announced on the update day after Vulture scored shows in neither number until the next update. G1's mismatch list checks this.
- **The official split stays as M3 defines it** (`awards = official − clamped box office`). Derived awards at the cutoff are used only for the G1 mismatch flag.
- **Metacritic (2027-01-04) and Letterboxd (2027-03-01) points are out of scope.** They are critics and audience points, not awards. File a follow-up issue **at P1**. After the first Vulture update that includes the Jan 4 score (about Jan 8), `official − box office` also holds critics points. G1's `mismatch` then flags nearly every film, and the split bar shows critics points as awards.

## Global Constraints

- League: `btrim(league_name) = 'bigpicdiscord'` (`MFL_LEAGUE_NAME`), exact case. Read only `load_status = 'complete'` snapshots. Latest is the max `last_seen_at`. Cutoff comes from `scoreCutoff()` (M3).
- Season key: `'2026-27'` (`MFL_SEASON = "2026-27"` in both repos).
- Event identity: `(season, name, kind)`, where `name` is the hub title with a trailing " Nominations" removed:
  - "Gotham Awards Nominations" → `('Gotham Awards', 'nominations')`.
  - "Gotham Awards" → `('Gotham Awards', 'winners')`.
  - "The Oscars" → `('The Oscars', 'winners')`.
  - "Oscar Shortlists" → `('Oscar Shortlists', 'nominations')`.
- Catch-all rows have `label = '*'`.
- `normCategory(s)`:
  1. Lowercase.
  2. Replace `–—-/&(),` with a space, and drop `'` and `.`.
  3. Remove a leading `best ` and any `motion picture` or `film` word.
  4. Collapse whitespace and trim.

  Defined once in bpdiscord `src/shared/utilities.ts`. The worker does not normalise.
- Wikipedia requests:
  - UA `moviemaestro/1.0 (+https://www.thebigpicdiscord.com)`.
  - One request at a time, ≥1 s apart, 20 s timeout, `maxlag=5`.
- moviemaestro writes `mflv_award_*` with the service role. bpdiscord only reads them. New tables are prefixed `mflv_`, with RLS on and no policies.
- Old `/mfl` unchanged. `MFLFilms` gains only the additive `award_title`.
- Branches (each from `main` after the previous PR merges; never stack):
  - `feat/mfl-new-awards-schema-bpdiscord-uytw.4` (A)
  - `feat/mfl-award-parsers-bpdiscord-uytw.4` (B, moviemaestro)
  - `feat/mfl-awards-job-bpdiscord-uytw.4` (C, moviemaestro)
  - `feat/mfl-new-awards-job-bpdiscord-uytw.4` (D)
  - `feat/mfl-new-award-derivation-bpdiscord-uytw.4` (E1)
  - `feat/mfl-new-award-gains-bpdiscord-uytw.4` (E2)
  - `feat/mfl-new-film-awards-bpdiscord-uytw.4` (F)
  - `feat/mfl-new-award-flags-bpdiscord-uytw.4` (G)
- PR limits: ≤ ~10 files / ~400 added lines; description ≤ ~200 words per template.
- Comments: none by default; never more than 2 consecutive non-JSDoc lines.
- Self-review: `/simplify` then `/code-review` before each PR.
- Client:
  - `letterboxd-*` tokens, `type-*` roles, jsx-a11y at `error`.
  - Reuse `DataTable`, `Spinner`, `MflNewDetailShell`, `useMflNewDetail`, `formatMonthDay`.
- Update `AGENTS.md` in the PR that changes what it states.
- Tests:
  - Server: `cd src/server && NODE_ENV=test npx -y node@24 ./node_modules/.bin/vitest run <file>`.
  - Client: `cd src/client && npx -y node@24 ./node_modules/.bin/vitest run <name>`.
  - Worker: `uv run pytest <file>`.

## Review Focus

1. **A Wikipedia page that exists before the announcement** (a stub with empty categories), or that is edited mid-announcement. The event keeps zero rows or a partial set, then fills on a later run. A shrinking revision never deletes manual rows. → C1 test.
2. **A category name that matches no calendar label in an event with no catch-all.** It scores 0, never a guessed value, and the category is flagged once per event. → E1 test, G1 test.
3. **A film whose Wikipedia title differs from `MFLFilms`** ("Ebenezer" vs "Ebenezer: A Christmas Carol", or a link target with "(2026 film)"). Either an `award_title` fix or the link-target match scores it. Until then it shows as unmatched. → E1 test, G1 test.
4. **An event announced after the cutoff but before today, with results not ingested yet.** "This week" shows only box office. It is not an error, and it rises after the next run. → E1 test.
5. **A suppressed result, or a manual row for an event the parser also reads.** A suppression removes exactly that `(event, category, nominee)`. A manual row adds to the parsed rows, and the worker's replace step does not delete it. → C1 test, E1 test.

---

## PR A — schema (bpdiscord)

### Task A1: migration and Drizzle schema

**Files:**
- Create: `supabase/migrations/<timestamp>_mflv_awards.sql` (write the file directly; `supabase migration new` hangs here)
- Modify: `src/server/db/schema.ts`, `src/server/__tests__/setup.ts` (`cleanDatabase` truncates the new tables), `AGENTS.md`
- Test: `src/server/__tests__/mflvAwardsSchema.test.ts`

**Interfaces — Produces** (SQL, mirrored in Drizzle):

- **`mflv_award_events`**
  - Columns:
    - `id serial PK`
    - `season text NOT NULL CHECK (season ~ '^[0-9]{4}-[0-9]{2}$')`, `name text NOT NULL`
    - `kind text NOT NULL CHECK IN ('nominations','winners')`
    - `announced_on date NOT NULL`
    - `wiki_page text` (nullable; null means manual entry)
    - `wiki_revid bigint` (the last revision ingested)
    - `results_fetched_at timestamptz`
  - `UNIQUE (season, name, kind)`.
- **`mflv_award_categories`**
  - Columns:
    - `event_id int NOT NULL REFERENCES mflv_award_events ON DELETE CASCADE`
    - `label text NOT NULL` (Vulture's text, or `'*'` for the catch-all)
    - `points int NOT NULL CHECK > 0`
    - `wiki_categories text[] NOT NULL DEFAULT '{}'` (Studio aliases)
  - `PK (event_id, label)`.
- **`mflv_award_results`**
  - Columns:
    - `id bigserial PK`
    - `event_id int NOT NULL REFERENCES mflv_award_events ON DELETE CASCADE`
    - `category text NOT NULL`, `nominee_text text NOT NULL`
    - `film_title text`, `film_link text`
    - `is_win boolean NOT NULL`
    - `source text NOT NULL CHECK IN ('wikipedia','manual')`
    - `note text`
    - `created_at timestamptz NOT NULL DEFAULT now()`
  - `UNIQUE (event_id, source, category, nominee_text)` (`mflv_award_results_nominee_key`): it blocks a double insert and serves the worker's replace. No film-title indexes: the tables are small. The worker drops duplicate parse rows before insert.
- **`mflv_award_suppressions`**
  - Columns:
    - `event_id int REFERENCES mflv_award_events ON DELETE CASCADE`
    - `category text`, `nominee_text text`
    - `reason text NOT NULL`, `created_by text NOT NULL`
    - `created_at timestamptz NOT NULL DEFAULT now()`
  - `PK (event_id, category, nominee_text)`.
- **`"MFLFilms".award_title text`** (nullable), plus `CREATE UNIQUE INDEX mfl_films_award_key ON "MFLFilms" (lower(coalesce(award_title, title)))`.
- **`mflv_jobs.kind`** CHECK adds `'awards'`, plus `CREATE UNIQUE INDEX mflv_jobs_one_running_awards … WHERE status = 'running' AND kind = 'awards'`.
- RLS on for every new table, no policies.

- [ ] **Step 1: Write the failing test** `mflvAwardsSchema.test.ts` (`db.execute`, `beforeEach(cleanDatabase)`):
  - `"rejects a duplicate event per season, name and kind"` → `23505`.
  - `"rejects a non-positive category points value"` → `23514`.
  - `"deleting an event cascades categories, results and suppressions"`.
  - `"allows one running awards job beside running snapshot and box_office jobs"`: a second running `awards` → `23505`.
  - `"rejects two MFLFilms sharing an award key, ignoring case"`: film A `title='Ebenezer'`, film B `award_title='ebenezer'` → `23505`.
- [ ] **Step 2:** Run `mflvAwardsSchema`. Expected: FAIL (relation does not exist).
- [ ] **Step 3:** Write the migration and run `supabase db reset` (local). Mirror the schema in `schema.ts`. Give the owner this prod check before merge: `SELECT lower(coalesce(award_title,title)) k FROM "MFLFilms" GROUP BY 1 HAVING count(*)>1` → 0 rows.
- [ ] **Step 4:** Run the test, then the full server suite. Expected: PASS.
- [ ] **Step 5:** Update AGENTS.md:
  - the `mflv_*` notes (what each table holds; manual rows and suppressions are Studio-edited; `award_title` works like `bom_title`);
  - the `kind` list.
  
  Commit this plan file with the PR, and open PR A. **Apply the migration before PR C merges.**

---

## PR B — parsers (moviemaestro)

### Task B1: hub calendar parser

**Files:**
- Create:
  - `app/mfl/award_calendar.py`
  - `tests/fixtures/vulture_hub_calendar.html` (the hub page cut to the calendar block, fetched with the UA)
- Test: `tests/test_award_calendar.py`

**Interfaces — Produces:**
- `class CalendarFormatError(ValueError)`
- `@dataclass(frozen=True) class CalendarCategory: label: str; points: int` (`label == "*"` for a catch-all)
- `@dataclass(frozen=True) class CalendarEvent: name: str; kind: Literal["nominations","winners"]; announced_on: date; categories: tuple[CalendarCategory, ...]`
- `parse_calendar(html: str) -> list[CalendarEvent]`:
  - Raises `CalendarFormatError` when "See the calendar below" is absent, or when an event has no categories or no date.
  - The name and kind follow the Global Constraints rule.
  - A label keeps Vulture's text after `➼`, trimmed.
  - "Nomination for X: N points" gives label `X`.
  - "any other category", "any category" and "any shortlist" give `*`.

- [ ] **Step 1: Write failing tests:**
  - `test_parses_every_event`: `len(events) >= 26`. The first event is `("Gotham Awards", "nominations", date(2026,10,27))`. `("The Oscars","winners")` is dated `2027-03-14`.
  - `test_gotham_nomination_points`: `Best Feature` → 15 and `Best Screenplay` → 10.
  - `test_single_category_line_and_catch_all`: AARP nominations → `{"Best Movie for Grown-ups": 10, "*": 5}`.
  - `test_any_category_win_is_catch_all`: Directors Guild Awards winners → `{"*": 30}`.
  - `test_missing_calendar_raises`: `"<html></html>"` → `CalendarFormatError`.
- [ ] **Step 2:** `uv run pytest tests/test_award_calendar.py`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement with the stdlib `html.parser` (no new dependency). Flatten the block to text lines, then read them as a line-state machine.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task B2: Wikipedia award-table parser

**Files:**
- Create:
  - `app/mfl/award_wikitext.py`
  - `tests/fixtures/wiki_84th_golden_globe_awards.wikitext`, `tests/fixtures/wiki_32nd_critics_choice_awards.wikitext`, `tests/fixtures/wiki_98th_academy_awards.wikitext` (real pages from the API, each cut to the lead and 3 categories, one an acting category)
- Test: `tests/test_award_wikitext.py`

**Interfaces — Produces:**
- `@dataclass(frozen=True) class WikiNominee: category: str; nominee_text: str; film_title: str | None; film_link: str | None; is_win: bool`
- `parse_award_tables(wikitext: str) -> list[WikiNominee]`:
  - Returns `[]` when the page has no `{{Award category` cells. That is not an error: a stub page before the announcement has none.
  - A category's display text is the template's last argument with link markup removed.
  - Remove `{{efn…}}`, `<ref…/>`, `<ref…>…</ref>` and `{{double-dagger}}` before parsing.
  - `nominee_text` is the bullet line as plain text.
  - The film is the first italic run. Its display text goes to `film_title`; the link target, without a trailing ` (… film)`, goes to `film_link`.
  - `is_win` is true when the line's main text is bold or carries `‡`.

- [ ] **Step 1: Write failing tests:**
  - `test_globe_drama_picture_nominees`: the category is `"Best Motion Picture – Drama"`. It holds ≥5 nominees, each with a `film_title`. No row is a win, because the nominations were announced before the ceremony.
  - `test_oscars_winner_is_bold`: 98th Best Picture has exactly one `is_win` row.
  - `test_acting_line_takes_film_not_person`: the nominee text starts with the actor's name, and `film_title` is the italic film.
  - `test_link_target_drops_film_suffix`: `''[[Ebenezer (2026 film)|Ebenezer]]''` → `film_title="Ebenezer"`, `film_link="Ebenezer"`.
  - `test_efn_footnote_removed`: no row text contains `efn` or `<ref`.
  - `test_stub_page_is_empty`: `"'''The 99th Academy Awards''' will…"` → `[]`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with regex over lines (no `mwparserfromhell`, so no new dependency). Inside a cell, a bullet's depth is the number of leading `*`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Page survey.** For every hub event, resolve its Wikipedia title through the API (`action=query&titles=…&redirects`), then run the parser on the live wikitext. Record the result in `WIKI_PAGES: dict[str, str]` in `app/mfl/award_wikitext.py`, keyed by event `name`, with only the titles whose parse gives ≥1 row or that are a known future table page (for example `"99th Academy Awards"`). Put the survey table in the PR body: event, page, rows parsed, and "manual" for the rest. Commit and open PR B.

---

## PR C — awards job (moviemaestro)

### Task C1: job and endpoint

**Files:**
- Create: `app/mfl/awards_job.py`
- Modify: `app/main.py` (`POST /mfl/awards`, the same shape as `/mfl/box-office`), `AGENTS.md`
- Test: `tests/test_awards_job.py`, `tests/test_awards_endpoint.py` (use `tests/fakes.py` the way `test_box_office_job.py` does)

**Interfaces:**
- Consumes: `parse_calendar`, `parse_award_tables` and `WIKI_PAGES` from B; the A1 tables; `JobState`.
- Produces:
  - `MFL_SEASON = "2026-27"`, `HUB_URL = "https://www.vulture.com/movies-league"`.
  - `async def run(supabase, job_id, *, http=None, sleep=asyncio.sleep, today=None) -> None`, in two phases:
  - One phase, `awards` (the admin panel shows one phase per kind), counters `events`, `categories`, `drift`, `fetched`, `unchanged`, `rows`.
    1. **Calendar.** Fetch the hub and parse it.
       - Insert events with `ON CONFLICT (season,name,kind) DO NOTHING`. Set `wiki_page` from `WIKI_PAGES` on insert only.
       - Insert categories with `ON CONFLICT (event_id,label) DO NOTHING`.
       - A parsed event or category that differs from the stored row (date or points) is not written. It counts in `drift` and gives one error entry naming the difference, so a Vulture correction is seen and applied in Studio.
       - A `CalendarFormatError` gives one error entry, and step 2 still runs on the stored events.
    2. **Results.** Read events with `wiki_page IS NOT NULL AND announced_on <= today_et` and either `announced_on >= today_et − 14 days` (`REFRESH_DAYS = 14`, the spec's "last N days") or no `wikipedia` rows yet. Order by `results_fetched_at NULLS FIRST`, so no event starves. A page shared by a nominations and a winners event is fetched once per run. For each event:
       - Fetch the parse API.
       - If `revid == wiki_revid`, count it as `unchanged`.
       - If the parser returns `[]`, record no rows and leave `wiki_revid` as it is, so the event is retried.
       - Otherwise, upload the wikitext gzipped to `mflv-raw` at `wikipedia/<event_id>/<revid>.wikitext.gz`. Delete the event's `source='wikipedia'` rows, then insert the new rows: every row for a `nominations` event, only `is_win` rows for a `winners` event. Then set `wiki_revid` and `results_fetched_at`.
       - An HTTP error or a parse exception gives an error entry, and the run continues.
  - Check for a cancel before each fetch. Wait ≥1 s between fetches.

- [ ] **Step 1: Write failing tests:**
  - `test_calendar_inserts_events_and_categories_once`: a second run with an edited fixture (Gotham Best Feature 99) leaves the stored 15.
  - `test_calendar_change_counts_drift_and_keeps_stored_row`.
  - `test_calendar_format_error_still_runs_results`.
  - `test_results_refresh_only_recent_or_empty_events`: an event 30 days old with rows is not fetched; one 30 days old with no rows is.
  - `test_shared_page_fetched_once`: GG nominations and GG winners on one page → one fetch.
  - `test_results_skip_future_and_manual_events`: an event with `announced_on > today`, and an event with `wiki_page = None`, cause no fetch.
  - `test_unchanged_revision_writes_nothing`.
  - `test_stub_page_keeps_revision_for_retry` (Review Focus 1).
  - `test_replace_keeps_manual_rows` (Review Focus 5): a stored `source='manual'` row survives a re-parse.
  - `test_winners_event_stores_only_wins`.
  - `test_cancel_stops_before_next_fetch`.
  - Endpoint: `test_awards_requires_secret` (401), and `test_awards_returns_202`.
- [ ] **Step 2:** `uv run pytest tests/test_awards_job.py tests/test_awards_endpoint.py`. Expected: FAIL.
- [ ] **Step 3:** Implement. `today_et` is `datetime.now(ZoneInfo("America/New_York")).date()`.
- [ ] **Step 4:** Run the full `uv run pytest`. Expected: all pass. Update AGENTS.md (endpoint, tables written, insert-only calendar, the replace rule). Commit and open PR C. Merge only after PR A's migration is applied.

---

## PR D — `awards` job kind (bpdiscord)

### Task D1: trigger, schedule, admin button

**Files:**
- Modify:
  - `src/server/controllers/mflNewJobsController.ts` (`WORKER_PATHS.awards = "/mfl/awards"`, `scheduleAwards`)
  - `src/server/controllers/jobHelpers.ts` (the worker path union)
  - `src/server/routes/mflNewRoutes.ts` (`POST /internal/schedule/awards`)
  - `vercel.json` (schedule `awards`: `"0 5,15 * * *"`, i.e. 00:00 and 10:00 ET: after the evening ceremonies, and after the morning nomination announcements)
  - `src/client/types.ts` (`MflvJobKind` adds `"awards"`)
  - `src/client/components/MflNew/MflNewAdminPanel.tsx` ("Fetch awards" button, last-run line)
  - `AGENTS.md`
- Test: `src/server/__tests__/mflNewJobsController.test.ts`, `src/server/__tests__/mflNewRoutes.test.ts`, `src/client/__tests__/mflNewAdminPanel.test.tsx`

- [ ] **Step 1: Write failing tests:**
  - `"starts awards on /mfl/awards"`.
  - `"a running box_office job does not block awards"`.
  - `"latest jobs returns all three kinds"`.
  - Route test: `/internal/schedule/awards` sits behind `verifyCronSecret`.
  - Panel test: `"Fetch awards triggers awards"` and `"shows the awards counters"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The panel's `KINDS` map takes one entry: `awards: { title: "Awards", label: "Fetch awards", phase: "awards", counters: ["events", "drift", "fetched", "rows"] }`.
- [ ] **Step 4:** Run the server and client suites. Expected: PASS. Update AGENTS.md (API, schedules). Commit and open PR D. After deploy, click "Fetch awards" once. Expected: `events` ≈ 26 and `rows` > 0.

---

## PR E — award gains in "This week" and Current (bpdiscord)

E1 and E2 together pass the PR size limit (~15 files). Ship E1 as its own PR (`feat/mfl-new-award-derivation-bpdiscord-uytw.4`: module and tests, no visible change), then E2 on the branch below.

### Task E1: derivation module

**Files:**
- Create: `src/server/controllers/mflvAwards.ts`, `src/server/__tests__/helpers/awardSeed.ts` (`seedEvent`, `seedCategory`, `seedResult`, `seedSuppression`)
- Modify: `src/shared/utilities.ts` (`normCategory`, `MFL_SEASON`)
- Test: `src/server/__tests__/mflvAwards.test.ts`, `src/server/__tests__/normCategory.test.ts` (there is no `src/shared/__tests__`)

**Interfaces — Produces:**
- `normCategory(s: string): string`, as defined in Global Constraints.
- `interface AwardLine { eventId: number; event: string; kind: "nominations" | "winners"; announcedOn: string; category: string; nominee: string; isWin: boolean; points: number; via: "label" | "catchAll" | "none"; source: "wikipedia" | "manual" }`
- `dbAwardLines(through: string): Promise<Map<string /* film_slug */, AwardLine[]>>`. One SQL statement:
  - Join results to events (`season = MFL_SEASON`, `announced_on <= through`), anti-joined to suppressions **for `source = 'wikipedia'` rows only** (a manual replacement with the same text must still score).
  - Keep `is_win` rows only for winners events.
  - Join to `MFLFilms` on `lower(coalesce(award_title,title)) IN (lower(film_title), lower(film_link))`.
  - Load the categories of those events.
  - Assign points in TS: an exact `normCategory` match on the label or any `wiki_categories` alias first, then `'*'` (`via: "catchAll"`), else `points: 0, via: "none"`.
- `awardPointsAt(lines: AwardLine[], date: string): number`: the sum of `points` where `announcedOn <= date`.
- `interface AwardsWindow { cutoff: string; byFilm: Map<string, AwardLine[]> }` (lines through today)
- `dbAwardsWindow(cutoff: string, today = todayEt()): Promise<AwardsWindow>`. `todayEt(): string` and `updateDay(s): string` are exported from `mflvBoxOffice.ts`, built on its existing `etDate` formatter. Callers pass `updateDay(latest)` as the award cutoff (see Decisions).
- `awardGain(slugs: string[], w: AwardsWindow): number`: points from events with `cutoff < announcedOn` (the lines already stop at today). Repeated slugs count once.

- [ ] **Step 1: Write failing tests:**
  - `normCategory`:
    - `"Best Motion Picture – Drama"` → `"drama"`.
    - `"Best Picture"` → `"picture"`.
    - `"Best Actress in a Motion Picture – Musical or Comedy"` → `"actress in a musical or comedy"`.
    - `"Best Foreign Language Film"` → `"foreign language"`.
  - `"a nominations event scores every nominee row, a winners event only wins"`.
  - `"two nominees from one film in one category score twice"` (Decision; G1 checks it).
  - `"an unmatched category falls back to the catch-all"` → `via: "catchAll"`.
  - `"an unmatched category with no catch-all scores 0"` → `via: "none"` (Review Focus 2).
  - `"a wiki_categories alias maps one label to two Wikipedia categories"`.
  - `"film_link matches when the display text differs"`, and `"award_title maps a differently spelt film"` (Review Focus 3).
  - `"a suppressed result does not score; a manual row does"` (Review Focus 5).
  - `"a suppression does not hide a manual row with the same text"`.
  - `"awardGain counts only events after the cutoff through today"`: events on cutoff, cutoff+1 and today+1 → only cutoff+1.
  - `"an event after the cutoff with no results adds nothing"` (Review Focus 4).
- [ ] **Step 2:** Run `mflvAwards` and `normCategory`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task E2: standings, member and film payloads carry award gains

**Files:**
- Modify:
  - `src/server/controllers/mflNewController.ts`
  - `src/server/controllers/mflNewMembersController.ts`
  - `src/server/controllers/mflNewFilmsController.ts`
  - `src/client/types.ts`
  - `AGENTS.md`
- Test: `src/server/__tests__/mflNewController.test.ts`, `mflNewMembersController.test.ts`, `mflNewFilmsController.test.ts`

**Interfaces:**
- Consumes: E1 `dbAwardsWindow`, `awardGain`, `updateDay`; M3 `splitTitles`, `dbBoxOfficeWindow`.
- Produces:
  - **Per standings row:** `thisWeek` = box-office gain + `awardGain`. Add the new field `currentAwards = awards + awardGain`. `currentTotal = officialTotal + thisWeek` and `currentRank` keep their meaning.
  - **Per roster film and per film payload:** `thisWeek` includes that film's award gain. Add `awardsThisWeek: number | null`.
  - **Null rule unchanged:** all are null while the box-office window is null.
  - Roster titles map to slugs through the existing `MFLFilms` join, so `awardGain` takes slugs. Compute the title → slug map once per request.

- [ ] **Step 1: Write failing tests:**
  - `"current total adds award points announced after the update day"`: Bo has official 100, box-office gain 5, and an owned film with a 15-point nomination the day after the update day. Expect `thisWeek` 20, `currentTotal` 120, `currentAwards = awards + 15`.
  - `"an award announced between the box-office cutoff and the update day does not count again"`.
  - `"award gains rerank current"`: two members tied on official; the one with the award gain gets `currentRank` 1.
  - Member and film: `"a film's thisWeek includes its award gain"`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Fetch `dbAwardsWindow` in the same `Promise.all` as `dbBoxOfficeWindow`.
- [ ] **Step 4:** Run the server suite, then the client suite (types). Expected: PASS.
- [ ] **Step 5: Client.** The SplitBar's current-mode figures read `currentAwards` (`standingsFigures` in `DataTable/columns.tsx`). Add a test in the existing `columns` test: `"current mode splits awards with currentAwards"`. Run it, watch it fail, implement, and run it to pass.
- [ ] **Step 6:** Update AGENTS.md (the standings fields: `thisWeek` now includes award gains; `currentAwards`; the members and films `awardsThisWeek`). Commit and open PR E.

---

## PR F — upcoming events and the film award breakdown (bpdiscord)

### Task F1: `GET /awards/upcoming` and the film's award lines

**Files:**
- Modify:
  - `src/server/controllers/mflNewFilmsController.ts` (`awards: AwardLine[]` on the film payload, newest first, each with `afterCutoff: boolean`)
  - `src/server/controllers/mflvAwards.ts` (`dbUpcomingAwardEvents(today: string, limit = 6)`: `{ name, kind, announcedOn }[]`, `announced_on >= today`, ascending)
  - `src/server/routes/mflNewRoutes.ts` (public `GET /awards/upcoming`)
  - `src/client/services/api.ts`, `src/client/types.ts`
- Test: `src/server/__tests__/mflNewFilmsController.test.ts`, `src/server/__tests__/mflvAwards.test.ts`

- [ ] **Step 1: Write failing tests:**
  - `"upcoming lists today and later, soonest first, at most 6"`.
  - `"film payload lists its award lines with afterCutoff"`.
  - `"a film with no award results has an empty list"`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit.

### Task F2: page sections

**Files:**
- Modify:
  - `src/client/components/MflNew/MflNewPage.tsx` ("Upcoming awards" list under the standings: date via `formatMonthDay`, then the event name, then "nominations" or "winners")
  - `src/client/components/MflNew/MflNewFilmPage.tsx` ("Award points" table: Date, Event, Category, Nominee, Points. An "after cutoff" line shows "This week". An unmatched line shows "—" and the visible note "category not scored")
  - `AGENTS.md`
- Create: `src/client/hooks/useMflNewUpcomingAwards.ts` (async `useEffect` per AGENTS.md; abort in cleanup)
- Test: `src/client/__tests__/mflNewPage.test.tsx`, `src/client/__tests__/mflNewFilmPage.test.tsx`

- [ ] **Step 1: Write failing tests:**
  - `"shows upcoming award events"`.
  - `"hides the upcoming list when there are none"`.
  - `"film page lists award lines with points and a This week marker"`.
  - `"film page shows no award section without lines"`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement with `DataTable` for the award table. **Step 4:** Run the client suite and lint. Expected: PASS, no lint errors.
- [ ] **Step 5:** Update AGENTS.md (`GET /awards/upcoming`; the film payload's `awards`). Commit and open PR F.

---

## PR G — admin award flags (bpdiscord)

### Task G1: award flags and the reconciliation check

**Files:**
- Modify:
  - `src/server/controllers/mflvAwards.ts` (`dbAwardFlags()`)
  - `src/server/controllers/mflNewMembersController.ts` (handler, or a new `mflNewAdminController.ts` if the file passes ~250 lines)
  - `src/server/routes/mflNewRoutes.ts` (`GET /admin/award-flags`, `authenticateToken` + `authorizeAdmin`)
  - `src/client/components/MflNew/MflNewAdminPanel.tsx`
  - `src/client/services/api.ts`, `src/client/types.ts`
  - `AGENTS.md`
- Test: `src/server/__tests__/mflvAwards.test.ts`, `src/server/__tests__/mflNewRoutes.test.ts`, `src/client/__tests__/mflNewAdminPanel.test.tsx`

**Interfaces — Produces:** `interface AwardFlags { missingResults: { name: string; kind: string; announcedOn: string }[]; unscoredCategories: { event: string; category: string; via: "catchAll" | "none"; films: number }[]; unmatchedFilms: { title: string; events: number }[]; duplicateManual: { event: string; category: string; filmSlug: string }[]; mismatch: { filmSlug: string; title: string; derived: number; official: number }[] }`.

- `missingResults`: events with `announced_on <= today` and no non-suppressed result rows.
- `unscoredCategories`: result categories that hold an `MFLFilms` film and scored `via: "none"`, or `via: "catchAll"` in an event that also has named labels. One row per `(event, category)`. A catch-all can hide a missed label (Actor Awards "Male Actor in a Leading Role" scoring 5, not 20), so the admin must see it.
- `unmatchedFilms`: distinct result `film_title` values matching no `MFLFilms` row, **only in categories that score** (by label or catch-all), so TV categories and unscored categories stay out. Ordered by event count descending, at most 50.
- `duplicateManual`: a `manual` row with the same event, `normCategory` and film as a `wikipedia` row. It double counts once Wikipedia catches up.
- `mismatch`: owned films where `|awardPointsAt(lines, updateDay(latest)) − awards| > 2`, largest gap first. `awards` is the M3 split (`official − clamped box office`). The 2-point tolerance absorbs BOM estimate drift (M3 finding 3).
- Admin page hint: "Fix in Studio: add mflv_award_results rows (source manual), add a wiki_categories alias, set award_title, or add a mflv_award_suppressions row."

- [ ] **Step 1: Write failing tests:**
  - `"flags a past event with no results"`.
  - `"flags an unscored category once per event"`.
  - `"lists unmatched result films"`.
  - `"flags a film whose derived awards differ from the official split by more than 2"`, and `"ignores a gap of 2"`.
  - `"flags a catch-all category in an event with named labels"`.
  - `"flags a manual row that duplicates a wikipedia row"`.
  - Route test: `/admin/award-flags` sits behind `authorizeAdmin`.
  - Panel test: `"shows the award flags"`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run both suites. Expected: PASS.
- [ ] **Step 5:** Update AGENTS.md (`/admin/award-flags`). Commit and open PR G.
- [ ] **Step 6: Reconciliation (after deploy).** Read `mismatch` on `/mfl-new/admin`, and add the result to the PR or the issue:
  - If every mismatch is a film with two nominees in one category, switch the Decision to distinct counting (one line in `awardPointsAt`, with a test).
  - If the mismatches are critics-group events, enter those manual rows.

---

## Stopping points

- After PR D: awards are ingested and visible in Studio, and nothing on the page changes.
- After PR E: "This week" and Current include award gains. This is the milestone's spec line.
- After PR F: upcoming events and the film award breakdown. `bpdiscord-uytw.11` then needs only the split bar and the box-office table.
- After PR G and its reconciliation step: the scoring guesses are checked against Vulture. Close `bpdiscord-uytw.4`.
- Follow-ups to file: Metacritic and Letterboxd points (critics and audience); a heading-list Wikipedia parser if the manual entry load proves heavy.
