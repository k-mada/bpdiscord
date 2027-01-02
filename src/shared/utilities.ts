// Star rating patterns (ordered by priority - longest first)
export const STAR_PATTERNS = [
  { pattern: "★★★★★", rating: 5 },
  { pattern: "★★★★½", rating: 4.5 },
  { pattern: "★★★★", rating: 4 },
  { pattern: "★★★½", rating: 3.5 },
  { pattern: "★★★", rating: 3 },
  { pattern: "★★½", rating: 2.5 },
  { pattern: "★★", rating: 2 },
  { pattern: "★½", rating: 1.5 },
  { pattern: "half-★", rating: 0.5 },
  { pattern: "★", rating: 1 },
  { pattern: "½", rating: 0.5 },
];

export const parseRatingFromTitle = (title: string | undefined): number => {
  if (!title) return 0;

  // Handle HTML entities and extract just the star rating part
  const cleanTitle = title.replace(/&nbsp;/g, " ").trim();

  // Look for star patterns in the title (check longer patterns first)
  for (const { pattern, rating } of STAR_PATTERNS) {
    if (cleanTitle.includes(pattern)) {
      return rating;
    }
  }

  return 0;
};

/**
 * Extract count from title text (handles comma-separated numbers)
 */
export const extractRatingCount = (title: string | undefined): number => {
  if (!title) return 0;
  const match = title.match(/^([\d,]+)/);
  if (!match || !match[1]) return 0;
  // Remove commas and parse as integer
  const numberStr = match[1].replace(/,/g, "");
  return parseInt(numberStr, 10) || 0;
};

/**
 * Shown when an account has no Letterboxd username linked. Lives here because
 * the server sends it as a 409 body and the picks page renders it inline; two
 * copies would drift.
 */
export const NO_LBUSERNAME_MESSAGE =
  "Your account has no Letterboxd username linked. Ask an admin to link one before picking films.";

/** MFL season start: releases before it score no box office. */
export const MFL_SEASON_START = "2026-10-02";
export const MFL_SEASON = "2026-27";

/** Letterboxd launched in 2011: the first diary year the refresh can sync. */
export const FIRST_DIARY_YEAR = 2011;

export const isDiaryYear = (value: unknown, now: Date): value is number =>
  Number.isInteger(value) && (value as number) >= FIRST_DIARY_YEAR && (value as number) <= now.getUTCFullYear();

export const isPositiveInt = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) > 0;

/** The form both Vulture's category labels and Wikipedia's category names reduce to. */
export const normCategory = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[–—\-/&(),]/g, " ")
    .replace(/['.\u2019]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^best\b/, "")
    .replace(/\b(?:motion picture|film)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Deliberately permissive — a stricter charset would 400 on legitimate
// Letterboxd slugs, and a real miss is better served by the 404.
export const FILM_SLUG_PATTERN = /^[A-Za-z0-9._-]{1,200}$/;
