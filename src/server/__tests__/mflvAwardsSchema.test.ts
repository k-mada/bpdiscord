import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { mflFilms, mflvJobs } from "../db/schema";
import { isUniqueViolation } from "../db/utils";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const pgCode = (e: unknown): unknown =>
  (e as { code?: unknown })?.code ?? (e as { cause?: { code?: unknown } })?.cause?.code;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e
  );

const insertRunning = (kind: string) =>
  db.insert(mflvJobs).values({ kind, trigger: "schedule", status: "running" });

const insertEvent = async (name = "Gotham Awards", kind = "nominations") => {
  const [row] = await db.execute<{ id: number }>(sql`
    INSERT INTO mflv_award_events (season, name, kind, announced_on)
    VALUES ('2026-27', ${name}, ${kind}, '2026-10-27') RETURNING id`);
  return row.id;
};

const count = async (table: string, eventId: number) => {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE event_id = ${eventId}`
  );
  return row.n;
};

describe("mflv awards schema", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(cleanDatabase);
  afterAll(closeDatabase);

  it("rejects a duplicate event per season, name and kind", async () => {
    await insertEvent();
    await insertEvent("Gotham Awards", "winners");

    const err = await failure(insertEvent());
    expect(pgCode(err)).toBe("23505");
  });

  it("rejects a non-positive category points value", async () => {
    const eventId = await insertEvent();

    const err = await failure(
      db.execute(
        sql`INSERT INTO mflv_award_categories (event_id, label, points) VALUES (${eventId}, 'Best Feature', 0)`
      )
    );
    expect(pgCode(err)).toBe("23514");
  });

  it("deleting an event cascades categories, results and suppressions", async () => {
    const eventId = await insertEvent();
    await db.execute(sql`
      INSERT INTO mflv_award_categories (event_id, label, points) VALUES (${eventId}, 'Best Feature', 15)`);
    await db.execute(sql`
      INSERT INTO mflv_award_results (event_id, category, nominee_text, film_title, is_win, source)
      VALUES (${eventId}, 'Best Feature', 'Hamnet', 'Hamnet', false, 'wikipedia')`);
    await db.execute(sql`
      INSERT INTO mflv_award_suppressions (event_id, category, nominee_text, reason, created_by)
      VALUES (${eventId}, 'Best Feature', 'Hamnet', 'test', 'admin')`);

    await db.execute(sql`DELETE FROM mflv_award_events WHERE id = ${eventId}`);

    expect(await count("mflv_award_categories", eventId)).toBe(0);
    expect(await count("mflv_award_results", eventId)).toBe(0);
    expect(await count("mflv_award_suppressions", eventId)).toBe(0);
  });

  it("allows one running awards job beside running snapshot and box_office jobs", async () => {
    await insertRunning("vulture_snapshot");
    await insertRunning("box_office");
    await insertRunning("awards");

    const err = await failure(insertRunning("awards"));
    expect(isUniqueViolation(err, "mflv_jobs_one_running_awards")).toBe(true);
  });

  it("rejects two MFLFilms sharing an award key, ignoring case", async () => {
    await db.insert(mflFilms).values({ filmSlug: "ebenezer-a", title: "Ebenezer" });

    const err = await failure(
      db.insert(mflFilms).values({
        filmSlug: "ebenezer-a-christmas-carol",
        title: "Ebenezer: A Christmas Carol",
        awardTitle: "ebenezer",
      })
    );
    expect(isUniqueViolation(err, "mfl_films_award_key")).toBe(true);
  });
});
