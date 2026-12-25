# Wrapped 2026 (`/wrapped-2026`) — design

Status: draft for approval · 2026-12-24 · epic `bpdiscord-jc8m`

## Intent

A group "year in film" page for the Big Picture Discord: one scroll through the members' 2026 Letterboxd diary, told as 21 full-screen slides. It is a shared moment for the server at New Year, not a stats tool. The reader should laugh, recognise the group, and want to post the link.

The approved visual design is the mockup at `assets/wrapped-2026/mockup.html` (open it in a browser; it is self-contained apart from Google Fonts and TMDB images). **The mockup is the reference for layout, copy, colour and motion.** This document records what the mockup cannot: data rules, decisions, constraints and the build plan.

## Goals, non-goals, anti-goals

**Goals**
- Live at `thebigpicdiscord.com/wrapped-2026` on **2026-12-25**, when the owner shares it in Discord. The data stops at the last backfill before that; the owner accepts that the last days of December are missing.
- Every number comes from one generated, committed JSON file. No API, no DB query at request time.
- Group numbers only. No member names, avatars or per-member rows anywhere.
- Every slide fits one viewport at desktop sizes (≥ 720 px wide), works on a 320 px phone, and reads correctly with motion off.
- A link-preview card for Discord.

**Non-goals**
- Per-member Wrapped ("your year"). Privacy decision: the solo slide is numbers only for this reason.
- A live or interactive analytics view. Hover tooltips on charts are the only interaction.
- A reusable year-agnostic framework. 2027 may copy this; do not abstract for it now.
- A site navigation link. The page is reached only through the shared URL for now.
- A full-year data refresh after 2026-12-31. The generator stays rerunnable, but no refresh is planned.

**Anti-goals** (failure even if it works)
- Anything that identifies a member: a name, a "top logger", a per-member count.
- A slide that needs scrolling inside itself on desktop, or that breaks the scroll snap.
- A wrong number. A rerun on the same data must give a byte-identical file.

## Constraints

- Deadline: **2026-12-25** (owner shares the link on Christmas Day). Less than a day of build time; see *Build plan outline*.
- Repo rules (AGENTS.md) apply to the generator and renderer code: the 2-line comment ceiling, PRs of about 400 lines. The page itself is a static HTML file (decision of 2026-12-25, below), so the `.tsx` gates (colour tokens, type roles, jsx-a11y) do not reach it; its contrast and a11y were checked by hand on the mockup.
- Data rules from the epic: Discord profiles only (`Users.is_discord`); a 2026 log is `user_diary_entries.watched_on` in 2026; TV is excluded (`Films.tmdb_link` contains `/tv/`, plus slugs `stranger-things-5-the-finale` and `twin-peaks`); log totals count every log, rewatches included; every rating figure uses one rating per member per film, their latest that year.
- Ties break by a stable key (title, then slug, or date), so reruns do not reorder.
- Design ban list from the owner: no Inter/Roboto/Poppins/Montserrat/Open Sans/system fonts, no purple or blue-to-purple gradients, no cream-and-terracotta, no emoji icons, no card-with-soft-shadow grids, no frosted glass, no stock people, not everything centred, no black-with-one-neon, no thin newspaper rules, no coloured side bars, no marketing-verb headlines. The mockup already complies; keep it that way.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen 2026-12-23)** | `yarn wrapped:generate` runs the metric SQL once in a READ ONLY transaction and writes `src/client/data/wrapped2026.json`; the page imports it | Data is frozen at year end, so per-request queries buy nothing. Regenerating is a reviewable PR. An exception to "every read is a DB query", recorded in AGENTS.md. |
| B | An API endpoint per request | Load on the DB for static numbers; needs caching to be fast; more surface. |
| C | Ship the mockup HTML as a static file | Fastest, but escapes every lint, token and a11y gate, and duplicates data by hand. |

## Architecture

1. **Shared type** `src/shared/wrapped.ts`: `Wrapped2026` with `version`, `year`, `dataThrough` (latest `watched_on` in the data, never wall-clock time) and one key per slide. The generator and the page both import it.
2. **Generator** `src/server/scripts/generateWrapped.ts`, root alias `yarn wrapped:generate` (mirrors `enrich:films`): prints `Target DB:` and asks for confirmation (`--yes` skips), runs every query in one `BEGIN READ ONLY` transaction, validates the result against the type, writes JSON with sorted keys and a trailing newline. Fails without writing on any validation error.
3. **Data file** `src/client/data/wrapped2026.json`, committed. Poster and face paths are TMDB paths; the page builds `https://image.tmdb.org/t/p/<size><path>`.
4. **Page** (changed 2026-12-25: a React port was too heavy for the deadline): `src/server/wrapped/page/render.ts` fills the v159 mockup (`page/template.html`, plus the static film-reel art in `page/reel.svg`) from the JSON and writes `src/client/public/wrapped-2026/index.html`. Vite copies it to the build unchanged; a `vercel.json` route serves `/wrapped-2026` after the bot route and before the SPA catch-all. `yarn wrapped:render` rebuilds the page with no database; `wrapped:generate` runs it after writing the default JSON. A test fails when the committed page does not match the committed JSON.
5. **Embed card**: an `embedPages` entry in `src/server/embeds/pages.ts` with title, description and a static image.
6. **AGENTS.md**: record the generated-file exception, when to regenerate, and any new tokens/roles.

