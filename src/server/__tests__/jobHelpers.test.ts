/**
 * Tests for the shared job helpers. callWorkerJson tests stub fetch (no DB or
 * network); the job-table tests run against the test database.
 */

import { describe, it, expect, vi, afterEach, beforeAll, beforeEach, afterAll } from "vitest";

import { eq } from "drizzle-orm";

import {
  STALE_JOB_MESSAGE,
  STALE_RUNNING_MS,
  type JobTable,
  callWorkerJson,
  cancelJob,
  getJob,
  insertRunningJob,
} from "../controllers/jobHelpers";
import { db } from "../db";
import { refreshJobs, userScrapeJobs } from "../db/schema";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const config = { url: "http://worker.test", sharedSecret: "secret" };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("callWorkerJson", () => {
  it("returns the parsed body and sends the bearer token + JSON payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ lbusername: "alice", watch_items: 3, upserted: 3 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callWorkerJson(config, "/refresh-user", {
      lbusername: "alice",
    });
    expect(result).toEqual({ lbusername: "alice", watch_items: 3, upserted: 3 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://worker.test/refresh-user");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer secret");
    expect(JSON.parse(init.body)).toEqual({ lbusername: "alice" });
  });

  it("throws on non-2xx, surfacing the status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("private user", { status: 502 })),
    );
    await expect(
      callWorkerJson(config, "/refresh-user", { lbusername: "ghost" }),
    ).rejects.toThrow(/502/);
  });

  it("aborts and rejects when the worker exceeds the timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        (_url, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      ),
    );
    await expect(
      callWorkerJson(config, "/refresh-user", {}, 10),
    ).rejects.toThrow();
  });
});

