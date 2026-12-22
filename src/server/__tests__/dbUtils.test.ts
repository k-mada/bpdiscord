import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../db", () => ({
  db: {
    transaction: vi.fn(),
  },
}));

import { db } from "../db";
import {
  dbOperation,
  describeError,
  dbQueryWithCount,
  dbMutation,
  dbTransaction,
  isUniqueViolation,
} from "../db/utils";

describe("dbOperation", () => {
  it("returns success with data on successful operation", async () => {
    const result = await dbOperation(async () => ({ id: 1, name: "test" }));

    expect(result).toEqual({
      success: true,
      data: { id: 1, name: "test" },
    });
  });

  it("returns success with null data", async () => {
    const result = await dbOperation(async () => null);

    expect(result).toEqual({
      success: true,
      data: null,
    });
  });

  it("returns failure with error message on thrown Error", async () => {
    const result = await dbOperation(async () => {
      throw new Error("Connection refused");
    });

    expect(result).toEqual({
      success: false,
      error: "Connection refused",
    });
  });

  it("returns failure with generic message on non-Error throw", async () => {
    const result = await dbOperation(async () => {
      throw "string error";
    });

    expect(result).toEqual({
      success: false,
      error: "Unknown database error",
    });
  });
});

describe("dbQueryWithCount", () => {
  it("returns success with data and count", async () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const result = await dbQueryWithCount(async () => items);

    expect(result).toEqual({
      success: true,
      data: items,
      count: 3,
    });
  });

  it("returns count of 0 for empty array", async () => {
    const result = await dbQueryWithCount(async () => []);

    expect(result).toEqual({
      success: true,
      data: [],
      count: 0,
    });
  });

  it("returns failure with error on throw", async () => {
    const result = await dbQueryWithCount(async () => {
      throw new Error("Query timeout");
    });

    expect(result).toEqual({
      success: false,
      error: "Query timeout",
    });
  });
});

describe("dbMutation", () => {
  it("returns success without data on successful mutation", async () => {
    const result = await dbMutation(async () => {
      // simulate a void mutation
    });

    expect(result).toEqual({ success: true });
    expect(result.data).toBeUndefined();
  });

  it("returns failure with error on throw", async () => {
    const result = await dbMutation(async () => {
      throw new Error("Foreign key constraint violation");
    });

    expect(result).toEqual({
      success: false,
      error: "Foreign key constraint violation",
    });
  });
});

describe("dbTransaction", () => {
  const runWithFakeTx = () =>
    vi.mocked(db.transaction).mockImplementation((fn) => fn({} as Parameters<typeof fn>[0]));

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls db.transaction and returns success", async () => {
    runWithFakeTx();

    const operation = vi.fn();
    const result = await dbTransaction(operation);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ success: true });
  });

  it("returns failure when transaction throws", async () => {
    vi.mocked(db.transaction).mockRejectedValue(
      new Error("Deadlock detected")
    );

    const result = await dbTransaction(async () => {});

    expect(result).toEqual({
      success: false,
      error: "Deadlock detected",
    });
  });

  it("returns failure when operation inside transaction throws", async () => {
    runWithFakeTx();

    const result = await dbTransaction(async () => {
      throw new Error("Insert failed");
    });

    expect(result).toEqual({
      success: false,
      error: "Insert failed",
    });
  });
});

describe("isUniqueViolation", () => {
  const pgError = (constraint: string, code = "23505") =>
    Object.assign(new Error("duplicate key value"), {
      code,
      constraint_name: constraint,
    });

  it("matches a 23505 raised by the named constraint", () => {
    expect(isUniqueViolation(pgError("films_pkey"), "films_pkey")).toBe(true);
  });

  it("unwraps the postgres-js error Drizzle nests under cause", () => {
    const wrapped = Object.assign(new Error("Failed query"), {
      cause: pgError("films_pkey"),
    });

    expect(isUniqueViolation(wrapped, "films_pkey")).toBe(true);
  });

  it("does not match a violation of a different constraint", () => {
    expect(isUniqueViolation(pgError("other_key"), "films_pkey")).toBe(false);
  });

  it("does not match a different SQLSTATE on the same constraint", () => {
    expect(isUniqueViolation(pgError("films_pkey", "23503"), "films_pkey")).toBe(
      false,
    );
  });

  it("tolerates a non-object throw", () => {
    expect(isUniqueViolation("boom", "films_pkey")).toBe(false);
    expect(isUniqueViolation(null, "films_pkey")).toBe(false);
    expect(isUniqueViolation(undefined, "films_pkey")).toBe(false);
  });
});

describe("describeError", () => {
  it("surfaces the Postgres error under drizzle's query wrapper", () => {
    const pgError = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    const wrapped = new Error("Failed query: insert into ...", { cause: pgError });

    expect(describeError(wrapped)).toBe("deadlock detected (40P01)");
    expect(describeError(new Error("plain"))).toBe("plain");
  });

  it("keeps the outer message when the cause has none", () => {
    const refused = Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" });
    const wrapped = new Error("connect failed: GET /movie/550", { cause: refused });

    expect(describeError(wrapped)).toBe("connect failed: GET /movie/550 (ECONNREFUSED)");
  });
});
