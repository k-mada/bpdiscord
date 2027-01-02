import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import axios from "axios";
import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../db";
import { describeError } from "../db/utils";
import { agActedIn, agActors, agFilms } from "../db/schema";
import { withTmdbRetry } from "../lib/tmdbBatch";
import { ensureActor, ensureMovieWithCast } from "../controllers/graphController";
import {
  BATCH_TMDB_TIMEOUT_MS,
  confirm,
  getDbHost,
  onInterrupt,
  parsePosInt,
  runBatchScript,
  runTracked,
} from "./lib/batch";

const TMDB_BASE = "https://api.themoviedb.org/3";
const BILLING_CUTOFF = 15;
// Resolved relative to this file's source location so the failures file lands
// at repo root regardless of the cwd `yarn seed:graph` runs from.
export const FAILURES_PATH = path.resolve(__dirname, "..", "..", "..", "seed-failures.json");

const DEFAULT_LIMIT = 5000;
const DEFAULT_CONCURRENCY = 10;
const DEFAULT_START_PAGE = 1;

type Args = {
  limit: number;
  concurrency: number;
  startPage: number;
  dryRun: boolean;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {
    limit: DEFAULT_LIMIT,
    concurrency: DEFAULT_CONCURRENCY,
    startPage: DEFAULT_START_PAGE,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--limit") args.limit = parsePosInt(argv[++i], "limit");
    else if (arg === "--concurrency")
      args.concurrency = parsePosInt(argv[++i], "concurrency");
    else if (arg === "--start-page")
      args.startPage = parsePosInt(argv[++i], "start-page");
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: yarn seed:graph [--limit N] [--concurrency N] [--start-page N] [--dry-run]`,
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return args;
}

type PopularResult = {
  results: Array<{
    id: number;
    name: string;
    known_for_department?: string;
  }>;
  total_pages: number;
};

async function fetchPopularActorIds(
  limit: number,
  startPage: number,
): Promise<Array<{ tmdbId: number; name: string }>> {
  const token = process.env.TMDB_READ_API_TOKEN;
  if (!token) throw new Error("TMDB_READ_API_TOKEN is required");

  const collected = new Map<number, string>();
  let page = startPage;
  while (collected.size < limit) {
    const data = await withTmdbRetry(async () => {
      const resp = await axios.get<PopularResult>(
        `${TMDB_BASE}/person/popular`,
        {
          headers: { Authorization: `Bearer ${token}` },
          params: { page },
          timeout: BATCH_TMDB_TIMEOUT_MS,
        },
      );
      return resp.data;
    });
    if (!data.results || data.results.length === 0) break;
    for (const r of data.results) {
      if (collected.size >= limit) break;
      // /person/popular includes directors and writers, whose empty
      // movie_credits.cast yields zero edges for one wasted TMDB call.
      if (r.known_for_department !== "Acting") continue;
      if (Number.isInteger(r.id) && typeof r.name === "string" && r.name) {
        collected.set(r.id, r.name);
      }
    }
    if (page >= data.total_pages) break;
    page++;
  }
  return [...collected.entries()].map(([tmdbId, name]) => ({ tmdbId, name }));
}

// `attempts` accumulates across runs; the retry script drops entries past a
// cap so a "retry until gone" loop can't spin on an unrecoverable failure.
export type FailureRecord = {
  tmdbId: number;
  name: string;
  error: string;
  attempts: number;
};

export type FilmFailureRecord = {
  filmId: number;
  fromActorId: number;
  error: string;
  attempts: number;
};

export type SeedActor = { tmdbId: number; name: string; priorAttempts: number };

export const describeActor = (a: SeedActor): string => `Fetching ${a.name} (${a.tmdbId})`;

export const actorFailure = (a: SeedActor, err: unknown): FailureRecord => ({
  tmdbId: a.tmdbId,
  name: a.name,
  error: describeError(err),
  attempts: a.priorAttempts + 1,
});

/** Throws if the actor fails; a film failure is recorded and the actor still succeeds. */
export async function seedOneActor(tmdbId: number, filmFailures: FilmFailureRecord[]): Promise<void> {
  const actorRow = await withTmdbRetry(() => ensureActor(tmdbId));
  if (!actorRow) throw new Error("ensureActor returned null");

  const films = await db
    .select({
      tmdbId: agFilms.tmdbId,
      castFullyFetched: agFilms.castFullyFetched,
    })
    .from(agActedIn)
    .innerJoin(agFilms, eq(agFilms.tmdbId, agActedIn.movieTmdbId))
    .where(
      and(
        eq(agActedIn.actorTmdbId, tmdbId),
        or(isNull(agActedIn.billingOrder), lte(agActedIn.billingOrder, BILLING_CUTOFF)),
      ),
    );

  for (const film of films) {
    if (film.castFullyFetched) continue;
    try {
      await withTmdbRetry(() => ensureMovieWithCast(film.tmdbId, { fallbackToCache: false }));
    } catch (err) {
      // attempts=1 because this is the first time the film itself has been tried.
      filmFailures.push({
        filmId: film.tmdbId,
        fromActorId: tmdbId,
        error: describeError(err),
        attempts: 1,
      });
    }
  }
}

async function preflight(
  actors: Array<{ tmdbId: number; name: string }>,
): Promise<void> {
  const ids = actors.map((a) => a.tmdbId);
  const fetched = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(agActors)
    .where(and(inArray(agActors.tmdbId, ids), eq(agActors.fullyFetched, true)));

  const alreadyFetched = fetched[0]?.count ?? 0;
  const toProcess = actors.length - alreadyFetched;
  // Rough envelope: 1 person call + ~5-10 unique film calls per remaining
  // actor after dedup. Films are heavily shared across popular actors.
  const estLow = Math.max(0, toProcess * 5);
  const estHigh = Math.max(0, toProcess * 10);
  const minLow = Math.max(1, Math.round(estLow / 600));
  const minHigh = Math.max(2, Math.round(estHigh / 300));

  console.log(`\nSeeding plan:`);
  console.log(`  Top actors to seed:    ${actors.length}`);
  console.log(`  Already fully fetched: ${alreadyFetched}`);
  console.log(`  Actors to process:     ${toProcess}`);
  console.log(
    `  Est. TMDB calls:       ~${estLow.toLocaleString()}-${estHigh.toLocaleString()}`,
  );
  console.log(`  Est. runtime:          ~${minLow}-${minHigh} min`);
}

// Deletes the file when both lists are empty so a "retry until gone" loop
// terminates. Logs its own action, so callers don't.
export function writeOrDeleteFailures(
  actorFailures: FailureRecord[],
  filmFailures: FilmFailureRecord[],
): void {
  if (actorFailures.length === 0 && filmFailures.length === 0) {
    if (fs.existsSync(FAILURES_PATH)) {
      fs.unlinkSync(FAILURES_PATH);
      console.log(`No failures — removed ${FAILURES_PATH}`);
    }
    return;
  }
  const payload = {
    completedAt: new Date().toISOString(),
    actorFailureCount: actorFailures.length,
    filmFailureCount: filmFailures.length,
    actorFailures,
    filmFailures,
  };
  fs.writeFileSync(FAILURES_PATH, JSON.stringify(payload, null, 2));
  console.log(`Failures written to ${FAILURES_PATH}`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  console.log(`Target DB:   ${getDbHost()}`);
  console.log(`Limit:       ${args.limit}`);
  console.log(`Concurrency: ${args.concurrency}`);
  console.log(`Start page:  ${args.startPage}`);

  console.log(`\nFetching popular actor IDs from TMDB...`);
  const actors = await fetchPopularActorIds(args.limit, args.startPage);
  console.log(`Got ${actors.length} actors.`);

  await preflight(actors);

  if (args.dryRun) {
    console.log(`\nDry run; exiting without writes.`);
    process.exit(0);
  }

  const proceed = await confirm("\nProceed? [y/N] ");
  if (!proceed) {
    console.log("Aborted.");
    process.exit(0);
  }

  const actorFailures: FailureRecord[] = [];
  const filmFailures: FilmFailureRecord[] = [];

  onInterrupt(() => {
    // An early interrupt must not clobber a previous run's file, so only
    // flush once something has actually accumulated.
    if (actorFailures.length > 0 || filmFailures.length > 0) {
      writeOrDeleteFailures(actorFailures, filmFailures);
    }
  });

  console.log("");
  await runTracked(
    actors.map((a) => ({ ...a, priorAttempts: 0 })),
    {
      concurrency: args.concurrency,
      labels: {
        successLabel: "Actors successfully seeded",
        remainingLabel: "Actors remaining",
        failureLabel: "Failed seedings",
      },
      describe: describeActor,
      run: (actor) => seedOneActor(actor.tmdbId, filmFailures),
      onError: (actor, err) => actorFailures.push(actorFailure(actor, err)),
    },
  );

  const successfulActors = actors.length - actorFailures.length;
  const partialSuccessActors = new Set(filmFailures.map((f) => f.fromActorId))
    .size;

  console.log(`\nDone.`);
  console.log(`  Successful actors:       ${successfulActors}`);
  console.log(`  Failed actors:           ${actorFailures.length}`);
  console.log(
    `  Partial successes:       ${partialSuccessActors} (actors with >=1 film hydration failure)`,
  );
  console.log(`  Film hydration failures: ${filmFailures.length}`);

  writeOrDeleteFailures(actorFailures, filmFailures);

  process.exit(0);
}

if (require.main === module) runBatchScript(main);
