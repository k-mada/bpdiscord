import "dotenv/config";
import { describeError } from "../db/utils";
import { enrichOne, planEnrichment, planReleaseDates, refreshDatesOne } from "../lib/filmEnrichment";
import { confirm, getDbHost, parsePosInt, runBatchScript, runTracked } from "./lib/batch";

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
  const args = parseArgs(process.argv.slice(2));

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
    verb: string,
    labels: { successLabel: string; remainingLabel: string },
    one: (tmdbId: number) => Promise<string>,
  ) =>
    runTracked(stepIds, {
      concurrency: args.concurrency,
      labels: { ...labels, failureLabel: "Failed films" },
      describe: (tmdbId) => `${verb} movie ${tmdbId}`,
      run: async (tmdbId) => {
        if ((await one(tmdbId)) === "not_on_tmdb") notOnTmdb.push(tmdbId);
      },
      onError: (tmdbId, err) => failures.push({ tmdbId, error: describeError(err) }),
    });

  await runStep(ids, "Fetching", { successLabel: "Films enriched", remainingLabel: "Films remaining" }, (tmdbId) =>
    enrichOne(tmdbId, { retryMissing: args.retryMissing }),
  );
  // Planned again: the fetches above can add ag_films rows that are due a first check.
  const dateIds = applyLimit(await planReleaseDates(args.year));
  await runStep(dateIds, "Dating", { successLabel: "US dates checked", remainingLabel: "Dates remaining" }, refreshDatesOne);

  if (notOnTmdb.length > 0) {
    console.log(`Not on TMDB (recorded, skipped next run): ${notOnTmdb.join(", ")}`);
  }
  for (const f of failures) console.log(`  ${f.tmdbId}: ${f.error}`);
  process.exit(failures.length > 0 ? 1 : 0);
}

if (require.main === module) runBatchScript(main);
