import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import { enrichFilmsBatch, parseEnrichBody } from "../controllers/internalEnrichController";
import internalRoutes from "../routes/internalRoutes";
import { enrichBatch } from "../scripts/enrichFilms";
import { mockReqRes } from "./helpers/mockReqRes";
import { routeStacks } from "./helpers/routerStack";

vi.mock("../scripts/enrichFilms", () => ({ enrichBatch: vi.fn() }));

const NOW = new Date("2027-01-02T00:00:00Z");

describe("internalRoutes wiring", () => {
  it("gates POST /enrich-films behind the worker secret", () => {
    const routes = routeStacks(internalRoutes);
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual(["POST /enrich-films"]);
    expect(routes[0]?.middleware).toContain("verifyWorkerSecret");
  });
});

describe("parseEnrichBody", () => {
  it("applies defaults", () => {
    expect(parseEnrichBody({ year: 2026 }, NOW)).toEqual({ year: 2026, limit: 25, skipIds: [] });
  });

  it.each([
    [{}, "year"],
    [{ year: "2026" }, "year"],
    [{ year: 2010 }, "year"],
    [{ year: 2028 }, "year"],
    [{ year: 2026, limit: 0 }, "limit"],
    [{ year: 2026, limit: 51 }, "limit"],
    [{ year: 2026, limit: 2.5 }, "limit"],
    [{ year: 2026, skip_ids: "1" }, "skip_ids"],
    [{ year: 2026, skip_ids: [1, "2"] }, "skip_ids"],
    [{ year: 2026, skip_ids: Array.from({ length: 5001 }, (_, i) => i + 1) }, "skip_ids"],
  ])("rejects %j", (body, field) => {
    expect(parseEnrichBody(body, NOW)).toEqual({ error: expect.stringContaining(field) });
  });
});

describe("enrichFilmsBatch", () => {
  const savedToken = process.env.TMDB_READ_API_TOKEN;
  beforeEach(() => {
    process.env.TMDB_READ_API_TOKEN = "token";
    vi.mocked(enrichBatch).mockReset();
  });
  afterEach(() => {
    if (savedToken === undefined) delete process.env.TMDB_READ_API_TOKEN;
    else process.env.TMDB_READ_API_TOKEN = savedToken;
  });

  it("answers the batch in snake_case", async () => {
    vi.mocked(enrichBatch).mockResolvedValue({
      step: "details",
      processed: 24,
      notOnTmdb: 1,
      failures: [{ tmdbId: 7, error: "TMDB 500" }],
      remaining: 30,
    });
    const m = mockReqRes({ body: { year: 2026, limit: 25, skip_ids: [3] } });
    await enrichFilmsBatch(m.req, m.res);
    expect(enrichBatch).toHaveBeenCalledWith(2026, { limit: 25, skipIds: [3] });
    expect(m.statusCalls).toEqual([]);
    expect(m.jsonCalls).toEqual([
      { step: "details", processed: 24, not_on_tmdb: 1, failures: [{ tmdb_id: 7, error: "TMDB 500" }], remaining: 30 },
    ]);
  });

  it("answers 400 on a bad body without enriching", async () => {
    const m = mockReqRes({ body: { year: 1999 } });
    await enrichFilmsBatch(m.req, m.res);
    expect(m.statusCalls).toEqual([400]);
    expect(enrichBatch).not.toHaveBeenCalled();
  });

  it("answers 500 without a TMDB token", async () => {
    delete process.env.TMDB_READ_API_TOKEN;
    const m = mockReqRes({ body: { year: 2026 } });
    await enrichFilmsBatch(m.req, m.res);
    expect(m.statusCalls).toEqual([500]);
    expect(enrichBatch).not.toHaveBeenCalled();
  });

  it("answers 500 when the batch throws", async () => {
    vi.mocked(enrichBatch).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const m = mockReqRes({ body: { year: 2026 } });
    await enrichFilmsBatch(m.req, m.res);
    expect(m.statusCalls).toEqual([500]);
  });
});
