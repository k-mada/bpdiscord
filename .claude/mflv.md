---
description: The mflv_* tables behind /mfl-new (Vulture feed, Box Office Mojo, awards). Read before changing a query, migration or controller that touches them.
globs: src/server/controllers/mflNew*.ts,src/server/controllers/mflv*.ts,src/server/routes/mflNewRoutes.ts,supabase/migrations/*mflv*
---

# `mflv_*` tables

Written only by the worker (service role); RLS on, no policies.

## Vulture snapshots

- `mflv_snapshots`: one row per distinct feed body (unique `content_hash`); the raw body is gzipped in private bucket `mflv-raw`. **Reads must filter `load_status = 'complete'`.** A retry deletes a leftover `loading` snapshot first. A repeat fetch bumps `last_seen_at`, and "latest" orders by it, so an A→B→A revert shows A. `solved_at` / `solve_error` record the per-film solve.
- `mflv_snapshots.score_cutoff`: the box-office date an update scored through. NULL means the default, the Sunday before `vulture_updated_on`; set it in Studio when Vulture used another day.
- `mflv_snapshot_film_points`: solved points per `(snapshot_id, vulture_title)`; `points` is NULL where the rosters cannot separate a film.
- `mflv_players`: surrogate identity, matched by the worker (name + film set, then name, then film set), never keyed on the name. Old spellings are in `mflv_player_aliases`. The `first_seen`/`last_seen` FKs do **not** cascade: the worker deletes its new players before it deletes a `loading` snapshot.
- `mflv_snapshot_players`: league membership is `btrim(league_name) = 'bigpicdiscord'`, case-sensitive. The partial index `mflv_snapshot_players_bigpicdiscord` applies only when a query writes that predicate as a literal, not a bind parameter.

## Jobs

- `mflv_jobs`: one running job each of `vulture_snapshot`, `box_office` and `awards` (separate partial unique indexes). `started_by` is nullable for scheduled runs. `kind = vulture_wayback` is reserved and unused.

## Box Office Mojo

- `mflv_bom_pages` (one row per distinct page body, raw gzipped in `mflv-raw`), `mflv_bom_releases`, `mflv_box_office` (cumulative domestic gross per release per day), `mflv_box_office_weekends` (the No. 1 release per weekend, keyed on its Sunday).
- `mflv_box_office_rules`: seeded scoring rules (per million, thresholds, No. 1 weekend). `cleanDatabase` leaves them alone.
- `mflv_box_office_overrides`: a hand-set cumulative gross per film and date, edited in Studio. It wins over a BOM figure on the same date.
- Box-office points are derived at read time; nothing stores them.

## Awards

- `mflv_award_events` (one row per `(season, name, kind)`, `kind` `nominations` or `winners`) and `mflv_award_categories` (points per Vulture label; label `'*'` is the event's catch-all; `wiki_categories` holds Studio aliases) come from Vulture's hub calendar. The worker **only inserts** them, so a Studio fix is never overwritten.
- `mflv_award_results`: one row per nominee. The worker replaces its own `source = 'wikipedia'` rows per event; `source = 'manual'` rows are added in Studio for events it cannot parse.
- `mflv_award_suppressions` hides one Wikipedia row by `(event, category, nominee_text)`. It never hides a manual row; delete those in Studio.
- Award points are derived at read time; nothing stores them.
