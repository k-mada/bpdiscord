# MFL rebuild (`/mfl-new`) — design

Status: draft for approval · 2026-12-03

## Intent

The current MFL pages depend on an editor entering every film's points by hand (`MFLScoringTally`). An unmerged attempt at a weekly/current split guessed Vulture's update day (Tuesday noon ET) and was wrong for about one update in four: real updates fell on Fri, Wed and Thu too, and Vulture scores data through the preceding Sunday, not the update day.

The rebuild makes MFL **turnkey**: Vulture's public leaderboard feed, Box Office Mojo and award results are ingested automatically, and every number on the page is derived from those observations. A person sets a roster once; the site can then compute that roster's points at any date, per update or right now.

The page deliberately shows **less** than a full analytics view would: a dense page buries the reader. Five things only:

1. Our mini-league's current standings: each member's official Vulture score beside the points they have gained since that update.
2. Each member's split of box office vs. awards points, now and at every past update.
3. Movement vs. the previous update (▲2, ▼1).
4. A history chart of each member's points across updates.
5. Upcoming award events.

## Goals, non-goals, anti-goals

**Goals**
- No manual data entry in the normal week. Ingest runs on a schedule.
- Ingested data is empirical and kept raw, so a new view is a new query, not a new ingest.
- Admin can correct any ingested fact without editing the fact itself.
- The current `/mfl` keeps working, untouched, until cutover. The new version lives at `/mfl-new`.
- Every PR ends at a point the owner can open `/mfl-new` and assess. A moviemaestro PR is the one exception: it ships inert (nothing calls it yet) and is verified by its own tests; the bpdiscord PR that follows it is the stopping point.
- Users keep creating extra rosters with the existing My Picks editor; `/mfl-new` scores them in Sicko Mode.

