import type { Request, Response } from "express";
import { describeError } from "../db/utils";
import { enrichBatch } from "../scripts/enrichFilms";

const FIRST_DIARY_YEAR = 2011;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 50;
const MAX_SKIP_IDS = 5000;

export type EnrichBody = { year: number; limit: number; skipIds: number[] };

const isPosInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/** Validates the worker's batch request; `now` bounds the year. */
export function parseEnrichBody(body: unknown, now: Date): EnrichBody | { error: string } {
  const { year, limit = DEFAULT_LIMIT, skip_ids: skipIds = [] } = (body ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(year) || (year as number) < FIRST_DIARY_YEAR || (year as number) > now.getUTCFullYear()) {
    return { error: `year must be an integer from ${FIRST_DIARY_YEAR} to ${now.getUTCFullYear()}` };
  }
  if (!isPosInt(limit) || limit > MAX_LIMIT) {
    return { error: `limit must be an integer from 1 to ${MAX_LIMIT}` };
  }
  if (!Array.isArray(skipIds) || skipIds.length > MAX_SKIP_IDS || !skipIds.every(isPosInt)) {
    return { error: `skip_ids must be at most ${MAX_SKIP_IDS} positive integers` };
  }
  return { year: year as number, limit, skipIds };
}

/** POST /api/internal/enrich-films: one TMDB enrichment batch for the refresh worker. */
export async function enrichFilmsBatch(req: Request, res: Response): Promise<void> {
  const parsed = parseEnrichBody(req.body, new Date());
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  if (!process.env.TMDB_READ_API_TOKEN) {
    res.status(500).json({ error: "TMDB_READ_API_TOKEN is not configured" });
    return;
  }
  try {
    const { step, processed, notOnTmdb, failures, remaining } = await enrichBatch(parsed.year, {
      limit: parsed.limit,
      skipIds: parsed.skipIds,
    });
    res.json({
      step,
      processed,
      not_on_tmdb: notOnTmdb,
      failures: failures.map((f) => ({ tmdb_id: f.tmdbId, error: f.error })),
      remaining,
    });
  } catch (err) {
    console.error("enrichFilmsBatch:", describeError(err));
    res.status(500).json({ error: "Enrichment batch failed" });
  }
}
