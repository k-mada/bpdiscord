import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { ensureMovieWithCast } from "../controllers/graphController";
import {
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
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    year: new Date().getUTCFullYear(),
    limit: null,
    concurrency: DEFAULT_CONCURRENCY,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--year") args.year = parsePosInt(argv[++i], "year");
    else if (arg === "--limit") args.limit = parsePosInt(argv[++i], "limit");
    else if (arg === "--concurrency")
      args.concurrency = parsePosInt(argv[++i], "concurrency");
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: yarn enrich:films [--year YYYY] [--limit N] [--concurrency N] [--dry-run]",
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
};

/**
 * Films that Discord members logged in their diary during `year`, split by
 * whether they still need a full TMDB details fetch.
 */
export async function planEnrichment(year: number): Promise<EnrichPlan> {
  const rows = await db.execute<{
    tmdb_id: number | null;
    details_fetched: boolean | null;
  }>(sql`
    SELECT DISTINCT ON (coalesce(f.tmdb_id::text, de.film_slug))
      f.tmdb_id, a.details_fetched
    FROM user_diary_entries de
    JOIN "Users" u ON u.lbusername = de.lbusername AND u.is_discord
    LEFT JOIN "Films" f ON f.film_slug = de.film_slug
    LEFT JOIN ag_films a ON a.tmdb_id = f.tmdb_id
    WHERE de.watched_on >= make_date(${year}::int, 1, 1)
      AND de.watched_on < make_date(${year}::int + 1, 1, 1)
  `);

  const plan: EnrichPlan = { tmdbIds: [], alreadyEnriched: 0, noTmdbId: 0 };
  for (const r of rows) {
    if (r.tmdb_id === null) plan.noTmdbId++;
    else if (r.details_fetched) plan.alreadyEnriched++;
    else plan.tmdbIds.push(r.tmdb_id);
  }
  plan.tmdbIds.sort((a, b) => a - b);
  return plan;
}

async function main(): Promise<void> {
  if (!process.env.TMDB_READ_API_TOKEN) {
    console.error("TMDB_READ_API_TOKEN is required");
    process.exit(1);
  }
  const args = parseArgs(process.argv.slice(2));

  console.log(`Target DB:   ${getDbHost()}`);
  console.log(`Diary year:  ${args.year}`);

  const plan = await planEnrichment(args.year);
  const ids = args.limit ? plan.tmdbIds.slice(0, args.limit) : plan.tmdbIds;
  console.log(`\nEnrichment plan:`);
  console.log(`  Already enriched:  ${plan.alreadyEnriched}`);
  console.log(`  No TMDB movie id:  ${plan.noTmdbId} (skipped)`);
  console.log(`  To fetch:          ${ids.length} of ${plan.tmdbIds.length}`);

  if (args.dryRun || ids.length === 0) process.exit(0);
  if (!(await confirm("\nProceed? [y/N] "))) {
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

  await runWithConcurrency(ids, args.concurrency, async (tmdbId) => {
    renderer.setCurrentLabel(`Fetching movie ${tmdbId}`);
    try {
      await withTmdbRetry(() =>
        ensureMovieWithCast(tmdbId, { fallbackToCache: false }),
      );
      renderer.recordSuccess();
    } catch (err) {
      failures.push({
        tmdbId,
        error: err instanceof Error ? err.message : String(err),
      });
      renderer.recordFailure();
    }
  });
  renderer.stop();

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
