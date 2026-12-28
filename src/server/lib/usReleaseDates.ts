/** TMDB's release_dates block, from `/movie/{id}/release_dates` or appended to `/movie/{id}`. */
export interface TmdbReleaseDates {
  results?: Array<{ iso_3166_1: string; release_dates?: Array<{ type: number; release_date: string }> }>;
}

export interface UsReleaseDates {
  usLimitedDate: string | null;
  usWideDate: string | null;
  usDigitalDate: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/** The earliest US date TMDB lists for each release type: 2 limited, 3 wide, 4 digital. */
export function usReleaseDates(data: TmdbReleaseDates): UsReleaseDates {
  const us = data.results?.find((r) => r.iso_3166_1 === "US")?.release_dates ?? [];
  const earliest = (type: number) =>
    us
      .filter((d) => d.type === type && ISO_DATE.test(d.release_date))
      .map((d) => d.release_date.slice(0, 10))
      .sort()[0] ?? null;
  return { usLimitedDate: earliest(2), usWideDate: earliest(3), usDigitalDate: earliest(4) };
}
