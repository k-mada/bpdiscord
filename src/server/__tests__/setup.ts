/**
 * Test setup and teardown utilities
 * Handles seeding and cleaning the test database
 */

import { sql } from 'drizzle-orm';
import { db, dbClient } from '../db';
import {
  users,
  userRatings,
  userFilms,
  films,
  filmRatings,
  mflUserPicks,
  mflRosters,
  mflFilms,
  mflScoringTally,
  mflScoringMetrics,
  eventUserPicks,
  eventNominees,
  eventCategories,
  events,
  awardShows,
  refreshJobs,
  userScrapeJobs,
  appUsers,
  mflvJobs,
  mflvSnapshots,
  mflvPlayers,
  mflvPlayerAliases,
  mflvSnapshotPlayers,
  mflvSnapshotFilmPoints,
  mflvBomPages,
  mflvBomReleases,
  mflvBoxOffice,
  mflvBoxOfficeWeekends,
  mflvBoxOfficeOverrides,
  mflvAwardEvents,
  userDiaryEntries,
  userDiarySyncs,
} from '../db/schema';
import {
  testUsers,
  testUserRatings,
  testUserFilms,
  testFilms,
} from './fixtures/testData';

/**
 * Clean all test data from the database
 * Order matters due to foreign key constraints
 */
export async function cleanDatabase(): Promise<void> {
  // Delete in reverse order of dependencies
  await db.delete(mflvSnapshotFilmPoints).where(sql`1=1`);
  await db.delete(mflvBoxOffice).where(sql`1=1`);
  await db.delete(mflvBoxOfficeWeekends).where(sql`1=1`);
  await db.delete(mflvBomReleases).where(sql`1=1`);
  await db.delete(mflvBomPages).where(sql`1=1`);
  await db.delete(mflvBoxOfficeOverrides).where(sql`1=1`);
  await db.delete(mflvAwardEvents).where(sql`1=1`);
  await db.delete(mflvSnapshotPlayers).where(sql`1=1`);
  await db.delete(mflvPlayerAliases).where(sql`1=1`);
  await db.delete(mflvPlayers).where(sql`1=1`);
  await db.delete(mflvSnapshots).where(sql`1=1`);
  await db.delete(mflvJobs).where(sql`1=1`);
  await db.delete(appUsers).where(sql`1=1`);
  await db.delete(userScrapeJobs).where(sql`1=1`);
  await db.delete(refreshJobs).where(sql`1=1`);
  await db.delete(eventUserPicks).where(sql`1=1`);
  await db.delete(eventNominees).where(sql`1=1`);
  await db.delete(eventCategories).where(sql`1=1`);
  await db.delete(events).where(sql`1=1`);
  await db.delete(awardShows).where(sql`1=1`);
  await db.delete(mflScoringTally).where(sql`1=1`);
  // Metrics after the tally rows that reference them via fk_metric_id.
  await db.delete(mflScoringMetrics).where(sql`1=1`);
  // Picks before films: the film_slug FK is ON DELETE RESTRICT. Picks before
  // rosters, and rosters before Users, whose delete would otherwise trip the
  // lbusername FK.
  await db.delete(mflUserPicks).where(sql`1=1`);
  await db.delete(mflRosters).where(sql`1=1`);
  await db.delete(mflFilms).where(sql`1=1`);
  await db.delete(userDiaryEntries).where(sql`1=1`);
  await db.delete(userDiarySyncs).where(sql`1=1`);
  await db.delete(filmRatings).where(sql`1=1`);
  await db.delete(userFilms).where(sql`1=1`);
  await db.delete(userRatings).where(sql`1=1`);
  await db.delete(films).where(sql`1=1`);
  await db.delete(users).where(sql`1=1`);
}

/**
 * Seed the database with test fixtures
 */
export async function seedDatabase(): Promise<void> {
  // Insert in order of dependencies
  if (testUsers.length > 0) {
    await db.insert(users).values(testUsers);
  }

  if (testFilms.length > 0) {
    await db.insert(films).values(testFilms);
  }

  if (testUserRatings.length > 0) {
    await db.insert(userRatings).values(testUserRatings);
  }

  if (testUserFilms.length > 0) {
    await db.insert(userFilms).values(testUserFilms);
  }
}

/**
 * Seed a Supabase auth.users row. Idempotent — controller tests that touch
 * app_users or a profile need the matching auth account to exist first.
 */
export async function seedAuthUser(id: string, email: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO auth.users (id, email) VALUES (${id}::uuid, ${email})
    ON CONFLICT (id) DO NOTHING
  `);
}

/**
 * Reset database to clean state with test fixtures
 */
export async function resetDatabase(): Promise<void> {
  await cleanDatabase();
  await seedDatabase();
}

/**
 * Close database connection (call in afterAll)
 */
export async function closeDatabase(): Promise<void> {
  await dbClient.end();
}

/**
 * Check if we're running against test database
 * Throws if accidentally running against production
 */
export function assertTestEnvironment(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      'Tests must run with NODE_ENV=test to use the test database. ' +
      'Run with: NODE_ENV=test yarn test'
    );
  }

  if (!process.env.DATABASE_URL_TEST) {
    throw new Error(
      'DATABASE_URL_TEST environment variable is required for tests. ' +
      'Add it to your .env file.'
    );
  }
}
