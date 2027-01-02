import "dotenv/config";
import { describeError } from "../db/utils";
import { setTmdbTimeout } from "../controllers/graphController";
import { enrichOne, planEnrichment, planReleaseDates, refreshDatesOne } from "../lib/filmEnrichment";
import { runWithConcurrency } from "../lib/tmdbBatch";
import {
  BATCH_TMDB_TIMEOUT_MS,
  LiveRenderer,
  confirm,
  getDbHost,
  parsePosInt,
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
  const applyLimit = (list: number[]) => (args.limit ? list.slice(0, args.limit) : list);
  const ids = applyLimit(plan.tmdbIds);
  const datesDue = await planReleaseDates(args.year);
  console.log(`\nEnrichment plan:`);
  console.log(`  Already enriched:  ${plan.alreadyEnriched}`);
  console.log(`  No TMDB movie id:  ${plan.noTmdbId} (skipped)`);
  console.log(`  Not on TMDB:       ${plan.notOnTmdb} (skipped; --retry-missing to recheck)`);
  console.log(`  To fetch:          ${ids.length} of ${plan.tmdbIds.length}`);
  console.log(`  US dates to check: ${applyLimit(datesDue).length} of ${datesDue.length}, plus films the fetches above add`);

  if (args.dryRun || (ids.length === 0 && datesDue.length === 0)) process.exit(0);
  if (!args.yes && !(await confirm("\nProceed? [y/N] "))) {
    console.log("Aborted.");
    process.exit(0);
  }

  const failures: Array<{ tmdbId: number; error: string }> = [];
  const notOnTmdb: number[] = [];
  const runStep = async (
    stepIds: number[],
    labels: { success: string; remaining: string; verb: string },
    one: (tmdbId: number) => Promise<string>,
  ) => {
    if (stepIds.length === 0) return;
    const renderer = new LiveRenderer({
      successLabel: labels.success,
      remainingLabel: labels.remaining,
      failureLabel: "Failed films",
    });
    renderer.start(stepIds.length);
    await runWithConcurrency(stepIds, args.concurrency, async (tmdbId) => {
      renderer.setCurrentLabel(`${labels.verb} movie ${tmdbId}`);
      try {
        if ((await one(tmdbId)) === "not_on_tmdb") notOnTmdb.push(tmdbId);
        renderer.recordSuccess();
      } catch (err) {
        failures.push({ tmdbId, error: describeError(err) });
        renderer.recordFailure();
      }
    });
    renderer.stop();
  };

  await runStep(ids, { success: "Films enriched", remaining: "Films remaining", verb: "Fetching" }, (tmdbId) =>
    enrichOne(tmdbId, { retryMissing: args.retryMissing }),
  );
  // Planned again: the fetches above can add ag_films rows that are due a first check.
  const dateIds = applyLimit(await planReleaseDates(args.year));
  await runStep(dateIds, { success: "US dates checked", remaining: "Dates remaining", verb: "Dating" }, refreshDatesOne);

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
