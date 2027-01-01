import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { mockReqRes } from "./helpers/mockReqRes";

vi.mock("../controllers/dataController", () => ({
  dbGetDiaryYearLogs: vi.fn(),
}));

import { projectDiaryPace, PACE_MIN_LOGS } from "../lib/diaryPace";
import { getUserDiaryPace } from "../controllers/filmUserController";
import { dbGetDiaryYearLogs } from "../controllers/dataController";

describe("projectDiaryPace", () => {
  it("extrapolates the pace so far to the whole year", () => {
    expect(projectDiaryPace({ year: 2027, asOf: "2027-01-31", logged: 31 })).toEqual({
      year: 2027,
      asOf: "2027-01-31",
      logged: 31,
      projected: 365,
    });
  });

  it("uses 366 days in a leap year", () => {
    expect(projectDiaryPace({ year: 2028, asOf: "2028-02-29", logged: 60 })?.projected).toBe(366);
  });

  it("rounds to the nearest whole film", () => {
    expect(projectDiaryPace({ year: 2027, asOf: "2027-07-02", logged: 100 })?.projected).toBe(199);
  });

  it("stays hidden until the diary covers all of January", () => {
    expect(projectDiaryPace({ year: 2027, asOf: "2027-01-30", logged: 40 })).toBeNull();
    expect(projectDiaryPace({ year: 2027, asOf: "2027-01-31", logged: 40 })).not.toBeNull();
  });

  it(`needs at least ${PACE_MIN_LOGS} logs`, () => {
    expect(projectDiaryPace({ year: 2027, asOf: "2027-03-01", logged: PACE_MIN_LOGS - 1 })).toBeNull();
    expect(projectDiaryPace({ year: 2027, asOf: "2027-03-01", logged: PACE_MIN_LOGS })).not.toBeNull();
  });

  it("is hidden when the last sync is from before the year began", () => {
    expect(projectDiaryPace({ year: 2027, asOf: "2026-12-31", logged: 50 })).toBeNull();
  });
});

describe("getUserDiaryPace", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-01T23:30:00Z"));
    vi.mocked(dbGetDiaryYearLogs).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("queries the lowercased member for today's UTC date and returns the projection", async () => {
    vi.mocked(dbGetDiaryYearLogs).mockResolvedValue({
      success: true,
      data: { asOf: "2027-02-28", logged: 59 },
    });
    const { req, res, jsonCalls, statusCalls } = mockReqRes({ params: { username: "Kevin" } });

    await getUserDiaryPace(req, res);

    expect(dbGetDiaryYearLogs).toHaveBeenCalledWith("kevin", "2027-03-01");
    expect(statusCalls).toEqual([]);
    expect(jsonCalls[0]).toEqual({
      success: true,
      data: { year: 2027, asOf: "2027-02-28", logged: 59, projected: 365 },
    });
  });

  it("returns null data when the member has no complete sync this year", async () => {
    vi.mocked(dbGetDiaryYearLogs).mockResolvedValue({ success: true, data: null });
    const { req, res, jsonCalls } = mockReqRes({ params: { username: "kevin" } });

    await getUserDiaryPace(req, res);

    expect(jsonCalls[0]).toEqual({ success: true, data: null });
  });

  it("returns null data while the projection is gated", async () => {
    vi.mocked(dbGetDiaryYearLogs).mockResolvedValue({
      success: true,
      data: { asOf: "2027-02-28", logged: PACE_MIN_LOGS - 1 },
    });
    const { req, res, jsonCalls } = mockReqRes({ params: { username: "kevin" } });

    await getUserDiaryPace(req, res);

    expect(jsonCalls[0]).toEqual({ success: true, data: null });
  });

  it("answers 500 when the query fails", async () => {
    vi.mocked(dbGetDiaryYearLogs).mockResolvedValue({ success: false, error: "boom" });
    const { req, res, statusCalls } = mockReqRes({ params: { username: "kevin" } });

    await getUserDiaryPace(req, res);

    expect(statusCalls).toEqual([500]);
  });

  it("answers 400 without a username", async () => {
    const { req, res, statusCalls } = mockReqRes({ params: { username: "" } });

    await getUserDiaryPace(req, res);

    expect(statusCalls).toEqual([400]);
    expect(dbGetDiaryYearLogs).not.toHaveBeenCalled();
  });
});
