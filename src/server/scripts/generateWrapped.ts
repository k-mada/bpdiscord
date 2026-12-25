import "dotenv/config";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { getTmdbClient, setTmdbTimeout } from "../controllers/graphController";
import { WRAPPED_VERSION, assertWrapped, type Wrapped } from "../../shared/wrapped";
import type { Tx } from "../wrapped/base";
import * as activity from "../wrapped/activity";
import * as breadth from "../wrapped/breadth";
import * as rankings from "../wrapped/rankings";
import { BATCH_TMDB_TIMEOUT_MS, confirm, getDbHost, parsePosInt, withTmdbRetry } from "./seedActorGraph";

interface Args {
  year: number;
  yes: boolean;
  out: string;
}

const defaultOut = (year: number) => path.resolve(__dirname, `../../client/data/wrapped${year}.json`);

export function parseArgs(argv: string[]): Args {
  let year = new Date().getUTCFullYear();
  let yes = false;
  let out: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--year") year = parsePosInt(argv[++i], "year");
    else if (arg === "--out") out = path.resolve(argv[++i] ?? "");
    else if (arg === "--yes" || arg === "-y") yes = true;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: yarn wrapped:generate [--year YYYY] [--out FILE] [--yes]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  return { year, yes, out: out ?? defaultOut(year) };
}

export function readOnly<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    return work(tx);
  });
}

/** Every slide except the director faces, which need TMDB (see `fillDirectorFaces`). */
export async function buildWrapped(tx: Tx, year: number): Promise<Wrapped & { directors: breadth.DirectorRow[] }> {
  return {
    version: WRAPPED_VERSION,
    year,
    dataThrough: await activity.dataThrough(tx, year),
    intro: await activity.intro(tx, year),
    hours: await activity.hours(tx, year),
    ratings: await activity.ratings(tx, year),
    rewatch: await activity.rewatch(tx, year),
    heat: await activity.heat(tx, year),
    when: await activity.when(tx, year),
    days: await activity.days(tx, year),
    opening: await activity.opening(tx, year),
    decades: await breadth.decades(tx, year),
    genres: await breadth.genres(tx, year),
    lang: await breadth.lang(tx, year),
    solo: await breadth.solo(tx, year),
    directors: await breadth.directors(tx, year),
    actors: await breadth.actors(tx, year),
    rate: await breadth.rate(tx, year),
    divisive: await rankings.divisive(tx, year),
    lb: await rankings.lb(tx, year),
    hater: await rankings.hater(tx, year),
    foty: await rankings.foty(tx, year),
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

const tmdbProfile: FaceLookup = async (personId) => {
  const { data } = await withTmdbRetry(() => getTmdbClient().get<{ profile_path: string | null }>(`/person/${personId}`));
  return data.profile_path ?? null;
};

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

export const serialize = (w: Wrapped): string => `${JSON.stringify(sortKeys(w), null, 2)}\n`;

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  console.log(`Target DB: ${getDbHost()}`);
  console.log(`Year: ${args.year} → ${args.out}`);
  if (!args.yes && !(await confirm("Generate Wrapped from this database? [y/N] "))) process.exit(1);

  const raw = await readOnly((tx) => buildWrapped(tx, args.year));
  setTmdbTimeout(BATCH_TMDB_TIMEOUT_MS);
  const wrapped: Wrapped = { ...raw, directors: await fillDirectorFaces(raw.directors, tmdbProfile) };
  assertWrapped(wrapped);
  writeFileSync(args.out, serialize(wrapped));
  console.log(`Wrote ${args.out} (data through ${wrapped.dataThrough})`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    // Message only: util.inspect of an AxiosError prints the Bearer token.
    console.error("Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
