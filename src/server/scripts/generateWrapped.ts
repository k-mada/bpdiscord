import "dotenv/config";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { fetchPersonProfilePath, setTmdbTimeout } from "../controllers/graphController";
import { WRAPPED_RULES, WRAPPED_VERSION, assertWrapped, type Wrapped, type WrappedRules } from "../../shared/wrapped";
import type { Tx } from "../wrapped/base";
import * as activity from "../wrapped/activity";
import * as breadth from "../wrapped/breadth";
import * as rankings from "../wrapped/rankings";
import { findEdition } from "../wrapped/edition";
import { wrappedPaths, writeWrappedFiles } from "./renderWrapped";
import { BATCH_TMDB_TIMEOUT_MS, confirm, getDbHost, parsePosInt, withTmdbRetry } from "./seedActorGraph";

interface Args {
  year: number;
  yes: boolean;
  out: string;
}

const defaultOut = (year: number) => wrappedPaths(year).data;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// The root script cd's into src/server; INIT_CWD is where the user typed the command.
function resolveOut(raw: string | undefined): string {
  if (!raw || raw.startsWith("-")) fail("--out needs a file path");
  return path.resolve(process.env.INIT_CWD ?? process.cwd(), raw);
}

export function parseArgs(argv: string[]): Args {
  let year: number | null = null;
  let yes = false;
  let out: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--year") year = parsePosInt(argv[++i], "year");
    else if (arg === "--out") out = resolveOut(argv[++i]);
    else if (arg === "--yes" || arg === "-y") yes = true;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: yarn wrapped:generate --year YYYY [--out FILE] [--yes]");
      process.exit(0);
    } else fail(`Unknown argument: ${arg}`);
  }
  if (year === null) fail("--year is required");
  return { year, yes, out: out ?? defaultOut(year) };
}

export function readOnly<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    return work(tx);
  });
}

/** Every slide except the director faces, which need TMDB (see `fillDirectorFaces`). */
export async function buildWrapped(
  tx: Tx,
  year: number,
  rules: WrappedRules = WRAPPED_RULES,
): Promise<Omit<Wrapped, "directors"> & { directors: breadth.DirectorRow[] }> {
  return {
    version: WRAPPED_VERSION,
    year,
    dataThrough: await activity.dataThrough(tx, year),
    rules,
    intro: await activity.intro(tx, year),
    hours: await activity.hours(tx, year),
    ratings: await activity.ratings(tx, year),
    rewatch: await activity.rewatch(tx, year),
    heat: await activity.heat(tx, year),
    when: await activity.when(tx, year),
    days: await activity.days(tx, year, rules),
    opening: await activity.opening(tx, year),
    decades: await breadth.decades(tx, year, rules),
    genres: await breadth.genres(tx, year, rules),
    lang: await breadth.lang(tx, year),
    solo: await breadth.solo(tx, year, rules),
    directors: await breadth.directors(tx, year),
    actors: await breadth.actors(tx, year, rules),
    rate: await breadth.rate(tx, year),
    divisive: await rankings.divisive(tx, year, rules),
    lb: await rankings.lb(tx, year, rules),
    hater: await rankings.hater(tx, year, rules),
    foty: await rankings.foty(tx, year, rules),
  };
}

type FaceLookup = (personId: number) => Promise<string | null>;

/** Directors are not in ag_actors (AGENTS.md), so their photos come from TMDB here. */
export async function fillDirectorFaces(rows: breadth.DirectorRow[], lookup: FaceLookup): Promise<Wrapped["directors"]> {
  const filled: Wrapped["directors"] = [];
  for (const { personIds, ...row } of rows) {
    let face: string | null = null;
    for (const id of personIds) {
      face = await lookup(id);
      if (face) break;
    }
    filled.push({ ...row, face });
  }
  return filled;
}

const tmdbProfile: FaceLookup = (personId) => withTmdbRetry(() => fetchPersonProfilePath(personId));

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export const serialize = (w: object): string => `${JSON.stringify(sortKeys(w), null, 2)}\n`;

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(`Target DB: ${getDbHost()}`);
  console.log(`Year: ${args.year} → ${args.out}`);
  if (!args.yes && !(await confirm("Generate Wrapped from this database? [y/N] "))) process.exit(1);

  const edition = findEdition(args.year);
  const rules = { ...WRAPPED_RULES, ...edition?.rules };
  const raw = await readOnly((tx) => buildWrapped(tx, args.year, rules));
  setTmdbTimeout(BATCH_TMDB_TIMEOUT_MS);
  const wrapped: Wrapped = { ...raw, directors: await fillDirectorFaces(raw.directors, tmdbProfile) };
  assertWrapped(wrapped);
  // The page renders before anything is written, so a render error leaves both files as they were.
  const written =
    args.out === defaultOut(args.year) && edition
      ? writeWrappedFiles(wrapped, serialize(wrapped))
      : (writeFileSync(args.out, serialize(wrapped)), [args.out]);
  console.log(`Wrote ${written.join(", ")} (data through ${wrapped.dataThrough})`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    // Message only: util.inspect of an AxiosError prints the Bearer token.
    console.error("Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
