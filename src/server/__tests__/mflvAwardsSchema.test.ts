import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { mflFilms } from "../db/schema";
import { isUniqueViolation } from "../db/utils";

import { failure, pgCode } from "./helpers/pgErrors";
import { insertRunning } from "./helpers/mflvSeed";
import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const insertEvent = async (name = "Gotham Awards", kind = "nominations") => {
  const [row] = await db.execute<{ id: number }>(sql`
    INSERT INTO mflv_award_events (season, name, kind, announced_on)
    VALUES ('2026-27', ${name}, ${kind}, '2026-10-27') RETURNING id`);
  return row.id;
};

describe("mflv awards schema", () => {
  beforeAll(assertTestEnvironment);
  beforeEach(cleanDatabase);
  afterAll(closeDatabase);

  it("rejects a duplicate event per season, name and kind", async () => {
    await insertEvent();
    await insertEvent("Gotham Awards", "winners");

    const err = await failure(insertEvent());
    expect(isUniqueViolation(err, "mflv_award_events_season_name_kind_key")).toBe(true);
  });

  it("rejects a season not shaped like 2026-27", async () => {
    const err = await failure(
      db.execute(sql`
        INSERT INTO mflv_award_events (season, name, kind, announced_on)
        VALUES ('2026-2027', 'Gotham Awards', 'winners', '2026-11-30')`)
    );
    expect(pgCode(err)).toBe("23514");
  });

  it("rejects the same nominee twice in one category from one source", async () => {
    const eventId = await insertEvent();
    const insert = (source: string) =>
      db.execute(sql`
        INSERT INTO mflv_award_results (event_id, category, nominee_text, is_win, source)
        VALUES (${eventId}, 'Best Feature', 'Hamnet', false, ${source})`);
    await insert("wikipedia");
    await insert("manual");

    const err = await failure(insert("wikipedia"));
    expect(isUniqueViolation(err, "mflv_award_results_nominee_key")).toBe(true);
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

    const [left] = await db.execute<{ c: number; r: number; s: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM mflv_award_categories WHERE event_id = ${eventId}) AS c,
        (SELECT count(*)::int FROM mflv_award_results WHERE event_id = ${eventId}) AS r,
        (SELECT count(*)::int FROM mflv_award_suppressions WHERE event_id = ${eventId}) AS s`);
    expect(left).toEqual({ c: 0, r: 0, s: 0 });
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
