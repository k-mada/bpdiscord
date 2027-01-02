---
description: TMDB film fetching, caching and the enrich:films batch. Read before changing ensureMovieWithCast, the actor-graph ingestion, lib/filmEnrichment.ts, scripts/enrichFilms.ts or the ag_films release-date columns.
globs: src/server/scripts/enrichFilms.ts,src/server/scripts/seedActorGraph.ts,src/server/scripts/lib/batch.ts,src/server/controllers/graphController.ts
---

# TMDB enrichment

## What counts as cached

- `ensureMovieWithCast` stores directors (`ag_film_directors`) on every TMDB fetch and treats a film as cached only when `cast_fully_fetched` and `details_fetched` are both true. An older cast-only film is refetched once on its next view; if that fails, the stored cast is served. Batch callers pass `fallbackToCache: false` to retry and count the failure instead. Concurrent calls for one id share a TMDB fetch whatever their `fallbackToCache`; each caller applies its own fallback.
- `details_fetched` is separate from `cast_fully_fetched` because older full fetches never stored runtime, `original_language` or `countries`.

## `yarn enrich:films`

- Does the same full fetch for every film members logged that year. moviemaestro's diary backfill runs it (`--yes`, no prompt) after every real run, so it rarely needs running by hand.
- The bulk refresh runs the same work through `POST /api/internal/enrich-films` (`enrichBatch` in `lib/filmEnrichment.ts`, beside the plan and fetch helpers the CLI shares; worker secret): one batch of details, then of US dates, per call, until `step: "done"`. moviemaestro stops a year when `remaining` does not fall between two batches of a step, so every id a batch handles must leave its plan (details set, dates checked, or recorded missing). A batch starts no new id after 45s (the worker times out at 120s) and counts unstarted ids as remaining; an id whose TMDB answer carries another movie id is a failure, not a success. The route has its own rate limiter ahead of the shared `/api/` one, and keeps the request-path 5s timeout.
- The only writer of `ag_films.us_limited_date`/`us_wide_date`/`us_digital_date`, through `/movie/{id}/release_dates`, so the actor graph never pays for them. Lightweight upserts and `ensureMovieWithCast` never touch them. They hold the earliest US release of TMDB types 2, 3 and 4: facts only, and a consumer applies its own rule.
- Checks every logged film of the year once, then again after 20 hours while the film is open: until 180 days past its latest US date, or, with none, past the end of its release year. A date TMDB stops listing keeps its stored value.
- TMDB ids that answer 404 (merged or deleted on TMDB) go in `tmdb_missing_movies` and are skipped on later runs. `--retry-missing` retries them and clears a resolved film.
- `Target DB:` names the pooler user, because the shared pooler host is the same for every project in a region.

## Timeouts and retries

- A batch CLI starts through `runBatchScript` (`scripts/lib/batch.ts`): it checks the token, raises the TMDB timeout to 20s (`setTmdbTimeout`) and prints a fatal error without the Bearer token. The request path keeps 5s. Never call `setTmdbTimeout` in a server handler: it is global to the process.
- `withTmdbRetry` retries timeouts and dropped connections as well as 429/5xx.
