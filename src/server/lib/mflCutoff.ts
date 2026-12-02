const TUESDAY = 2;
const REFRESH_HOUR_ET = 12;

const easternParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The date (YYYY-MM-DD, America/New_York) of the most recent Tuesday-noon-ET
 * Vulture refresh at or before `now`. Weekly MFL totals count awards dated
 * strictly before this day.
 */
export function lastVultureRefreshDate(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    easternParts.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const weekday = WEEKDAYS.indexOf(parts.weekday!);
  const hour = Number(parts.hour);

  let daysBack = (weekday - TUESDAY + 7) % 7;
  if (daysBack === 0 && hour < REFRESH_HOUR_ET) daysBack = 7;

  // Calendar arithmetic on the ET date; UTC midnight keeps DST out of it.
  const day = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - daysBack),
  );
  return day.toISOString().slice(0, 10);
}
