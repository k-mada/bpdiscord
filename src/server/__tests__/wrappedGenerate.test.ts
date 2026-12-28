import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { sql } from "drizzle-orm";
import path from "node:path";

import { buildWrapped, fillDirectorFaces, parseArgs, readOnly, serialize } from "../scripts/generateWrapped";
import { WRAPPED_RULES } from "../../shared/wrapped";
import { pgCode } from "./helpers/pgErrors";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";
import { WRAPPED_YEAR, resetWrappedAgRows, seedPeopleFixture, seedWrappedFixture } from "./helpers/wrappedSeed";

describe("parseArgs", () => {
  it("reads --year, --yes and --out", () => {
    expect(parseArgs(["--year", "2026", "--yes", "--out", "/tmp/w.json"])).toEqual({
      year: 2026,
      yes: true,
      out: "/tmp/w.json",
    });
  });

  it("defaults --out to the client data file for the year", () => {
    expect(parseArgs(["--year", "2026"]).out).toBe(path.resolve(__dirname, "../../client/data/wrapped2026.json"));
  });

  it("rejects an unknown flag", () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => parseArgs(["--nope"])).toThrow("exit");
    expect(exit).toHaveBeenCalledWith(1);
    vi.restoreAllMocks();
  });

  it("requires --year and a value for --out", () => {
    vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => parseArgs(["--yes"])).toThrow("exit");
    expect(() => parseArgs(["--year", "2026", "--out"])).toThrow("exit");
    vi.restoreAllMocks();
  });
});

describe("serialize", () => {
  it("sorts keys at every depth and ends with a newline", () => {
    expect(serialize({ b: 1, a: { d: 1, c: [{ z: 1, y: 2 }] } } as never)).toBe(
      '{\n  "a": {\n    "c": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ],\n    "d": 1\n  },\n  "b": 1\n}\n',
    );
  });
});

describe("fillDirectorFaces", () => {
  it("uses the first person's profile and drops the person ids", async () => {
    const lookup = vi.fn(async (id: number) => (id === 2 ? "/two.jpg" : null));
    const out = await fillDirectorFaces(
      [{ names: ["A", "B"], personIds: [1, 2], face: null, logs: 1, films: 1, members: 1, avg: 3, topFilm: { slug: "s", title: "T", poster: null, logs: 1 } }],
      lookup,
    );
    expect(out).toEqual([{ names: ["A", "B"], face: "/two.jpg", logs: 1, films: 1, members: 1, avg: 3, topFilm: { slug: "s", title: "T", poster: null, logs: 1 } }]);
  });
});

describe("buildWrapped", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await resetWrappedAgRows();
    await seedWrappedFixture();
    await seedPeopleFixture();
  });
  afterAll(async () => {
    await cleanDatabase();
    await resetWrappedAgRows();
    await closeDatabase();
  });

  it("is deterministic", async () => {
    const rules = { ...WRAPPED_RULES, genres: { minGenreLogs: 1, minFilmRatings: 1 } };
    const build = () => readOnly((tx) => buildWrapped(tx, WRAPPED_YEAR, rules));
    const first = serialize(await build());
    const second = serialize(await build());
    expect(second).toBe(first);
    expect(JSON.parse(first)).toMatchObject({ version: 2, year: 2026, dataThrough: "2026-12-23", rules });
  });

  it("reads one snapshot for every query", async () => {
    const level = await readOnly((tx) => tx.execute(sql`SELECT current_setting('transaction_isolation') AS level`));
    expect([...level][0]).toEqual({ level: "repeatable read" });
  });

  it("runs in a read-only transaction", async () => {
    const write = readOnly((tx) => tx.execute(sql`INSERT INTO "Users" (lbusername) VALUES ('intruder')`));
    await expect(write).rejects.toSatisfy((e: unknown) => pgCode(e) === "25006");
  });
});