**Non-goals**
- Showing all ~31k Vulture players, global rankings, "biggest week" trophies, commentary, or any view beyond the five above. (We store all players; we don't show them.)
- Critics (Metacritic, scored 2027-01-04) and Letterboxd (2027-03-01) points as first-class features. They are one-off events; they appear as their own slice in the breakdown when they land, nothing more.
- Removing the old MFL tables and code. That is a separate cutover change after `/mfl-new` is accepted. Cutover retires only the manual-scoring parts (`MFLScoringTally`, `MFLScoringMetrics`, the scores admin, the old standings). `MFLFilms`, `MFLRosters`, `MFLUserPicks` and the My Picks editor stay: Sicko Mode depends on them.

**Anti-goals** (failure even if it works)
- A dense page that shows everything and makes nothing stand out.
- Weekly numbers that disagree with Vulture's published leaderboard. Vulture's totals are the authority for "weekly"; our derivation must reconcile to them, not compete with them.
- An ingest that silently stops. A failed run must be visible to an admin.

## Constraints

- **Architecture:** scraping and parsing live in **moviemaestro** (Python, Railway), not the Node server. AGENTS.md rule; also where the parsing tooling is strongest.
- **Scheduling:** moviemaestro has no scheduler. A **Vercel Schedule** (Pro plan; Schedules replace the legacy Cron Jobs) calls a bpdiscord endpoint, which uses the existing job-handoff pattern (insert job row → POST worker with `WORKER_SHARED_SECRET` → worker updates the row).
- **Vulture feed** (unofficial, may change without notice): `https://www.vulture.com/static/leaderboard/production/cmuec30my000h3b7egrtm2p6h.json`, gzip, ~1.1 MB / 8 MB raw. The URL stayed fixed from Oct 23 to Dec 3; the content changes. Fallback: discover the URL from `https://www.vulture.com/movies-league` page HTML. Each row: `displayName`, `leagueName`, `score`, `movies` (one comma-joined string, titles containing commas are double-quoted — needs a CSV-aware parser), `ranking`, `isVultureStaff`, `isPodcaster`. Three rows have no `movies`.
- **Our league** is every player whose `leagueName` (trimmed) is `bigpicdiscord` — 19 players on 2026-12-03.
- **Film pool and prices** are exactly Vulture's. `MFLFilms` already holds them. Prices are not a scoring input; they power points-per-price stats and the $100 budget for user-built (Sicko Mode) rosters.
- **History before our first capture** must be rebuilt (see below). The Wayback Machine holds the feed for 2026-10-23, 11-18 and 11-25; those three captures are reconciliation checks for the rebuild (milestone 5), not its source.
- PRs ≤ ~10 files / ~400 added lines; each stopping point may be a moviemaestro PR plus a bpdiscord PR.

## Key findings this design rests on

1. **Per-film official points are solvable from player totals.** Each roster is an equation (sum of its films' points = score). On the 2026-12-03 feed: 30,953 equations, 225 films, rank 221, max residual 3.6e-11, so every solved value is an exact integer. The rank deficit is films whose points can't be separated (never owned, or only ever owned together); it never affects any roster's total.
2. **History = current roster × per-film points at that date.** A player's score at any update equals the sum of their films' points at that update. It is exact because Vulture only lets you draft films that have not yet earned points, so a film's points before your draft are always 0. History before our first capture can therefore be rebuilt from dated facts.
3. **Rosters never change.** Comparing the 2026-10-23 Wayback feed with 2026-12-03: 30,117 players present in both under the same name and league, **0** roster changes. Finding 2 therefore holds with each player's single roster.
4. **Names and leagues do change.** 107 name+league keys from Oct 23 are gone by Dec 3; 100 of them reappear with the identical film set under a new league (mostly people fixing their league via Vulture's form) or a new display name. Film sets are not globally unique (29,516 unique among 30,955 players; 17 of 19 in our league), so neither name nor film set alone is a stable key.
5. **Vulture update dates so far:** 2026-10-02, 10-06, 10-13, 10-20, 10-28, 11-03, 11-10, 11-17, 11-24, 12-03. Only one cutoff is known: the 12-03 update scored through 11-29 (the preceding Sunday).
6. **Rebuild inputs.** Any player's total at any date follows from: score cutoffs (a "scored through" date per update; an update may come more than once a week), rosters, the rules in force on that date, daily domestic box office plus the weekend No. 1 chart, award nominations and wins with announcement dates, the Metacritic score on 2027-01-04 and the Letterboxd rating on 2027-03-01, release dates (eligibility), the roster-title ↔ film mapping, and Vulture's manual corrections. Box office must be the figure known at the cutoff (Sunday estimates are later replaced by actuals), so a rebuild from today's figures can differ by a few points; only snapshots reveal which figure Vulture used.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **1 (chosen)** | moviemaestro does all ingest; a Vercel Schedule triggers it through the existing job handoff | Fits the architecture rule and Python's parsing strengths; a stopping point is often two PRs across two repos (worker deploys first, inert until bpdiscord calls it) |
| 2 | Everything in Node on a Vercel Schedule | One repo per stopping point; reverses the "no scraping in Node" decision and puts HTML parsing in the API tier |
| 3 | Hybrid: Node fetches the Vulture JSON, worker scrapes BOM/Wikipedia | First milestone ships in one repo; two ingest homes, two failure modes |

The owner chose 1. On member identity the owner chose **league membership from Vulture** (everyone in `bigpicdiscord`, shown by Vulture display name; site users may optionally claim their name) over requiring site accounts.

## Design

### Data layers

Store observations; derive everything else.

| Layer | Holds | Mutability |
|---|---|---|
| **Raw** | Every fetched source payload, gzip, with URL, fetch time, content hash. Supabase Storage bucket plus an index table. | Append-only |
| **Facts** | Normalized observations parsed from raw | Re-parse from raw on a parser fix; never hand-edited |
| **Overrides** | Admin corrections, as their own rows | Admin-editable |
| **Rules** | Vulture's scoring rules as data | Edited when Vulture changes a rule |
| **Derived** | Per-film points by date and category, roster totals, ranks | Recomputed from facts + overrides + rules after every ingest |

### Tables (new, prefixed `mflv_`; old MFL tables untouched)

Facts
- `mflv_snapshots` — one row per captured Vulture feed: `id`, `fetched_at`, `vulture_updated_on` (the "Updated <date>" on the page, when available), `content_hash` (unique — a refetch of unchanged content is a no-op), `raw_ref`, `source` (`live` / `wayback`).
- `mflv_players` — one row per Vulture player across the season: surrogate `id`, current `display_name`, current `league_name`, `films text[]` (fixed), plus an alias history of past names and leagues. A snapshot row is matched to a player by exact display name + film set first, then by display name alone, then by film set alone when that film set is unique in the snapshot; anything still ambiguous creates a new player and is listed for admin merge.
- `mflv_snapshot_players` — every player row per snapshot: `snapshot_id`, `player_id`, `display_name`, `league_name`, `score`, `ranking`, staff/podcaster flags, as observed. ~31k rows per snapshot.
- `mflv_box_office` — `(film, date)` → cumulative domestic gross, plus weekend chart rank where applicable. Source: Box Office Mojo.
- `mflv_award_events` — `id`, `name`, `kind` (`nominations` / `winners`), `announced_on`, `season`. Parsed from the scoring calendar on Vulture's hub page (`vulture.com/movies-league`), which lists each event with its category groups and point values. This replaces `MFLScoringMetrics.award_date` / `is_event_dated` (#318) for the new version; those columns stay for the old `/mfl` and retire at cutover.
- `mflv_award_results` — `event_id`, `category`, `nominee_text`, `film`, `is_win`, `source`. Source: Wikipedia.

Identity
- `MFLFilms.vulture_title` — new nullable unique column (additive; old code ignores it). Maps Vulture's title strings to our `film_slug`. Unmapped titles are reported, not dropped.
- `mflv_member_claims` — `lbusername` ↔ `display_name`. Optional; links a site account to its Vulture entry so Sicko Mode rosters and profile link sit beside it.

Rules
- `mflv_box_office_rules` — $1M = 1 point; threshold bonuses (25M +10, 50M +15, 75M +15, 100M +20, 125M +15, 150M +15, 175M +15, 200M +25); +20 per weekend at No. 1. Eligibility: released on/after 2026-10-02.
- `mflv_award_category_points` — `(event_id, category)` → points, separate for nomination and win. Parsed from the same hub-page calendar ("Nomination in the following categories: 15 points" + category list), so rules are ingested once per season, not entered per event; admin overrides cover parse misses.

Overrides
- `mflv_overrides` — typed corrections: a box-office value for `(film, date)`, an added/suppressed award result, a manual film↔title mapping, and a per-film points adjustment for the box-office or awards category at an update. Each carries who, when and why. Derivation applies overrides over facts by precedence; facts stay as parsed.
- **Disagreement policy:** Vulture's official number is what the page shows. When a film's rebuilt box-office or awards points disagree with Vulture's solved per-film points, the reconciliation report flags it, and an admin resolves it with a per-film points adjustment in that category. The flag stays visible until resolved.

Updates
- `mflv_updates` — Vulture's official update calendar: `as_of`, `score_cutoff`, `cutoff_source` (`assumed` / `confirmed` / `manual`), `snapshot_id` (null when rebuilt). Past dates are seeded once from finding 5. `as_of` for a live snapshot is the "Updated <date>" text on the hub page, falling back to the fetch date in ET.
- **Cutoff policy:** default `score_cutoff` = the Sunday on or before the day before `as_of` (matches the one known case). Milestone 5 tests this against the three snapshots we hold (Oct 20, Nov 17, Nov 24 updates) by comparing derived vs. solved per-film points at candidate cutoffs; the rule that reconciles wins and is marked `confirmed`. Admin can set any update's cutoff by hand.

Derived (recomputed by the worker after each ingest)
- `mflv_film_points` — `(film, as_of_date)` → `box_office`, `awards`, `critics`, `audience`, `total`, `basis` (`official` / `derived`), for every update date plus "now".
- `mflv_reconciliation` — per update with a real snapshot: per film, solved-official points vs. our derived points, and the difference.

### Derivations

- **Weekly (official) totals** at an update with a snapshot: solve per-film points from that snapshot (least squares, round to integers, reject the solve if residual > 0.5 on any row). Split each film's official total into box office (from rules × `mflv_box_office` at the cutoff) and awards (official − box office − critics − audience). A negative residual is a reconciliation failure, flagged.
- **Weekly totals at a rebuilt update**: derived from facts at that update's cutoff.
- **Current totals**: official per-film points at the latest update **plus** derived gains since its cutoff (new grosses, new weekend No. 1s, award results announced after the cutoff).
- **Box office series:** Vulture's rules say domestic gross per Box Office Mojo, $1M = 1 point, plus 20 points per week at No. 1. Which BOM figure (daily cumulative vs. weekend actuals) and which chart (weekend vs. weekly) decide it is settled empirically in milestone 3: compute each candidate at the captured snapshots and keep the one whose box-office points never exceed the solved official total for box-office-only films (films with no award results). Until then the split is labelled provisional.
- **Roster total** at any date = Σ its films' points at that date. Applies equally to Vulture rosters and Sicko Mode rosters.
- **League membership** is per update: a player counts in an update's standings if their league that update is `bigpicdiscord` (latest snapshot for rebuilt dates). A player who fixed their league late still gets full history, since their score is roster × points.
- **Rank and movement**: competition rank within the league (and within Sicko Mode) at each update; movement = previous update's rank − current rank.

### Ingest jobs (moviemaestro)

| Job | Trigger | Does |
|---|---|---|
| `vulture_snapshot` | Schedule, hourly every day (an unchanged feed costs one fetch and a hash compare) | Fetch feed; if hash is new, store raw + players, register/attach `mflv_updates`, solve, recompute derived |
| `box_office` | Schedule, daily | BOM daily/cumulative grosses for every in-pool film released since 2026-10-02; weekend chart on Mon. Recompute derived |
| `awards` | Schedule, daily; manual trigger | Parse Wikipedia pages for events announced in the last N days; map nominees to films; recompute derived |
| `backfill` | Manual, once | Wayback snapshots; BOM history from 2026-10-02; Wikipedia results for past events; rebuild all update dates |
| `recompute` | After any job or override | Rebuild derived tables only |

Each job writes a row to a new `mflv_jobs` table (status/phase/errors), reusing the `refresh_jobs` pattern; the admin page shows the latest run of each.

### API (bpdiscord, all under `/api/mfl-new`, public reads unless noted)

- `GET /standings?rankBy=official|current` — league rows: rank, movement, display name, claimed `lbusername` if any, official total, gain since the update, current total, box-office / awards / critics / audience split for both, as-of and cutoff dates. Every row carries both numbers; `rankBy` only picks the ordering.
- `GET /history` — update dates and, per member per date, the total and its box-office / awards / critics / audience split.
- `GET /events/upcoming` — events with `announced_on ≥ today`, with max points.
- `GET /members/:playerId` — roster with per-film points and split (keyed by `mflv_players.id`, not the mutable display name).
- `GET /sicko?rankBy=…` — same row shape as standings, for non-official `MFLRosters`, scored the same way. A site user's `is_official` roster is ignored by `/mfl-new` (their Vulture entry is official); it keeps working on the old `/mfl`. Every `MFLFilms` row must carry a `vulture_title`; an unmapped slug is an admin-report error, not a silent 0.
- Admin (`authorizeAdmin`): override CRUD, title mapping, manual job triggers, job status, reconciliation report.
- `POST /internal/schedule/:job` — Vercel Schedules path target, authenticated by the `Authorization: Bearer <CRON_SECRET>` header that Vercel sends. Vercel does not retry and runs can overlap, so every scheduled job is single-flight and idempotent.

### Page (`/mfl-new`)

```
 MFL · bigpicdiscord                 Vulture update Dec 3 · scored through Nov 29
 Rank by: [ Official | Current ]

  #   Δ    Member              Official   This week   Current   ███ box office ░░░ awards
  1   ▲2   The Squire             1,055        +35      1,090   ████████████░░░░
  2   —    suzukisan026             906        +60        966   ██████░░░░░░░░
  3   ▼1   spiked                   903         +5        908   ███████████░░
  …

 Points over time                      Upcoming awards
 [line chart, one line per member,     Dec 4  Critics' Choice noms   ≤15
  hover/focus highlights one]          Dec 8  Golden Globe noms      ≤20
                                       …
 Sicko Mode ›
```

"This week" is the derived gain since the update's cutoff; Official is Vulture's number. Clicking a member opens their roster with per-film split and a box-office vs. awards chart of their points across updates. Sicko Mode is a second tab or page with the same table. Uses existing `letterboxd-*` tokens and `type-*` roles; chart follows the repo's a11y rules.

## Milestones (each ends testable at `/mfl-new`)

| # | Stopping point — what the owner can check | Repos |
|---|---|---|
| 1 | Live snapshot ingest + schedule + job status. `/mfl-new` lists the league from the latest snapshot: rank, name, official total. Matches Vulture's leaderboard | worker, app |
| 2 | Per-film solve + title mapping. Member roster view with per-film official points; movement vs. the previous live snapshot (empty until the second live capture) | worker, app |
| 3 | BOM ingest + rules + box-office overrides. Box office / awards split bars; "This week" column with box-office gains | worker, app |
| 4 | Award events + Wikipedia results + award overrides. Upcoming events list; "This week" includes award gains; rank by Official / Current | worker, app |
| 5 | Backfill (BOM history, past award results, import of the three Wayback snapshots) + rebuilt updates + reconciliation report with flags and per-film admin adjustments. History chart from Oct 2 with the box-office / awards split; movement on every update | worker, app |
| 6 | Sicko Mode on `/mfl-new` | app |
| — | Cutover (separate, later): `/mfl` → new page; retire the manual-scoring parts only | app |

The official-vs-this-week comparison lands at 3–4, ahead of history, because history can be rebuilt at any time (finding 2) and the comparison cannot. Any milestone that exceeds the PR size limit splits only where each half still changes something visible at `/mfl-new`.

## Calls made by the designer (owner may overrule)

- Prefix `mflv_` for new tables; old tables untouched except the additive `MFLFilms.vulture_title`.
- Store all ~31k players per snapshot (~800k rows/season); show only our league.
- Critics/audience shown only as extra slices when non-zero.
- Weekly view is Vulture's official numbers when a snapshot exists; derived numbers never replace them.
- Cutoff rule, box-office series and No. 1 chart are decided by reconciliation against captured snapshots, not assumed.
- Player identity is a surrogate id with name/league aliases, matched as described above.
- Sicko Mode keeps today's rule (non-official rosters only); a site user's official roster is ignored by `/mfl-new`.
- Official and current totals show side by side; the toggle only changes the ranking order.
- Award rules are parsed from the Vulture hub page once per season; per-event results are parsed from Wikipedia.

## Left to the builder

- Exact table columns, indexes, RLS, and whether derived tables are materialized views or worker-written tables.
- Solver implementation (numpy `lstsq` is sufficient).
- BOM and Wikipedia page selection and parsing details, retry and throttle policy.
- Schedule cadences within Vercel Pro limits.
- Chart library choice, within existing client dependencies if possible.
