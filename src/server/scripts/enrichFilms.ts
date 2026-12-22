import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { describeError } from "../db/utils";
import { agFilms, tmdbMissingMovies } from "../db/schema";
import {
  TmdbNotFoundError,
  ensureMovieWithCast,
  setTmdbTimeout,
} from "../controllers/graphController";
import {
  BATCH_TMDB_TIMEOUT_MS,
  LiveRenderer,
  confirm,
  getDbHost,
  parsePosInt,
  runWithConcurrency,
  withTmdbRetry,
} from "./seedActorGraph";

const DEFAULT_CONCURRENCY = 5;

type Args = {
  year: number;
  limit: number | null;
  concurrency: number;
  dryRun: boolean;
  retryMissing: boolean;
  yes: boolean;
};

export function parseArgs(argv: string[]): Args {
  const args: Args = {
    year: new Date().getUTCFullYear(),
    limit: null,
    concurrency: DEFAULT_CONCURRENCY,
    dryRun: false,
    retryMissing: false,
    yes: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--year") args.year = parsePosInt(argv[++i], "year");
    else if (arg === "--limit") args.limit = parsePosInt(argv[++i], "limit");
    else if (arg === "--concurrency")
      args.concurrency = parsePosInt(argv[++i], "concurrency");
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--retry-missing") args.retryMissing = true;
    else if (arg === "--yes" || arg === "-y") args.yes = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: yarn enrich:films [--year YYYY] [--limit N] [--concurrency N] [--dry-run] [--retry-missing] [--yes]",
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return args;
}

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
    FROM user_diary_entries de
    JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
    LEFT JOIN "Films" f ON f.film_slug = de.film_slug
    LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
    LEFT JOIN tmdb_missing_movies m ON m.tmdb_id = f.tmdb_id
    WHERE de.watched_on >= make_date(${year}::int, 1, 1)
      AND de.watched_on < make_date(${year}::int + 1, 1, 1)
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
 * Fetches one film's TMDB details. A 404 is recorded in tmdb_missing_movies so
 * later runs skip it; with `retryMissing` a film that now resolves is cleared.
 */
export async function enrichOne(
  tmdbId: number,
  { retryMissing = false }: { retryMissing?: boolean } = {},
): Promise<"enriched" | "not_on_tmdb"> {
  let returned;
  try {
    returned = await withTmdbRetry(() =>
      ensureMovieWithCast(tmdbId, { fallbackToCache: false }),
    );
  } catch (err) {
    if (!(err instanceof TmdbNotFoundError)) throw err;
    await db
      .insert(tmdbMissingMovies)
      .values({ tmdbId })
      .onConflictDoUpdate({
        target: tmdbMissingMovies.tmdbId,
        set: { checkedAt: sql`now()` },
      });
    return "not_on_tmdb";
  }
  await assertStored(tmdbId, returned);
  if (retryMissing) {
    await db.delete(tmdbMissingMovies).where(eq(tmdbMissingMovies.tmdbId, tmdbId));
  }
  return "enriched";
}

/**
 * Re-reads the row after a write, so a run can never count a film as enriched
 * when the database does not show it.
 */
async function assertStored(
  tmdbId: number,
  returned: { detailsFetched: boolean; fetchedAt: Date | null } | null,
): Promise<void> {
  const [row] = await db
    .select({ detailsFetched: agFilms.detailsFetched, fetchedAt: agFilms.fetchedAt })
    .from(agFilms)
    .where(eq(agFilms.tmdbId, tmdbId));
  if (row?.detailsFetched) return;
  const describe = (r: typeof row | null | undefined) =>
    r ? `details_fetched=${r.detailsFetched} fetched_at=${r.fetchedAt?.toISOString()}` : "no row";
  throw new Error(`write did not persist: returned ${describe(returned)}; stored ${describe(row)}`);
}

async function main(): Promise<void> {
  if (!process.env.TMDB_READ_API_TOKEN) {
    console.error("TMDB_READ_API_TOKEN is required");
    process.exit(1);
  }
  const args = parseArgs(process.argv.slice(2));
  setTmdbTimeout(BATCH_TMDB_TIMEOUT_MS);

  console.log(`Target DB:   ${getDbHost()}`);
  console.log(`Diary year:  ${args.year}`);

  const plan = await planEnrichment(args.year, { retryMissing: args.retryMissing });
  const ids = args.limit ? plan.tmdbIds.slice(0, args.limit) : plan.tmdbIds;
  console.log(`\nEnrichment plan:`);
  console.log(`  Already enriched:  ${plan.alreadyEnriched}`);
  console.log(`  No TMDB movie id:  ${plan.noTmdbId} (skipped)`);
  console.log(`  Not on TMDB:       ${plan.notOnTmdb} (skipped; --retry-missing to recheck)`);
  console.log(`  To fetch:          ${ids.length} of ${plan.tmdbIds.length}`);

  if (args.dryRun || ids.length === 0) process.exit(0);
  if (!args.yes && !(await confirm("\nProceed? [y/N] "))) {
    console.log("Aborted.");
    process.exit(0);
  }

  const failures: Array<{ tmdbId: number; error: string }> = [];
  const renderer = new LiveRenderer({
    successLabel: "Films enriched",
    remainingLabel: "Films remaining",
    failureLabel: "Failed films",
  });
  renderer.start(ids.length);

  const notOnTmdb: number[] = [];
  await runWithConcurrency(ids, args.concurrency, async (tmdbId) => {
    renderer.setCurrentLabel(`Fetching movie ${tmdbId}`);
    try {
      const outcome = await enrichOne(tmdbId, { retryMissing: args.retryMissing });
      if (outcome === "not_on_tmdb") notOnTmdb.push(tmdbId);
      renderer.recordSuccess();
    } catch (err) {
      failures.push({ tmdbId, error: describeError(err) });
      renderer.recordFailure();
    }
  });
  renderer.stop();

  if (notOnTmdb.length > 0) {
    console.log(`Not on TMDB (recorded, skipped next run): ${notOnTmdb.join(", ")}`);
  }
  for (const f of failures) console.log(`  ${f.tmdbId}: ${f.error}`);
  process.exit(failures.length > 0 ? 1 : 0);
}

if (require.main === module) {
  main().catch((err) => {
    // Message only: util.inspect of an AxiosError prints the Bearer token.
    console.error("Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
