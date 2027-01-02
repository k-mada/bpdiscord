import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { describeError } from "../db/utils";
import { tmdbMissingMovies } from "../db/schema";
import { TmdbNotFoundError, ensureMovieWithCast, refreshUsReleaseDates } from "../controllers/graphController";
import { runWithConcurrency, withTmdbRetry } from "./tmdbBatch";

const DEFAULT_CONCURRENCY = 5;
// moviemaestro times a batch out at 120s; ids already started may still retry past this.
const DEFAULT_BUDGET_MS = 45_000;

/** Diary logs by Discord members as `de`, with their `Films` row, if any, as `f`. */
const MEMBER_LOGS = sql`
    FROM user_diary_entries de
    JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
    LEFT JOIN "Films" f ON f.film_slug = de.film_slug`;

const loggedIn = (year: number) =>
  sql`de.watched_on >= make_date(${year}::int, 1, 1) AND de.watched_on < make_date(${year}::int + 1, 1, 1)`;

export type EnrichPlan = {
  /** TMDB movie ids logged that year whose ag_films row lacks details. */
  tmdbIds: number[];
  /** Distinct logged films already enriched. */
  alreadyEnriched: number;
  /** Distinct logged films with no TMDB movie id (TV, placeholder, no Films row). */
  noTmdbId: number;
  /** Distinct logged films whose TMDB id answered 404 before, skipped unless retried. */
  notOnTmdb: number;
};

/**
 * Films that Discord members logged in their diary during `year`, split by
 * whether they still need a full TMDB details fetch.
 */
export async function planEnrichment(
  year: number,
  { retryMissing = false }: { retryMissing?: boolean } = {},
): Promise<EnrichPlan> {
  const rows = await db.execute<{
    tmdb_id: number | null;
    details_fetched: boolean | null;
    missing: boolean;
  }>(sql`
    SELECT DISTINCT ON (f.tmdb_id, CASE WHEN f.tmdb_id IS NULL THEN de.film_slug END)
      f.tmdb_id, a.details_fetched, m.tmdb_id IS NOT NULL AS missing
    ${MEMBER_LOGS}
    LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
    LEFT JOIN tmdb_missing_movies m ON m.tmdb_id = f.tmdb_id
    WHERE ${loggedIn(year)}
  `);

  const plan: EnrichPlan = { tmdbIds: [], alreadyEnriched: 0, noTmdbId: 0, notOnTmdb: 0 };
  for (const r of rows) {
    if (r.tmdb_id === null) plan.noTmdbId++;
    else if (r.details_fetched) plan.alreadyEnriched++;
    else if (r.missing && !retryMissing) plan.notOnTmdb++;
    else plan.tmdbIds.push(r.tmdb_id);
  }
  plan.tmdbIds.sort((a, b) => a - b);
  return plan;
}

/**
 * Films logged during `year` whose US dates are due a check: every film once, then again after
 * 20 hours while still open. A film is open until 180 days past its latest US date, or with none,
 * past the end of its release year, so a limited run that goes wide or digital is caught.
 */
export async function planReleaseDates(year: number): Promise<number[]> {
  const rows = await db.execute<{ tmdb_id: number }>(sql`
    SELECT DISTINCT a.tmdb_id
    ${MEMBER_LOGS}
    JOIN ag_films a ON a.tmdb_id = f.tmdb_id
    WHERE ${loggedIn(year)}
      AND NOT EXISTS (SELECT 1 FROM tmdb_missing_movies m WHERE m.tmdb_id = a.tmdb_id)
      AND (
        a.us_dates_checked_at IS NULL
        OR (a.us_dates_checked_at < now() - interval '20 hours'
            AND a.us_dates_checked_at < coalesce(
              greatest(a.us_limited_date, a.us_wide_date, a.us_digital_date),
              make_date(a.release_year, 12, 31)
            ) + 180)
      )
    ORDER BY a.tmdb_id
  `);
  return rows.map((r) => r.tmdb_id);
}