describe("job tables", () => {
  const ALICE = "11111111-1111-1111-1111-111111111111";
  const BOB = "22222222-2222-2222-2222-222222222222";

  beforeAll(() => {
    assertTestEnvironment();
  });

  beforeEach(async () => {
    await cleanDatabase();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it("mflv_jobs single-flight spans both snapshot kinds", async () => {
    const first = await insertRunningJob("mflv_jobs", {
      kind: "vulture_snapshot",
      trigger: "admin",
      startedBy: ALICE,
    });
    if (!first.ok) throw new Error("first insert should succeed");

    await expect(
      insertRunningJob("mflv_jobs", {
        kind: "vulture_wayback",
        trigger: "admin",
        startedBy: ALICE,
      }),
    ).rejects.toMatchObject({ cause: { constraint_name: "mflv_jobs_one_running_snapshot" } });
  });

  it("mflv_jobs accepts a null started_by for scheduled runs", async () => {
    const result = await insertRunningJob("mflv_jobs", {
      kind: "vulture_snapshot",
      trigger: "schedule",
    });
    expect(result.ok).toBe(true);
  });

  it("cancelJob without startedBy cancels a scheduled mflv job", async () => {
    const inserted = await insertRunningJob("mflv_jobs", {
      kind: "vulture_snapshot",
      trigger: "schedule",
    });
    if (!inserted.ok) throw new Error("insert should succeed");

    expect(await cancelJob("mflv_jobs", inserted.jobId)).toBe("cancelled");
    const row = await getJob("mflv_jobs", inserted.jobId);
    expect(row?.status).toBe("cancelled");
  });

  it("cancelJob with a wrong startedBy still returns not_found", async () => {
    const inserted = await insertRunningJob("refresh_jobs", {
      startedBy: ALICE,
    });
    if (!inserted.ok) throw new Error("insert should succeed");

    expect(await cancelJob("refresh_jobs", inserted.jobId, BOB)).toBe(
      "not_found",
    );
  });

  it("cancelJob with an empty startedBy keeps the owner scope", async () => {
    const inserted = await insertRunningJob("refresh_jobs", {
      startedBy: ALICE,
    });
    if (!inserted.ok) throw new Error("insert should succeed");

    // started_by is a uuid column, so the scoped query rejects "" instead of matching nothing.
    await expect(cancelJob("refresh_jobs", inserted.jobId, "")).rejects.toThrow();
    const row = await getJob("refresh_jobs", inserted.jobId);
    expect(row?.status).toBe("running");
  });

  describe("stale running rows", () => {
    const TABLES = [
      { table: "refresh_jobs", ref: refreshJobs, fields: { startedBy: ALICE } },
      {
        table: "user_scrape_jobs",
        ref: userScrapeJobs,
        fields: { startedBy: ALICE, lbusername: "alice" },
      },
    ] as const;

    async function insertRunningAged(
      table: JobTable,
      ref: typeof refreshJobs | typeof userScrapeJobs,
      fields: Record<string, unknown>,
      ageMs: number,
    ): Promise<string> {
      const inserted = await insertRunningJob(table, fields);
      if (!inserted.ok) throw new Error("insert should succeed");
      await db
        .update(ref)
        .set({ updatedAt: new Date(Date.now() - ageMs) })
        .where(eq(ref.id, inserted.jobId));
      return inserted.jobId;
    }

    it("uses a 15-minute threshold for refresh and user-scrape jobs", () => {
      expect(STALE_RUNNING_MS.refresh_jobs).toBe(15 * 60_000);
      expect(STALE_RUNNING_MS.user_scrape_jobs).toBe(15 * 60_000);
    });

    describe.each(TABLES)("$table", ({ table, ref, fields }) => {
      const threshold = STALE_RUNNING_MS[table];

      it("insertRunningJob fails a stale running row and takes the slot", async () => {
        const staleId = await insertRunningAged(table, ref, fields, threshold + 60_000);

        const result = await insertRunningJob(table, fields);

        if (!result.ok) throw new Error("insert should take the stale slot");
        expect(result.jobId).not.toBe(staleId);
        const old = await getJob(table, staleId);
        expect(old?.status).toBe("failed");
        expect(old?.finishedAt).toBeInstanceOf(Date);
        expect(old?.errors).toEqual([expect.objectContaining({ error: STALE_JOB_MESSAGE })]);
      });

      it("concurrent starts on a stale row: the loser points at the winner", async () => {
        const staleId = await insertRunningAged(table, ref, fields, threshold + 60_000);

        const results = await Promise.all([
          insertRunningJob(table, fields),
          insertRunningJob(table, fields),
        ]);

        const winners = results.filter((r) => r.ok);
        const losers = results.filter((r) => !r.ok);
        expect(winners).toHaveLength(1);
        expect(losers).toEqual([{ ok: false, conflictWithJobId: winners[0]!.jobId }]);
        expect((await getJob(table, staleId))?.status).toBe("failed");
      });

      it("insertRunningJob leaves a recently updated running row alone", async () => {
        const runningId = await insertRunningAged(table, ref, fields, threshold - 60_000);

        const result = await insertRunningJob(table, fields);

        expect(result).toEqual({ ok: false, conflictWithJobId: runningId });
        expect((await getJob(table, runningId))?.status).toBe("running");
      });

      it("getJob reports a stale running row as failed", async () => {
        const staleId = await insertRunningAged(table, ref, fields, threshold + 60_000);

        const row = await getJob(table, staleId, ALICE);

        expect(row?.status).toBe("failed");
        expect(row?.errors).toEqual([expect.objectContaining({ error: STALE_JOB_MESSAGE })]);
      });

      it("getJob leaves a recently updated running row alone", async () => {
        const runningId = await insertRunningAged(table, ref, fields, threshold - 60_000);

        expect((await getJob(table, runningId, ALICE))?.status).toBe("running");
      });

      it("getJob does not touch another user's stale row", async () => {
        const staleId = await insertRunningAged(table, ref, fields, threshold + 60_000);

        expect(await getJob(table, staleId, BOB)).toBeNull();
        const [row] = await db.select().from(ref).where(eq(ref.id, staleId));
        expect(row?.status).toBe("running");
      });
    });
  });
});
