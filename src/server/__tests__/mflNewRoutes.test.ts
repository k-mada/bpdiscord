import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";

import mflNewRoutes from "../routes/mflNewRoutes";
import { routeStacks } from "./helpers/routerStack";
import { db } from "../db";
import { mflvJobs } from "../db/schema";
import { scheduleVultureSnapshot } from "../controllers/mflNewJobsController";
import { mockReqRes } from "./helpers/mockReqRes";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

describe("mflNewRoutes wiring", () => {
  const routes = routeStacks(mflNewRoutes);
  const find = (method: string, path: string) =>
    routes.find((r) => r.method === method && r.path === path)!;

  it("exposes exactly the routes it means to", () => {
    expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      "GET /admin/jobs",
      "GET /admin/jobs/:id",
      "GET /members/:playerId",
      "GET /standings",
      "POST /admin/jobs/:id/cancel",
      "POST /admin/jobs/:kind",
      "POST /internal/schedule/vulture-snapshot",
    ]);
  });

  it("GET /standings carries no auth middleware", () => {
    const route = find("GET", "/standings");

    expect(route.middleware).not.toContain("authenticateToken");
    expect(route.middleware).not.toContain("authorizeAdmin");
  });

  it("GET /members/:playerId is public and validates the id", () => {
    const { middleware } = find("GET", "/members/:playerId");

    expect(middleware).not.toContain("authenticateToken");
    expect(middleware).toContain("handleValidationErrors");
    expect(middleware.length).toBeGreaterThanOrEqual(4);
  });

  it.each([
    ["GET", "/admin/jobs"],
    ["GET", "/admin/jobs/:id"],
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

  it("the schedule route carries verifyCronSecret and no JWT middleware", () => {
    const { middleware } = find("POST", "/internal/schedule/vulture-snapshot");

    expect(middleware).toContain("verifyCronSecret");
    expect(middleware).not.toContain("authenticateToken");
    expect(middleware).not.toContain("authorizeAdmin");
  });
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
});
