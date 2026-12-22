import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError } from "axios";
import { TmdbNotFoundError } from "../controllers/graphController";
import { getDbHost, withTmdbRetry } from "../scripts/seedActorGraph";
import { usesTransactionPooler } from "../db";

const transportError = (code: string) => new AxiosError(`failed: ${code}`, code);

const httpError = (status: number) =>
  Object.assign(new AxiosError(`status ${status}`), { response: { status, headers: {} } });

const run = async <T>(fn: () => Promise<T>) => {
  const settled = withTmdbRetry(fn).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  return settled;
};

describe("withTmdbRetry", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([AxiosError.ECONNABORTED, AxiosError.ETIMEDOUT, "ECONNRESET", AxiosError.ERR_NETWORK])(
    "retries a %s, which carries no HTTP response",
    async (code) => {
      const fn = vi.fn().mockRejectedValueOnce(transportError(code)).mockResolvedValueOnce("ok");

      expect(await run(fn)).toEqual({ value: "ok" });
      expect(fn).toHaveBeenCalledTimes(2);
    },
  );

  it("still retries 429 and 5xx", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(httpError(429))
      .mockRejectedValueOnce(httpError(503))
      .mockResolvedValueOnce("ok");

    expect(await run(fn)).toEqual({ value: "ok" });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["a 400", httpError(400)],
    ["a TMDB 404", new TmdbNotFoundError("TMDB resource not found: /movie/1")],
    ["a cancelled request", transportError(AxiosError.ERR_CANCELED)],
    ["a non-HTTP error", new Error("deadlock detected")],
  ])("does not retry %s", async (_label, error) => {
    const fn = vi.fn().mockRejectedValue(error);

    expect(await run(fn)).toEqual({ error });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after four attempts and throws the last error", async () => {
    const last = transportError(AxiosError.ECONNABORTED);
    const fn = vi.fn().mockRejectedValue(last);

    expect(await run(fn)).toEqual({ error: last });
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe("getDbHost", () => {
  const original = process.env.DATABASE_URL;
  afterEach(() => {
    process.env.DATABASE_URL = original;
  });

  it("names the pooler user, which picks the project, and drops the password", () => {
    process.env.DATABASE_URL =
      "postgresql://postgres.abcref:s3cret@aws-0-us-west-1.pooler.supabase.com:6543/postgres";
    expect(getDbHost()).toBe("postgres.abcref@aws-0-us-west-1.pooler.supabase.com:6543");
  });
});

describe("usesTransactionPooler", () => {
  it("turns prepared statements off only for the 6543 transaction pooler", () => {
    const pooler = "postgresql://postgres.ref:pw@aws-0-us-west-1.pooler.supabase.com";
    expect(usesTransactionPooler(`${pooler}:6543/postgres`)).toBe(true);
    expect(usesTransactionPooler(`${pooler}:5432/postgres`)).toBe(false);
    expect(usesTransactionPooler("postgresql://postgres:pw@127.0.0.1:54322/postgres")).toBe(false);
  });
});