Draft SQL for every metric lives in `assets/wrapped-2026/sql/` (`wrapped-metrics.sql` holds the original #1–#16; the other files hold later revisions). They are reference, not production code: the generator owns the final SQL and its tests.

## Slides

Order, ids and titles are final. "Kicker" is the small uppercase label above a pun title. Numbers in the mockup are from data through 2026-12-23 and will change.

| # | id | Title (kicker) | Data rule | Visual |
|---|---|---|---|---|
| 1 | `intro` | "Our year in film" | Posters of the most-logged films (mockup: 72) | Poster waterfall behind the title |
| 2 | `hours` | The Hours (Hours watched) | Sum of `ag_films.runtime` over all logs; days = hours / 24; per member = hours / members with ≥ 1 log | Count-up |
| 3 | `ratings` | Rate Expectations (labels "Films Rated", "Reviews Written") | Films rated = distinct (member, film) pairs with a rating. Reviews = logs with `has_review`; share per 100 logs; members with ≥ 1 review | Two count-ups, 10×10 waffle |
| 4 | `rewatch` | Live, Watch, Repeat (Rewatches) | Rewatch logs and share of logs. Top 5 films by rewatch logs, with distinct members | Posters with titles |
| 5 | `heat` | You Can Watch Everything (Every day of 2026) | Distinct members per day; minimum over the year in the sub line. Bins ≤16, 17–18, 19–20, 21–22, 23+ | Calendar heatmap, hand-placed annotations: New Year's Day, Valentine's Day, Odyssey Premiere Weekend (07-17–19), Halloween, Dunesday Weekend (12-18–20) |
| 6 | `when` | Saturday Night Fever (Months and weekdays) | Logs per month (busiest month, logs per day) and per weekday (busiest vs quietest, % more). Footnote on December while `dataThrough` < 12-31 | Column chart + bar chart, side by side; stacked on phones |
| 7 | `days` | One of Them Days (Busiest days) | Top 5 days by distinct members, then logs. A day shows a film only when one film led its logs uniquely with ≥ 3 logs; a footnote states the rule. Day labels (holiday, "first Saturday") are hand-written | Hero No. 1 + four smaller |
| 8 | `opening` | The Debut (Biggest opening weekends) | Logs per film from the day before its US release through the first Sunday on or after it (Thursday to Sunday for a Friday release; 16 of 175 2026 releases are midweek). Release date from `MFLFilms.release_date` | Ranked bars with posters |
| 9 | `decades` | Once Upon a Time… in Hollywood (Decades) | Share of logs per release decade (pre-1960 grouped); 2020s share in the headline; oldest year; most-logged film per decade from the 1920s (tie: higher group average, then title) | Segmented bar + poster row |
| 10 | `genres` | Everything Everywhere All at Once (Top genres) | Top 10 genres by share of logs (a film counts in each of its genres). Highest and lowest rated genre (≥ 150 logs). Each genre's highest rated film (≥ 8 ratings), each film under one genre only | Type-scaled list with posters |
| 11 | `lang` | Around the World in N Films (Non-English films) | Non-English logs, distinct films (N in the title), languages, share of all logs. Top 7 languages + "other" as shares of non-English logs, each with its most-logged film. Cantonese (`cn`) counts as Chinese (`zh`); TMDB's no-language `xx` is left out (as in the mockup: 1,717 logs, 1,018 films, 51 languages). The page maps ISO 639-1 codes to names | 3D film-reel pie + list |
| 12 | `solo` | Solo: A Big Picture Story | Films logged by exactly one member: count and share of distinct films. Groups 1 / 2–9 / 10+ members. Members with ≥ 1 solo film; median solo films per member. **Numbers only** | Count-up + one segmented bar |
| 13 | `directors` | Absolute Cinema (Most-watched directors) | Top 5 by logs; directors with identical logged-film sets merge into one row. No. 1 shows films, members, average and most-logged film | Hero face + ranked bars |
| 14 | `actors` | The Usual Suspects (Most-watched actors) | Top-15-billed cast, logs of their films, **excluding The Odyssey** (it would fill the top six). Ties shown as ties (mockup: 9 cards) | Face grid |
| 15 | `rate` | Rating of the Year | The most-used star value; its count, share of all ratings, distinct films; the film with the most ratings at that value | Stars + count-up + poster |
| 16 | `divisive` | Rater vs. Rater (Most divisive) | 2026 releases, ≥ 10 raters. Low = ≤ 2★, high = ≥ 4★. Rank by min(low, high) / raters, then (low + high) / raters, then standard deviation. Top 5 | Dot plots per film; middle ratings hollow |
| 17 | `lb` | The People vs. Letterboxd | 2026 releases, ≥ 15 raters, `Films.lb_rating` > 0. Headline: how many of them we rated lower than Letterboxd. Top 3 each way | Dumbbell rows |
| 18 | `hater` | Film of the Year (Hater Division) | Score = (group mean − Bayesian average, prior weight 5) × ln(1 + members who logged it); ≥ 10 members, 2026 releases (the sub line says so). Runners-up sorted by average | Winner with one star row per rating |
| 19 | `foty` | Film of the Year | Score = (Bayesian average − group mean) × ln(1 + members); ≥ 10 members, 2026 releases. Countdown 5 → 2, then the winner | Countdown list, winner reveal |
| 20 | `thanks` | "Thank you for being a part of the Big Picture Discord server this year!" | Owner's text; the hours figure is slide 2's total | Greyscale poster waterfall on gold |
| 21 | `end` | "See you at the movies!" | — | Owner's image `assets/wrapped-2026/see-you.webp`, text overlaid left; phone crop keeps the text off the faces. Below the image, a "Back to the beginning" link scrolls to slide 1 (smooth unless reduced motion) and moves focus there |

**Odyssey sightings**: a running joke. Seven small rotated stamps, "Odyssey sighting No. N", wherever *The Odyssey* appears: slides 4, 5 (a second label line), 7, 8, 9, 14 and 19 ("No. 7 · final"). The generator marks a film by slug; the page numbers the stamps in slide order, so a changed ranking renumbers them. If *The Odyssey* drops off a slide after the final run, that stamp disappears.

**No insight lines** (decided 2026-12-24): the slides carry only their data copy. The intro tagline "Our year in film" stays.

## Behaviour

- **Scroll**: vertical scroll snap, one slide per viewport (`100svh`). A thin gold progress bar at the top.
- **Reveal**: each slide goes idle → playing → done when 30% visible, once. Count-ups (with decimals where needed), bars growing, staggered lists, the FOTY winner fading in after the countdown.
- **Poster waterfall** (slides 1 and 20): columns drift at constant speed for 4 s, ease to a stop over 1.6 s, then follow scroll with 0.25 parallax.
- **Reduced motion**: everything renders in its final state; no waterfall movement, no count-ups.
- **Tooltips** on month columns and heatmap cells follow the repo tooltip rules (hover and `:focus-visible`, Esc on `document`).
- **Accessibility**: every chart has a text equivalent (`role="img"` + label, or visually hidden text); decorative images have empty `alt`; titles of posters are real text.

## Visual system → repo conventions

- **Colour**: the mockup's palette (`:root` in `mockup.html`, about 40 values) becomes `--color-letterboxd-wrapped-*` tokens, so `palette.contrast.test.ts` covers them. Every text/background pairing used must pass that test; add pairings to it.
- **Type**: Anybody (display, `wdth` 62, weight 850), Bricolage Grotesque (body), Newsreader italic (the intro tagline and the thank-you remarks). New `type-wrapped-*` roles in `THEME.md` and `@utility` classes for every `clamp()` size; no raw sizes, no arbitrary values. Fonts load only in the Wrapped chunk. *Builder's call:* self-hosted packages vs a Google Fonts link injected by the route.
- **Spacing**: section padding `clamp(32px, min(8vw, 6svh), 120px)`; headings capped by viewport height. These height caps are what keep every slide inside one viewport; keep them.

## Launch

1. Before generating, run the diary backfill (moviemaestro, which also runs `enrich:films`) and refresh `Films.lb_rating` for slide 17's films.
2. `yarn wrapped:generate --year 2026`, review the JSON diff against the mockup numbers, commit it with the page.
3. Check the hand-written parts against the new data: day labels on slide 7, heatmap annotations, the Odyssey stamps, the December footnote (it names `dataThrough`).
4. Merge to `main` (Vercel deploys), open `/wrapped-2026` in production, check the Discord preview card, then the owner shares the URL.

## Build plan outline (detailed in the implementation plan)

| PR | Content |
|---|---|
| 1 | Shared type, generator, SQL tests on local fixtures (rewatch counting, non-Discord excluded, year bounds, TV excluded, tie-breaks), generated JSON |
| 2 | Static page renderer, template, Vercel route, embed card, AGENTS.md (replaces the React PRs 2 and 3) |

PR 2 exceeds the 400-line guide; most of it is the template moved from the mockup.

Each PR runs the quality gates and the self-review in AGENTS.md. PR 2 is checked at 1440×760, 1200×800, 900×700, 720×700, 390×760 and 320×640: no slide taller than the viewport at ≥ 720 px, no sideways scroll, no console errors.

## Left to the builder

- Component split, file layout under `src/client/components/wrapped/`, and how slides share the reveal and count-up logic.
- The back-to-site link, font loading method, and the embed card image.
- Test structure, as long as each slide renders from a fixture of the shared type.
