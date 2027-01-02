import { describe, it, expect, afterEach, vi } from "vitest";

import { verifyCronSecret, verifyWorkerSecret } from "../middleware/cronAuth";
import { mockReqRes } from "./helpers/mockReqRes";

const run = (authorization?: string) => {
  const m = mockReqRes({ headers: authorization ? { authorization } : {} });
  const next = vi.fn();
  verifyCronSecret(m.req, m.res, next);
  return { ...m, next };
};

describe("verifyCronSecret", () => {
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it('rejects when CRON_SECRET is unset even if the header is "Bearer "', () => {
    delete process.env.CRON_SECRET;
    const { statusCalls, next } = run("Bearer ");
    expect(statusCalls).toEqual([401]);
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects when CRON_SECRET is empty", () => {
    process.env.CRON_SECRET = "";
    expect(run("Bearer ").statusCalls).toEqual([401]);
  });

  it("rejects a missing or wrong header", () => {
    process.env.CRON_SECRET = "a-sufficiently-long-secret";
    expect(run().statusCalls).toEqual([401]);
    expect(run("Bearer nope").statusCalls).toEqual([401]);
  });

  it("accepts the exact bearer", () => {
    process.env.CRON_SECRET = "a-sufficiently-long-secret";
    const { statusCalls, next } = run("Bearer a-sufficiently-long-secret");
    expect(statusCalls).toEqual([]);
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("verifyWorkerSecret", () => {
  const saved = { worker: process.env.WORKER_SHARED_SECRET, cron: process.env.CRON_SECRET };
  afterEach(() => {
    for (const [key, value] of [["WORKER_SHARED_SECRET", saved.worker], ["CRON_SECRET", saved.cron]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const runWorker = (authorization?: string) => {
    const m = mockReqRes({ headers: authorization ? { authorization } : {} });
    const next = vi.fn();
    verifyWorkerSecret(m.req, m.res, next);
    return { ...m, next };
  };

  it("accepts the worker secret and rejects the cron secret", () => {
    process.env.WORKER_SHARED_SECRET = "worker-secret-value";
    process.env.CRON_SECRET = "cron-secret-value";
    expect(runWorker("Bearer worker-secret-value").next).toHaveBeenCalledOnce();
    expect(runWorker("Bearer cron-secret-value").statusCalls).toEqual([401]);
  });

  it("rejects everything when WORKER_SHARED_SECRET is unset", () => {
    delete process.env.WORKER_SHARED_SECRET;
    expect(runWorker("Bearer ").statusCalls).toEqual([401]);
  });
});
