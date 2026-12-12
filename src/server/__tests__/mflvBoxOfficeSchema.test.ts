/**
 * Integration tests for the mflv box-office schema.
 *
 * Run with: NODE_ENV=test yarn test mflvBoxOfficeSchema
 */

import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { mflFilms, mflvJobs } from "../db/schema";
import { isUniqueViolation } from "../db/utils";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const pgCode = (e: unknown): unknown =>
  (e as { code?: unknown })?.code ?? (e as { cause?: { code?: unknown } })?.cause?.code;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e
  );

const insertRunning = (kind: string) =>
  db.insert(mflvJobs).values({ kind, trigger: "schedule", status: "running" });

describe("mflv box-office schema", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(cleanDatabase);
  afterAll(closeDatabase);

  it("seeds 10 box-office rules", async () => {
    const rows = await db.execute<{ kind: string; usd: string | null; points: number }>(
      sql`SELECT kind, threshold_usd::text AS usd, points FROM mflv_box_office_rules ORDER BY kind, mflv_box_office_rules.threshold_usd`
    );
    expect(rows.map((r) => [r.kind, r.usd, r.points])).toEqual([
      ["no1_weekend", null, 20],
      ["per_million", null, 1],
      ["threshold", "25000000", 10],
      ["threshold", "50000000", 15],
      ["threshold", "75000000", 15],
      ["threshold", "100000000", 20],
      ["threshold", "125000000", 15],
      ["threshold", "150000000", 15],
      ["threshold", "175000000", 15],
      ["threshold", "200000000", 25],
    ]);
  });

  it("rejects a threshold rule without threshold_usd", async () => {
    const err = await failure(
      db.execute(
        sql`INSERT INTO mflv_box_office_rules (kind, threshold_usd, points) VALUES ('threshold', NULL, 5)`
      )
    );
    expect(pgCode(err)).toBe("23514");
  });

  it("allows one running box_office job beside a running snapshot job", async () => {
    await insertRunning("vulture_snapshot");
    await insertRunning("box_office");

    const err = await failure(insertRunning("box_office"));
    expect(isUniqueViolation(err, "mflv_jobs_one_running_box_office")).toBe(true);
  });

  it("rejects two MFLFilms sharing a box-office key", async () => {
    await db.insert(mflFilms).values({ filmSlug: "ebenezer-a", title: "Ebenezer" });

    const err = await failure(
      db.insert(mflFilms).values({
        filmSlug: "ebenezer-a-christmas-carol",
        title: "Ebenezer: A Christmas Carol",
        bomTitle: "Ebenezer",
      })
    );
    expect(isUniqueViolation(err, "mfl_films_bom_key")).toBe(true);
  });
});