async function recordMissing(tmdbId: number): Promise<void> {
  await db
    .insert(tmdbMissingMovies)
    .values({ tmdbId })
    .onConflictDoUpdate({
      target: tmdbMissingMovies.tmdbId,
      set: { checkedAt: sql`now()` },
    });
}

/** Refreshes one film's US release dates; a 404 is recorded like in `enrichOne`. */
export async function refreshDatesOne(tmdbId: number): Promise<"refreshed" | "not_on_tmdb"> {
  try {
    await withTmdbRetry(() => refreshUsReleaseDates(tmdbId));
  } catch (err) {
    if (!(err instanceof TmdbNotFoundError)) throw err;
    await recordMissing(tmdbId);
    return "not_on_tmdb";
  }
  return "refreshed";
}

/**
 * Fetches one film's TMDB details. A 404 is recorded in tmdb_missing_movies so
 * later runs skip it; with `retryMissing` a film that now resolves is cleared.
 */
export async function enrichOne(
  tmdbId: number,
  { retryMissing = false }: { retryMissing?: boolean } = {},
): Promise<"enriched" | "not_on_tmdb"> {
  let movie;
  try {
    movie = await withTmdbRetry(() =>
      ensureMovieWithCast(tmdbId, { fallbackToCache: false }),
    );
  } catch (err) {
    if (!(err instanceof TmdbNotFoundError)) throw err;
    await recordMissing(tmdbId);
    return "not_on_tmdb";
  }
  if (movie?.tmdbId !== tmdbId) {
    throw new Error(`TMDB answered ${tmdbId} with ${movie?.tmdbId ?? "nothing"}`);
  }
  if (retryMissing) {
    await db.delete(tmdbMissingMovies).where(eq(tmdbMissingMovies.tmdbId, tmdbId));
  }
  return "enriched";
}

export type EnrichBatchResult = {
  step: "details" | "dates" | "done";
  /** Ids handled without an error, `not_on_tmdb` included. */
  processed: number;
  notOnTmdb: number;
  failures: Array<{ tmdbId: number; error: string }>;
  remaining: number;
};

/**
 * One batch of `year`'s enrichment for the refresh worker: details first, then US dates, then
 * done. Each handled id leaves its plan (details set, dates checked, or recorded as missing), so
 * the caller pages by calling again and passes back failed ids in `skipIds`.
 */
export async function enrichBatch(
  year: number,
  {
    limit,
    skipIds,
    concurrency = DEFAULT_CONCURRENCY,
    budgetMs = DEFAULT_BUDGET_MS,
  }: { limit: number; skipIds: number[]; concurrency?: number; budgetMs?: number },
): Promise<EnrichBatchResult> {
  const skip = new Set(skipIds);
  const pending = (ids: number[]) => ids.filter((id) => !skip.has(id));

  const details = pending((await planEnrichment(year)).tmdbIds);
  const [step, ids, one] =
    details.length > 0
      ? (["details", details, enrichOne] as const)
      : (["dates", pending(await planReleaseDates(year)), refreshDatesOne] as const);
  if (ids.length === 0) return { step: "done", processed: 0, notOnTmdb: 0, failures: [], remaining: 0 };

  const deadline = Date.now() + budgetMs;
  let started = 0;
  const result: EnrichBatchResult = { step, processed: 0, notOnTmdb: 0, failures: [], remaining: 0 };
  await runWithConcurrency(ids.slice(0, limit), concurrency, async (tmdbId) => {
    if (started > 0 && Date.now() >= deadline) return;
    started++;
    try {
      if ((await one(tmdbId)) === "not_on_tmdb") result.notOnTmdb++;
      result.processed++;
    } catch (err) {
      result.failures.push({ tmdbId, error: describeError(err) });
    }
  });
  result.failures.sort((a, b) => a.tmdbId - b.tmdbId);
  result.remaining = ids.length - started;
  return result;
}
