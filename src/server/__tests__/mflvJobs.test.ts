/**
 * Integration tests for mflv_jobs single-flight.
 *
 * Run with: NODE_ENV=test yarn test
 */

import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { mflvJobs } from "../db/schema";
import { isUniqueViolation } from "../db/utils";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const insertRunning = (kind: string) =>
  db
    .insert(mflvJobs)
    .values({ kind, trigger: "admin", status: "running" })
    .returning({ id: mflvJobs.id });

describe("mflv_jobs single-flight", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(cleanDatabase);
  afterAll(closeDatabase);

  it("only one snapshot job runs at a time across kinds", async () => {
    const [live] = await insertRunning("vulture_snapshot");

    const blocked = await insertRunning("vulture_wayback").then(
      () => null,
      (e: unknown) => e
    );
    expect(isUniqueViolation(blocked, "mflv_jobs_one_running_snapshot")).toBe(true);

    await db.update(mflvJobs).set({ status: "completed" }).where(eq(mflvJobs.id, live.id));
    await expect(insertRunning("vulture_wayback")).resolves.toHaveLength(1);
  });
});
