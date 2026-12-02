import { describe, expect, it } from "vitest";
import { lastVultureRefreshDate } from "../lib/mflCutoff";

describe("lastVultureRefreshDate", () => {
  it.each([
    ["Tuesday noon ET exactly is the new cutoff", "2026-11-10T17:00:00Z", "2026-11-10"],
    ["Tuesday a minute before noon ET still reads last week", "2026-11-10T16:59:00Z", "2026-11-03"],
    ["Wednesday reads the day before", "2026-11-11T15:00:00Z", "2026-11-10"],
    ["Monday night ET reads six days back", "2026-11-17T04:30:00Z", "2026-11-10"],
    ["Tuesday 1am UTC is still Monday in ET", "2026-11-17T01:00:00Z", "2026-11-10"],
    ["noon EDT is 16:00 UTC before the November switch", "2026-10-27T16:00:00Z", "2026-10-27"],
    ["noon EDT is not yet reached at 15:59 UTC", "2026-10-27T15:59:00Z", "2026-10-20"],
    ["crosses a month boundary", "2026-12-01T12:00:00Z", "2026-11-24"],
    ["crosses a year boundary", "2027-01-04T12:00:00Z", "2026-12-29"],
  ])("%s", (_label, now, expected) => {
    expect(lastVultureRefreshDate(new Date(now))).toBe(expected);
  });
});
