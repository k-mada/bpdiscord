import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { mflvJobs } from "../db/schema";
import { STALE_RUNNING_MS } from "../controllers/jobHelpers";
import {
  cancelMflvJob,
  dbLatestMflvJobs,
  getMflvJob,
  startMflvJob,
  triggerMflvJob,
} from "../controllers/mflNewJobsController";
import { mockReqRes } from "./helpers/mockReqRes";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const ADMIN = "11111111-1111-1111-1111-111111111111";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const okFetch = () =>
  vi.fn().mockResolvedValue(
    new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }),
  );

describe("mflNewJobsController", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    process.env.WORKER_URL = "http://worker.test";
    process.env.WORKER_SHARED_SECRET = "secret";
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(closeDatabase);

  describe("dbLatestMflvJobs", () => {
    it("returns the newest snapshot row", async () => {
      await db.insert(mflvJobs).values([
        {
          kind: "vulture_snapshot",
          trigger: "schedule",
          status: "completed",
          startedAt: new Date("2026-12-01T00:00:00Z"),
        },
        {
          kind: "vulture_snapshot",
          trigger: "schedule",
          status: "failed",
          startedAt: new Date("2026-12-02T00:00:00Z"),
        },
      ]);

      const latest = await dbLatestMflvJobs();

      expect(latest.vulture_snapshot?.status).toBe("failed");
    });

    it("returns null when no snapshot job has run", async () => {
      expect(await dbLatestMflvJobs()).toEqual({ vulture_snapshot: null, box_office: null });
    });

    it("latest jobs returns both kinds", async () => {
      await db.insert(mflvJobs).values([
        { kind: "vulture_snapshot", trigger: "schedule", status: "completed" },
        { kind: "box_office", trigger: "admin", status: "failed" },
      ]);

      const latest = await dbLatestMflvJobs();

      expect(latest.vulture_snapshot?.status).toBe("completed");
      expect(latest.box_office?.status).toBe("failed");
    });
  });

  describe("startMflvJob", () => {
    it("inserts, posts only the job id to the worker, and answers 202", async () => {
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);

      const result = await startMflvJob("vulture_snapshot", "schedule", null);

      expect(result.status).toBe(202);
      const jobId = (result.body as { data: { job_id: string } }).data.job_id;
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("http://worker.test/mfl/vulture-snapshot");
      expect(JSON.parse(init.body)).toEqual({ job_id: jobId });
      const [row] = await db.select().from(mflvJobs).where(eq(mflvJobs.id, jobId));
      expect(row).toMatchObject({ trigger: "schedule", startedBy: null, status: "running" });
    });

    it("starts box_office on /mfl/box-office", async () => {
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);

      const result = await startMflvJob("box_office", "admin", ADMIN);

      expect(result.status).toBe(202);
      expect(fetchMock.mock.calls[0]![0]).toBe("http://worker.test/mfl/box-office");
    });

    it("a running snapshot job does not block box_office", async () => {
      await db
        .insert(mflvJobs)
        .values({ kind: "vulture_snapshot", trigger: "schedule", status: "running" });
      vi.stubGlobal("fetch", okFetch());

      const first = await startMflvJob("box_office", "schedule", null);
      expect(first.status).toBe(202);
      const second = await startMflvJob("box_office", "admin", ADMIN);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({
        error: "Another box_office job is already running",
        data: { existing_job_id: (first.body as { data: { job_id: string } }).data.job_id },
      });
    });

    it("answers 409 with the running id", async () => {
      const [running] = await db
        .insert(mflvJobs)
        .values({ kind: "vulture_snapshot", trigger: "admin", status: "running" })
        .returning({ id: mflvJobs.id });
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);

      const result = await startMflvJob("vulture_snapshot", "admin", ADMIN);

      expect(result.status).toBe(409);
      expect(result.body).toMatchObject({ data: { existing_job_id: running!.id } });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fails a stale running row and starts a new job", async () => {
      expect(STALE_RUNNING_MS.mflv_jobs).toBe(30 * 60_000);
      const [stale] = await db
        .insert(mflvJobs)
        .values({
          kind: "vulture_snapshot",
          trigger: "schedule",
          status: "running",
          updatedAt: minutesAgo(31),
        })
        .returning({ id: mflvJobs.id });
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);

      const result = await startMflvJob("vulture_snapshot", "schedule", null);

      expect(result.status).toBe(202);
      const jobId = (result.body as { data: { job_id: string } }).data.job_id;
      expect(jobId).not.toBe(stale!.id);
      const [old] = await db.select().from(mflvJobs).where(eq(mflvJobs.id, stale!.id));
      expect(old?.status).toBe("failed");
      expect(old?.errors).toEqual([
        expect.objectContaining({ error: "stale: worker stopped reporting" }),
      ]);
      const [fresh] = await db.select().from(mflvJobs).where(eq(mflvJobs.id, jobId));
      expect(fresh?.status).toBe("running");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("answers 409 and leaves a recently updated running row alone", async () => {
      const [running] = await db
        .insert(mflvJobs)
        .values({
          kind: "vulture_snapshot",
          trigger: "schedule",
          status: "running",
          updatedAt: minutesAgo(5),
        })
        .returning({ id: mflvJobs.id });
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);

      const result = await startMflvJob("vulture_snapshot", "admin", ADMIN);

      expect(result).toEqual({
        status: 409,
        body: {
          error: "Another vulture_snapshot job is already running",
          data: { existing_job_id: running!.id },
        },
      });
      const [row] = await db.select().from(mflvJobs).where(eq(mflvJobs.id, running!.id));
      expect(row?.status).toBe("running");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("answers 500 before inserting when the worker is not configured", async () => {
      delete process.env.WORKER_URL;

      const result = await startMflvJob("vulture_snapshot", "admin", ADMIN);

      expect(result.status).toBe(500);
      expect(await db.select().from(mflvJobs)).toHaveLength(0);
    });

    it("rolls the row back to failed and answers 502 when the handoff fails", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("boom", { status: 503 })));

      const result = await startMflvJob("vulture_snapshot", "admin", ADMIN);

      expect(result.status).toBe(502);
      const [row] = await db.select().from(mflvJobs);
      expect(row?.status).toBe("failed");
      await expect(startMflvJob("vulture_snapshot", "admin", ADMIN)).resolves.toMatchObject({
        status: 502,
      });
    });
  });

  describe("triggerMflvJob", () => {
    it("answers 400 for an unknown kind", async () => {
      const { req, res, statusCalls } = mockReqRes({
        params: { kind: "bogus" },
        user: { id: ADMIN },
      });
      await triggerMflvJob(req, res);
      expect(statusCalls).toEqual([400]);
    });

    it("answers 400 for vulture_wayback", async () => {
      const fetchMock = okFetch();
      vi.stubGlobal("fetch", fetchMock);
      const { req, res, statusCalls } = mockReqRes({
        params: { kind: "vulture_wayback" },
        user: { id: ADMIN },
      });
      await triggerMflvJob(req, res);
      expect(statusCalls).toEqual([400]);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("admin read and cancel", () => {
    it("reads and cancels a scheduled job that has no owner", async () => {
      const [job] = await db
        .insert(mflvJobs)
        .values({ kind: "vulture_snapshot", trigger: "schedule", status: "running" })
        .returning({ id: mflvJobs.id });
      const id = job!.id;

      const read = mockReqRes({ params: { id }, user: { id: ADMIN } });
      await getMflvJob(read.req, read.res);
      expect(read.statusCalls).toEqual([]);
      expect(read.jsonCalls[0]).toMatchObject({ data: { id } });

      const cancel = mockReqRes({ params: { id }, user: { id: ADMIN } });
      await cancelMflvJob(cancel.req, cancel.res);
      expect(cancel.jsonCalls[0]).toEqual({ data: { id, status: "cancelled" } });

      const again = mockReqRes({ params: { id }, user: { id: ADMIN } });
      await cancelMflvJob(again.req, again.res);
      expect(again.statusCalls).toEqual([409]);
    });

    it("answers 500 when the database rejects the read or the cancel", async () => {
      const params = { id: "not-a-uuid" };
      const read = mockReqRes({ params, user: { id: ADMIN } });
      const cancel = mockReqRes({ params, user: { id: ADMIN } });
      const error = vi.spyOn(console, "error").mockImplementation(() => {});

      await getMflvJob(read.req, read.res);
      await cancelMflvJob(cancel.req, cancel.res);

      expect(read.statusCalls).toEqual([500]);
      expect(read.jsonCalls).toEqual([{ error: "Failed to load job" }]);
      expect(cancel.statusCalls).toEqual([500]);
      expect(cancel.jsonCalls).toEqual([{ error: "Failed to cancel job" }]);
      error.mockRestore();
    });

    it("answers 404 for an unknown job", async () => {
      const id = "99999999-9999-9999-9999-999999999999";
      const { req, res, statusCalls } = mockReqRes({ params: { id }, user: { id: ADMIN } });
      await getMflvJob(req, res);
      expect(statusCalls).toEqual([404]);
    });
  });
});
