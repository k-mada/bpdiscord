export const PACE_MIN_LOGS = 10;

export interface DiaryPace {
  year: number;
  /** Last day the diary is known complete for (YYYY-MM-DD). */
  asOf: string;
  logged: number;
  projected: number;
}

const DAY_MS = 86_400_000;
const utcDay = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * Straight-line projection of a member's diary logs for the year. Null until
 * the diary covers all of January and holds at least PACE_MIN_LOGS viewings.
 */
export function projectDiaryPace({
  year,
  asOf,
  logged,
}: {
  year: number;
  asOf: string;
  logged: number;
}): DiaryPace | null {
  const yearStart = Date.UTC(year, 0, 1);
  const asOfDay = utcDay(asOf);
  if (logged < PACE_MIN_LOGS || asOfDay < Date.UTC(year, 0, 31)) return null;

  const daysElapsed = (asOfDay - yearStart) / DAY_MS + 1;
  const daysInYear = (Date.UTC(year + 1, 0, 1) - yearStart) / DAY_MS;

  return { year, asOf, logged, projected: Math.round((logged * daysInYear) / daysElapsed) };
}
