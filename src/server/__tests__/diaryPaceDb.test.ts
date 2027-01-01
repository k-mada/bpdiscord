import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";

import { db } from "../db";
import { userDiaryEntries, userDiarySyncs, users } from "../db/schema";
import { dbGetDiaryYearLogs } from "../controllers/dataController";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const MEMBER = "pace_member";

const entries = (dates: string[], lbusername = MEMBER) =>
  dates.map((watchedOn, i) => ({
    viewingId: (lbusername === MEMBER ? 1000 : 2000) + i,
    lbusername,
    filmSlug: "film-a",
    watchedOn,
    rewatch: i > 0,
  }));

const sync = (scrapedAt: string, overrides: Partial<typeof userDiarySyncs.$inferInsert> = {}) => ({
  lbusername: MEMBER,
  year: 2027,
  status: "complete",
  scrapedAt: new Date(scrapedAt),
  ...overrides,
});

describe("dbGetDiaryYearLogs", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(async () => {
    await cleanDatabase();
    await db.insert(users).values([{ lbusername: MEMBER }, { lbusername: "other_member" }]);
  });
  afterAll(async () => {
    await cleanDatabase();
    await closeDatabase();
  });

  it("counts every viewing, rewatches included, from Jan 1 through the day before the sync", async () => {
    await db.insert(userDiarySyncs).values(sync("2027-02-10T12:00:00Z"));
    await db.insert(userDiaryEntries).values([
      ...entries(["2026-12-31", "2027-01-01", "2027-01-15", "2027-01-15", "2027-02-09", "2027-02-10"]),
      ...entries(["2027-01-20"], "other_member"),
    ]);

    const result = await dbGetDiaryYearLogs(MEMBER, "2027-03-01");

    expect(result).toEqual({ success: true, data: { asOf: "2027-02-09", logged: 4 } });
  });

  it("caps the window at today when the sync row is newer", async () => {
    await db.insert(userDiarySyncs).values(sync("2027-03-05T00:10:00Z"));
    await db.insert(userDiaryEntries).values(entries(["2027-02-01", "2027-03-02"]));

    const result = await dbGetDiaryYearLogs(MEMBER, "2027-03-01");

    expect(result.data).toEqual({ asOf: "2027-03-01", logged: 1 });
  });

  it("is null without a complete sync for the current year", async () => {
    await db.insert(userDiarySyncs).values([
      sync("2027-02-10T12:00:00Z", { status: "failed" }),
      sync("2026-12-24T06:00:00Z", { year: 2026 }),
    ]);
    await db.insert(userDiaryEntries).values(entries(["2027-01-05"]));

    const result = await dbGetDiaryYearLogs(MEMBER, "2027-03-01");

    expect(result).toEqual({ success: true, data: null });
  });
});
