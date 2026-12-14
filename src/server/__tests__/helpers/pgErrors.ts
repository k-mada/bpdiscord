import { db } from "../../db";
import { mflvJobs } from "../../db/schema";

export const pgCode = (e: unknown): unknown =>
  (e as { code?: unknown })?.code ?? (e as { cause?: { code?: unknown } })?.cause?.code;

/** Resolves to the rejection, or null when the promise fulfils. */
export const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e
  );

export const insertRunning = (kind: string) =>
  db.insert(mflvJobs).values({ kind, trigger: "schedule", status: "running" });
