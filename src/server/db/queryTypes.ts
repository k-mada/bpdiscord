/**
 * Type definitions for raw SQL query results.
 * These types match the exact shape returned by PostgreSQL queries.
 *
 * Note: Index signatures are required for compatibility with Drizzle's execute<T>
 */

// Base interface with index signature for Drizzle compatibility
interface QueryRow {
  [key: string]: unknown;
}

// Result from get_hater_rankings RPC
export interface HaterRankingRow extends QueryRow {
  lbusername: string;
  display_name: string | null;
  films_rated: string; // PostgreSQL returns bigint as string
  differential: string; // PostgreSQL returns numeric as string
  normalized: string; // PostgreSQL returns numeric as string
  is_discord: boolean;
}

// Result from get_missing_films RPC
export interface MissingFilmsRow extends QueryRow {
  film_slugs: string[] | null;
}

// Result from taste_compatibility_extremes() function
export interface CompatibilityExtremeRow extends QueryRow {
  bucket: "most_compatible" | "least_compatible";
  username: string;
  display_name: string | null;
  pearson: number;
  sample_size: number;
  mad: number;
  is_discord: boolean;
}

// Result from taste_compatibility(a, b). pearson/mad are nullable here (unlike
// the extremes function): corr() is NULL on zero variance, AVG on an empty set.
export interface CompatibilityRow extends QueryRow {
  pearson: number | null;
  mad: number | null;
  sample_size: number;
}

/** A roster's film with its accumulated points, for the public roster view. */
export interface RosterViewFilm {
  film_slug: string;
  title: string;
  release_date: string | null;
  price: number | null;
  total_points: number;
  weekly_points: number;
}

/** The public roster view: MFLRosters meta plus its films and running total. */
export interface RosterView {
  roster_id: number;
  name: string;
  lbusername: string;
  display_name: string | null;
  picks: RosterViewFilm[];
  total_points: number;
  weekly_points: number;
}

/**
 * Bucket for points from a metric with no category. MFLScoringMetrics.category
 * is nullable, so without a named bucket those points reach a film's total but
 * no column, and the row stops adding up to itself.
 */
export const UNCATEGORISED = 'uncategorised';

/**
 * Helper to safely convert PostgreSQL numeric/bigint strings to numbers
 */
export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return value;
  const parsed = Number(value);
  return isNaN(parsed) ? 0 : parsed;
}
