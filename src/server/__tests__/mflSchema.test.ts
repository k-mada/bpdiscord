/**
 * Integration tests for the MFL schema constraints added in bpdiscord-b6l.
 *
 * These guard decisions that are invisible in the Drizzle declarations and
 * exist only in the migration: the two ON DELETE behaviours differ on purpose,
 * and the unique constraint is what bpdiscord-6c7 maps to a 409.
 *
 * Run with: NODE_ENV=test yarn test
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq } from "drizzle-orm";

import { db } from "../db";
import {
  mflFilms,
  mflScoringMetrics,
  mflScoringTally,
  mflRosters,
  mflUserPicks,
  users,
} from "../db/schema";

import { assertTestEnvironment, cleanDatabase, closeDatabase } from "./setup";

const LB_ALICE = "alice_lb";
const SLUG = "one-battle-after-another";
const OTHER_SLUG = "sentimental-value-2025";
const METRIC_GOTHAM = 27;
const METRIC_ZERO = 99;

// Drizzle wraps the driver error, so the constraint name lives on `cause`, not
// on the message. Returning it keeps every expect() inside an it() block.
async function violatedConstraint(query: Promise<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    const cause = (error as { cause?: { constraint_name?: string } }).cause;
    return cause?.constraint_name ?? "no constraint_name on error cause";
  }
  return "query unexpectedly succeeded";
}

beforeAll(() => {
  assertTestEnvironment();
});

beforeEach(async () => {
  await cleanDatabase();
  await db.insert(users).values([{ lbusername: LB_ALICE, isDiscord: true }]);
  await db.insert(mflFilms).values([
    { filmSlug: SLUG, title: "One Battle After Another", price: 40 },
    { filmSlug: OTHER_SLUG, title: "Sentimental Value", price: 25 },
  ]);
  // fk_metric_id means a tally row cannot name a metric that does not exist.
  // awardDate satisfies the mfl_metrics_dated_requires_award_date CHECK;
  // the actual date only matters to the weekly/current filter in PR 2.
  await db.insert(mflScoringMetrics).values([
    {
      metricId: METRIC_GOTHAM,
      metricName: "Gotham Awards",
      pointValue: 15,
      awardDate: "2026-11-30",
    },
    {
      metricId: METRIC_ZERO,
      metricName: "Nominated, did not win",
      pointValue: 0,
      awardDate: "2026-11-30",
    },
  ]);
});

afterAll(async () => {
  await closeDatabase();
});

describe("MFLScoringTally uniqueness", () => {
  it("rejects a second award of the same metric to the same film", async () => {
    await db
      .insert(mflScoringTally)
      .values({ filmSlug: SLUG, metricId: METRIC_GOTHAM, pointsAwarded: 15 });

    const constraint = await violatedConstraint(
      db
        .insert(mflScoringTally)
        .values({ filmSlug: SLUG, metricId: METRIC_GOTHAM, pointsAwarded: 15 }),
    );

    expect(constraint).toBe("mfl_scoring_tally_film_metric_key");
  });

  it("allows the same metric on a different film", async () => {
    await db.insert(mflScoringTally).values([
      { filmSlug: SLUG, metricId: METRIC_GOTHAM, pointsAwarded: 15 },
      { filmSlug: OTHER_SLUG, metricId: METRIC_GOTHAM, pointsAwarded: 15 },
    ]);

    const rows = await db
      .select()
      .from(mflScoringTally)
      .where(eq(mflScoringTally.metricId, METRIC_GOTHAM));

    expect(rows).toHaveLength(2);
  });

  it("allows an award worth zero points", async () => {
    await db
      .insert(mflScoringTally)
      .values({ filmSlug: SLUG, metricId: METRIC_ZERO, pointsAwarded: 0 });

    const [row] = await db
      .select()
      .from(mflScoringTally)
      .where(eq(mflScoringTally.metricId, METRIC_ZERO));

    expect(row.pointsAwarded).toBe(0);
  });
});

describe("MFLScoringMetrics award_date gating", () => {
  it("rejects a dated metric without an award_date", async () => {
    const constraint = await violatedConstraint(
      db
        .insert(mflScoringMetrics)
        .values({ metricId: 101, metricName: "Oscars", pointValue: 25 }),
    );

    expect(constraint).toBe("mfl_metrics_dated_requires_award_date");
  });

  it("accepts an undated metric (box office) without an award_date", async () => {
    await db.insert(mflScoringMetrics).values({
      metricId: 102,
      metricName: "Box office over $50M domestic",
      pointValue: 10,
      isEventDated: false,
    });

    const [row] = await db
      .select()
      .from(mflScoringMetrics)
      .where(eq(mflScoringMetrics.metricId, 102));

    expect(row.isEventDated).toBe(false);
    expect(row.awardDate).toBeNull();
  });

  it("rejects flipping a dated metric to NULL award_date", async () => {
    await db.insert(mflScoringMetrics).values({
      metricId: 103,
      metricName: "Globes",
      pointValue: 10,
      awardDate: "2027-01-10",
    });

    const constraint = await violatedConstraint(
      db
        .update(mflScoringMetrics)
        .set({ awardDate: null })
        .where(eq(mflScoringMetrics.metricId, 103)),
    );

    expect(constraint).toBe("mfl_metrics_dated_requires_award_date");
  });
});

async function newRoster(lbusername: string, name: string): Promise<number> {
  const [roster] = await db
    .insert(mflRosters)
    .values({ lbusername, name })
    .returning({ rosterId: mflRosters.rosterId });
  return roster.rosterId;
}

describe("MFLRosters referential behaviour", () => {
  it("cascades rosters and their picks when the user is deleted", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    await db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG });

    await db.delete(users).where(eq(users.lbusername, LB_ALICE));

    expect(await db.select().from(mflRosters)).toHaveLength(0);
    expect(await db.select().from(mflUserPicks)).toHaveLength(0);
  });

  it("cascades picks when the roster is deleted", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    await db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG });

    await db.delete(mflRosters).where(eq(mflRosters.rosterId, rosterId));

    expect(await db.select().from(mflUserPicks)).toHaveLength(0);
  });

  it("rejects two rosters with the same name for one user", async () => {
    await newRoster(LB_ALICE, "My Picks");

    const constraint = await violatedConstraint(newRoster(LB_ALICE, "My Picks"));

    expect(constraint).toBe("mfl_rosters_user_name_key");
  });

  it("rejects a roster naming an unknown user", async () => {
    const constraint = await violatedConstraint(newRoster("nobody", "My Picks"));

    expect(constraint).toBe("mfl_rosters_lbusername_fkey");
  });

  it("rejects a blank roster name", async () => {
    const constraint = await violatedConstraint(newRoster(LB_ALICE, "   "));

    expect(constraint).toBe("mfl_rosters_name_length");
  });

  it("rejects a second official roster for one user", async () => {
    const first = await newRoster(LB_ALICE, "Roster A");
    await db
      .update(mflRosters)
      .set({ isOfficial: true })
      .where(eq(mflRosters.rosterId, first));
    const second = await newRoster(LB_ALICE, "Roster B");

    const constraint = await violatedConstraint(
      db
        .update(mflRosters)
        .set({ isOfficial: true })
        .where(eq(mflRosters.rosterId, second)),
    );

    expect(constraint).toBe("mfl_rosters_one_official_per_user");
  });
});

describe("MFLUserPicks referential behaviour", () => {
  it("refuses to delete a film somebody has picked", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    await db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG });

    const constraint = await violatedConstraint(
      db.delete(mflFilms).where(eq(mflFilms.filmSlug, SLUG)),
    );

    expect(constraint).toBe("mfl_user_picks_film_slug_fkey");
    expect(await db.select().from(mflFilms)).toHaveLength(2);
  });

  it("allows deleting a film nobody picked", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    await db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG });

    await db.delete(mflFilms).where(eq(mflFilms.filmSlug, OTHER_SLUG));

    const rows = await db.select().from(mflFilms);
    expect(rows.map((r) => r.filmSlug)).toEqual([SLUG]);
  });

  it("rejects a pick naming a film that is not in the season", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    const constraint = await violatedConstraint(
      db.insert(mflUserPicks).values({ rosterId, filmSlug: "not-in-the-season" }),
    );

    expect(constraint).toBe("mfl_user_picks_film_slug_fkey");
  });

  it("rejects a pick naming an unknown roster", async () => {
    const constraint = await violatedConstraint(
      db.insert(mflUserPicks).values({ rosterId: 999999, filmSlug: SLUG }),
    );

    expect(constraint).toBe("mfl_user_picks_roster_id_fkey");
  });

  it("rejects the same roster picking the same film twice", async () => {
    const rosterId = await newRoster(LB_ALICE, "My Picks");
    await db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG });

    const constraint = await violatedConstraint(
      db.insert(mflUserPicks).values({ rosterId, filmSlug: SLUG }),
    );

    expect(constraint).toBe("mfl_user_picks_pkey");
  });

  it("allows the same film in two of a user's rosters", async () => {
    const first = await newRoster(LB_ALICE, "First");
    const second = await newRoster(LB_ALICE, "Second");
    await db.insert(mflUserPicks).values({ rosterId: first, filmSlug: SLUG });
    await db.insert(mflUserPicks).values({ rosterId: second, filmSlug: SLUG });

    const rows = await db
      .select()
      .from(mflUserPicks)
      .where(eq(mflUserPicks.filmSlug, SLUG));
    expect(rows).toHaveLength(2);
  });
});
