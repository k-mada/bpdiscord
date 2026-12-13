import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";

import type { Request, Response } from "express";
import mflNewRoutes from "../routes/mflNewRoutes";
import { routeStacks } from "./helpers/routerStack";
import { db } from "../db";
import { mflvJobs } from "../db/schema";
import { scheduleBoxOffice, scheduleVultureSnapshot } from "../controllers/mflNewJobsController";
import { mockReqRes } from "./helpers/mockReqRes";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

type Handle = (req: Request, res: Response, next: () => void) => unknown;

function memberHandlers(): Handle[] {
  const layers = (mflNewRoutes as unknown as {
    stack: { route?: { path: string; stack: { handle: Handle }[] } }[];
  }).stack;
  const route = layers.find((l) => l.route?.path === "/members/:playerId")?.route;
  return route!.stack.map((s) => s.handle);
}

describe("mflNewRoutes wiring", () => {
  const routes = routeStacks(mflNewRoutes);
  const find = (method: string, path: string) =>
    routes.find((r) => r.method === method && r.path === path)!;

  it("exposes exactly the routes it means to", () => {
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      "GET /admin/box-office-flags",
      "GET /admin/jobs",
      "GET /admin/jobs/:id",
      "GET /admin/unmapped-titles",
      "GET /films/:filmSlug",
      "GET /members/:playerId",
      "GET /standings",
      "POST /admin/jobs/:id/cancel",
      "POST /admin/jobs/:kind",
      "POST /internal/schedule/box-office",
      "POST /internal/schedule/vulture-snapshot",
    ]);
  });

  it("GET /films/:filmSlug is public and validates the slug", () => {
    const route = find("GET", "/films/:filmSlug");

    expect(route.middleware).not.toContain("authenticateToken");
    expect(route.middleware).toContain("handleValidationErrors");
  });

  it("GET /standings carries no auth middleware", () => {
    const route = find("GET", "/standings");

    expect(route.middleware).not.toContain("authenticateToken");
    expect(route.middleware).not.toContain("authorizeAdmin");
  });

  it("GET /members/:playerId carries no auth middleware", () => {
    const { middleware } = find("GET", "/members/:playerId");

    expect(middleware).not.toContain("authenticateToken");
    expect(middleware).not.toContain("authorizeAdmin");
  });

  it.each([
    ["abc", [400]],
    ["0", [400]],
    ["99999999999999999999", [400]],
    ["7", []],
  ])("GET /members/%s answers %j before the handler", async (playerId, statuses) => {
    const handlers = memberHandlers();
    const { req, res, statusCalls } = mockReqRes({ params: { playerId } });
    let reached = false;
    for (const handle of handlers.slice(0, -1)) {
      let advanced = false;
      await handle(req, res, () => (advanced = true));
      if (!advanced) break;
      reached = handle === handlers.at(-2);
    }

    expect(statusCalls).toEqual(statuses);
    expect(reached).toBe(statuses.length === 0);
  });

  it.each([
    ["GET", "/admin/jobs"],
    ["GET", "/admin/jobs/:id"],
    ["GET", "/admin/unmapped-titles"],
    ["GET", "/admin/box-office-flags"],
    ["POST", "/admin/jobs/:id/cancel"],
    ["POST", "/admin/jobs/:kind"],
  ])("%s %s authenticates before authorizing admin", (method, path) => {
    const { middleware } = find(method, path);

    expect(middleware).toContain("authenticateToken");
    expect(middleware.indexOf("authenticateToken")).toBeLessThan(
      middleware.indexOf("authorizeAdmin"),
    );
    expect(middleware.indexOf("authorizeAdmin")).toBeGreaterThan(-1);
  });

  it.each(["/internal/schedule/vulture-snapshot", "/internal/schedule/box-office"])(
    "%s carries verifyCronSecret and no JWT middleware",
    (path) => {
      const { middleware } = find("POST", path);

      expect(middleware).toContain("verifyCronSecret");
      expect(middleware).not.toContain("authenticateToken");
      expect(middleware).not.toContain("authorizeAdmin");
    },
  );
});

describe("schedule handler", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    process.env.WORKER_URL = "http://worker.test";
    process.env.WORKER_SHARED_SECRET = "secret";
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(closeDatabase);

  it("answers 200 skipped when a vulture_snapshot job is already running", async () => {
    await db.insert(mflvJobs).values({
      kind: "vulture_snapshot",
      trigger: "admin",
      status: "running",
      updatedAt: new Date(Date.now() - 5 * 60_000),
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await scheduleVultureSnapshot(req, res);

    expect(statusCalls).toEqual([200]);
    expect(jsonCalls).toEqual([{ data: { skipped: "already_running" } }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 200 skipped when a box_office job is already running", async () => {
    await db.insert(mflvJobs).values({ kind: "box_office", trigger: "schedule", status: "running" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await scheduleBoxOffice(req, res);

    expect(statusCalls).toEqual([200]);
    expect(jsonCalls).toEqual([{ data: { skipped: "already_running" } }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
