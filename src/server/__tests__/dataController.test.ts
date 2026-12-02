/**
 * Integration tests for dataController.ts
 * Tests against a dedicated test database with seeded fixtures
 *
 * Run with: yarn test
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql, eq } from 'drizzle-orm';
import * as dc from '../controllers/dataController';
import {
  resetDatabase,
  cleanDatabase,
  closeDatabase,
  assertTestEnvironment,
} from './setup';
import {
  testFilms,
  expectedResults,
} from './fixtures/testData';
import { db } from '../db';
import {
  users,
  films,
  userFilms,
  mflFilms,
  mflRosters,
  mflUserPicks,
  mflScoringMetrics,
  mflScoringTally,
} from '../db/schema';

beforeAll(async () => {
  assertTestEnvironment();
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

// Falls between the MFL fixtures' award dates, so weekly and current differ.
const CUTOFF = '2027-02-01';

describe('dataController', () => {
  describe('User Ratings', () => {
    it('dbGetAllUsernames returns every user, ratings imported or not', async () => {
      const result = await dc.dbGetAllUsernames();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      // Reads Users directly rather than joining UserRatings, so an account that
      // has not imported ratings yet still appears. All 4 test users, including
      // test_user_no_films.
      expect(result.data!.length).toBe(4);
      expect(result.data!.map((u) => u.username)).toContain('test_user_no_films');

      const activeUser = result.data!.find(u => u.username === 'test_user_active');
      expect(activeUser?.displayName).toBe('Active Test User');
    });

    it('dbGetAllUsernames flags each user as Discord or not', async () => {
      const result = await dc.dbGetAllUsernames();

      const byName = new Map(result.data!.map((u) => [u.username, u.isDiscord]));
      expect(byName.get('test_user_active')).toBe(true);
      expect(byName.get('test_user_non_discord')).toBe(false);
    });

    it('dbGetUserRatings returns correct rating distribution', async () => {
      const result = await dc.dbGetUserRatings('test_user_active');

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data!.length).toBe(10); // 10 rating levels for active user

      const ratings = result.data!.map(r => r.rating);
      expect(ratings).toEqual([0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0]);
    });

    it('dbGetUserRatings returns empty array for non-existent user', async () => {
      const result = await dc.dbGetUserRatings('nonexistent_user');

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });
  });

  describe('Hater Rankings', () => {
    it('dbGetHaterRankings returns users sorted by average rating', async () => {
      const result = await dc.dbGetHaterRankings();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      // Only users with entries in userRatings table are returned (3 of 4 test users)
      expect(result.data!.length).toBe(3);

      // Verify sorted ascending (lowest average first = biggest "hater")
      const averages = result.data!.map(r => r.averageRating);
      for (let i = 1; i < averages.length; i++) {
        expect(averages[i]).toBeGreaterThanOrEqual(averages[i - 1]!);
      }

      // Active user should have lower average than minimal user
      const activeIdx = result.data!.findIndex(r => r.username === 'test_user_active');
      const minimalIdx = result.data!.findIndex(r => r.username === 'test_user_minimal');
      expect(activeIdx).toBeLessThan(minimalIdx);
    });

    it('dbGetHaterRankings2 includes non-Discord users, flagged, in function order', async () => {
      const result = await dc.dbGetHaterRankings2();

      expect(result.success).toBe(true);
      const nonDiscord = result.data!.find(
        (r) => r.username === 'test_user_non_discord',
      );
      expect(nonDiscord?.isDiscord).toBe(false);
      expect(
        result.data!.find((r) => r.username === 'test_user_active')?.isDiscord,
      ).toBe(true);

      const diffs = result.data!.map((r) => r.adjustedDifferential);
      expect(diffs).toEqual([...diffs].sort((a, b) => a - b));
    });

    it('dbGetHaterRankings includes rating distribution', async () => {
      const result = await dc.dbGetHaterRankings();

      const activeUser = result.data!.find(r => r.username === 'test_user_active');
      expect(activeUser?.ratingDistribution).toBeDefined();
      expect(activeUser?.ratingDistribution.length).toBe(10);
      expect(activeUser?.totalRatings).toBe(200); // Sum of all counts
    });
  });

  describe('User Profile', () => {
    it('dbGetUserProfile returns full profile for existing user', async () => {
      const result = await dc.dbGetUserProfile('test_user_active');

      expect(result.success).toBe(true);
      expect(result.data).not.toBeNull();
      expect(result.data!.username).toBe('test_user_active');
      expect(result.data!.displayName).toBe('Active Test User');
      expect(result.data!.followers).toBe(100);
      expect(result.data!.following).toBe(50);
      expect(result.data!.numberOfLists).toBe(5);
    });

    it('dbGetUserProfile returns null for non-existent user', async () => {
      const result = await dc.dbGetUserProfile('nonexistent_user');

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
    });
  });

  describe('User Films', () => {
    it('dbGetAllUserFilms returns distinct films', async () => {
      const result = await dc.dbGetAllUserFilms();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();

      // Should have unique film slugs
      const slugs = result.data!.map(f => f.film_slug);
      const uniqueSlugs = [...new Set(slugs)];
      expect(slugs.length).toBe(uniqueSlugs.length);
    });

    it('dbGetUserFilms returns films for specific user', async () => {
      const result = await dc.dbGetUserFilms('test_user_active');

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data!.length).toBe(6); // Active user has 6 films (including unlisted)

      const popularFilm = result.data!.find(f => f.film_slug === 'test-film-popular');
      expect(popularFilm?.title).toBe('Popular Test Film');
      expect(popularFilm?.rating).toBe(4.0);
      expect(popularFilm?.liked).toBe(true);
    });

    it('dbGetUserFilmsCount returns count for discord users only', async () => {
      const result = await dc.dbGetUserFilmsCount();

      expect(result.success).toBe(true);
      expect(result.data).toBe(expectedResults.discordUserFilmsCount);
    });

    it('dbGetFilmsByUser returns films with metadata', async () => {
      const result = await dc.dbGetFilmsByUser('test_user_minimal');

      expect(result.success).toBe(true);
      expect(result.data!.length).toBe(2); // Minimal user has 2 films

      result.data!.forEach(film => {
        expect(film).toHaveProperty('title');
        expect(film).toHaveProperty('film_slug');
        expect(film).toHaveProperty('rating');
        expect(film).toHaveProperty('liked');
        expect(film).toHaveProperty('created_at');
        expect(film).toHaveProperty('updated_at');
      });
    });

    it('dbGetUserWatchedCount counts all logged films (rated or not)', async () => {
      const result = await dc.dbGetUserWatchedCount('test_user_minimal');

      expect(result.success).toBe(true);
      expect(result.data).toBe(2); // matches dbGetFilmsByUser row count
    });

    it('dbGetUserWatchedCount returns 0 for a non-existent user', async () => {
      const result = await dc.dbGetUserWatchedCount('no_such_user');

      expect(result.success).toBe(true);
      expect(result.data).toBe(0);
    });
  });

  describe('Film Comparisons', () => {
    it('dbGetMoviesInCommon returns films both users have seen', async () => {
      const result = await dc.dbGetMoviesInCommon('test_user_active', 'test_user_minimal');

      expect(result.success).toBe(true);
      expect(result.count).toBe(2); // Popular and Classic
      expect(result.data!.length).toBe(2);

      const titles = result.data!.map(f => f.title).sort();
      expect(titles).toEqual(expectedResults.moviesInCommonActiveMinimal);

      const popularFilm = result.data!.find(f => f.title === 'Popular Test Film');
      expect(popularFilm?.user1_rating).toBe(4.0); // Active user's rating
      expect(popularFilm?.user2_rating).toBe(4.5); // Minimal user's rating
    });

    it('dbGetMoviesInCommon returns empty for users with no overlap', async () => {
      const result = await dc.dbGetMoviesInCommon('test_user_no_films', 'test_user_active');

      expect(result.success).toBe(true);
      expect(result.count).toBe(0);
      expect(result.data).toEqual([]);
    });

    it('dbGetMovieSwap returns both directions, rating-DESC ordered', async () => {
      const result = await dc.dbGetMovieSwap('test_user_active', 'test_user_minimal');

      expect(result.success).toBe(true);

      // active has seen everything minimal has → no recs for active
      expect(result.data!.recsForUserA.map(f => f.title)).toEqual(
        expectedResults.movieSwap.activeMinimalRecsForA,
      );

      // minimal gets active's extras, highest-rated first (order significant)
      expect(result.data!.recsForUserB.map(f => f.title)).toEqual(
        expectedResults.movieSwap.activeMinimalRecsForB,
      );
      expect(result.data!.recsForUserB[0].user_rating).toBe(4.0); // New Test Film
    });

    it('dbGetNonDiscordUsernames returns only known non-Discord users', async () => {
      const result = await dc.dbGetNonDiscordUsernames([
        'test_user_active',
        'test_user_non_discord',
        'nobody_here',
      ]);

      expect(result.success).toBe(true);
      expect(result.data).toEqual(['test_user_non_discord']);
    });

    it('dbGetMovieSwap sorts unrated (watched-only) films last via NULLS LAST', async () => {
      const result = await dc.dbGetMovieSwap('test_user_minimal', 'test_user_non_discord');

      expect(result.success).toBe(true);

      const recsForA = result.data!.recsForUserA;
      expect(recsForA.map(f => f.title)).toEqual(
        expectedResults.movieSwap.minimalNonDiscordRecsForA,
      );
      // The unrated film sorts last despite its alphabetically-first title.
      const last = recsForA[recsForA.length - 1];
      expect(last.title).toBe('Aardvark Unrated Film');
      expect(last.user_rating).toBeNull();

      expect(result.data!.recsForUserB.map(f => f.title)).toEqual(
        expectedResults.movieSwap.minimalNonDiscordRecsForB,
      );
    });
  });

  describe('Film Ratings (LB)', () => {
    it('dbGetLBFilms returns all films', async () => {
      const result = await dc.dbGetLBFilms();

      expect(result.success).toBe(true);
      expect(result.data!.length).toBe(testFilms.length);
    });

    it('dbGetLBFilmRatings returns ratings for specified films', async () => {
      // Note: This tests the filmRatings table, which we haven't seeded
      // In real usage, this would have aggregated rating data
      const result = await dc.dbGetLBFilmRatings(['test-film-popular']);

      expect(result.success).toBe(true);
      // Empty because we didn't seed filmRatings table
      expect(result.data).toEqual([]);
    });

    it('dbGetLBFilmRatings returns empty array for empty input', async () => {
      const result = await dc.dbGetLBFilmRatings([]);

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });
  });

  describe('Ratings Distribution', () => {
    it('dbGetTotalRatingsDistribution aggregates discord user ratings', async () => {
      const result = await dc.dbGetTotalRatingsDistribution();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();

      // Should only include ratings from discord users
      // and exclude 0 ratings
      result.data!.forEach(r => {
        expect(r.rating).toBeGreaterThan(0);
        expect(r.count).toBeGreaterThan(0);
      });
    });

    it('scopes to films released in the given year', async () => {
      // Discord-scoped UserFilms on 2020 films: active popular 4.0 + classic 5.0,
      // minimal popular 4.5 + classic 5.0.
      const result = await dc.dbGetTotalRatingsDistribution(2020);

      expect(result.success).toBe(true);
      const counts = new Map(result.data!.map(r => [r.rating, r.count]));
      expect(counts.get(4.0)).toBe(1);
      expect(counts.get(4.5)).toBe(1);
      expect(counts.get(5.0)).toBe(2);
      // 2021 ratings (divisive 1.5, obscure 3.5) are absent.
      expect(counts.has(1.5)).toBe(false);
      expect(counts.has(3.5)).toBe(false);
      // Non-discord popular 2.0 is still excluded under the year filter.
      expect(counts.has(2.0)).toBe(false);
    });

    it('excludes NULL-releaseYear films that the all-time view includes', async () => {
      // test-film-unlisted (releaseYear NULL) carries a discord 3.0 rating.
      const all = await dc.dbGetTotalRatingsDistribution();
      const allCounts = new Map(all.data!.map(r => [r.rating, r.count]));
      expect(allCounts.get(3.0)).toBe(1);

      const y2020 = await dc.dbGetTotalRatingsDistribution(2020);
      const yCounts = new Map(y2020.data!.map(r => [r.rating, r.count]));
      expect(yCounts.has(3.0)).toBe(false);
    });
  });

  describe('Missing Films', () => {
    it('dbGetMissingFilms returns films in UserFilms but not in Films table', async () => {
      const result = await dc.dbGetMissingFilms();

      expect(result.success).toBe(true);
      expect(result.data).toContain('test-film-no-data');
    });
  });

  describe('Film Detail', () => {
    // test-film-popular fixtures: active 4.0 + minimal 4.5 (discord),
    // non_discord 2.0 — so the toggle moves the average 4.25 → 3.50.
    it('dbGetFilmDetail returns discord-scoped stats and film metadata', async () => {
      const result = await dc.dbGetFilmDetail('test-film-popular');

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        filmSlug: 'test-film-popular',
        title: 'Popular Test Film',
        releaseYear: 2020,
        letterboxdRating: 4.2,
        watchedCount: 2,
        ratedCount: 2,
        averageRating: 4.25,
      });
    });

    it('dbGetFilmDetail orders raters by rating descending', async () => {
      const result = await dc.dbGetFilmDetail('test-film-popular');

      expect(result.data!.ratings.map(r => r.username)).toEqual([
        'test_user_minimal',
        'test_user_active',
      ]);
      expect(result.data!.ratings[0]!.displayName).toBe('Minimal User');
    });

    it('dbGetFilmDetail includes non-discord raters when toggled on', async () => {
      const result = await dc.dbGetFilmDetail('test-film-popular', {
        includeNonDiscord: true,
      });

      expect(result.data!.watchedCount).toBe(3);
      expect(result.data!.ratedCount).toBe(3);
      expect(result.data!.averageRating).toBe(3.5);
      expect(result.data!.ratings.map(r => r.username)).toContain(
        'test_user_non_discord',
      );
    });

    it('dbGetFilmDetail flags each rater as Discord or not', async () => {
      const result = await dc.dbGetFilmDetail('test-film-popular', {
        includeNonDiscord: true,
      });

      const byName = new Map(
        result.data!.ratings.map((r) => [r.username, r.isDiscord]),
      );
      expect(byName.get('test_user_active')).toBe(true);
      expect(byName.get('test_user_non_discord')).toBe(false);
    });

    it('dbGetFilmDetail counts a null rating as watched but not rated', async () => {
      // test-film-unrated is watched (rating null) by the non-discord user only.
      const result = await dc.dbGetFilmDetail('test-film-unrated', {
        includeNonDiscord: true,
      });

      expect(result.data!.watchedCount).toBe(1);
      expect(result.data!.ratedCount).toBe(0);
      expect(result.data!.averageRating).toBeNull();
      expect(result.data!.ratings).toEqual([]);
    });

    it('dbGetFilmDetail resolves a slug with no Films row, falling back to the UserFilms title', async () => {
      const result = await dc.dbGetFilmDetail('test-film-no-data', {
        includeNonDiscord: true,
      });

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        title: 'No Data Film',
        poster: null,
        letterboxdRating: null,
        releaseYear: null,
        watchedCount: 1,
        ratedCount: 1,
      });
    });

    it('dbGetFilmDetail still resolves a film only non-discord users logged', async () => {
      const result = await dc.dbGetFilmDetail('test-film-no-data');

      expect(result.data).not.toBeNull();
      expect(result.data!.watchedCount).toBe(0);
      expect(result.data!.ratings).toEqual([]);
    });

    it('dbGetFilmDetail returns null for a slug in neither Films nor UserFilms', async () => {
      const result = await dc.dbGetFilmDetail('no-such-film-anywhere');

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
    });
  });

  describe('MFL Scoring', () => {
    it('dbGetMFLScoringMetrics returns empty when no metrics seeded', async () => {
      const result = await dc.dbGetMFLScoringMetrics();

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('dbGetMFLMovies returns empty when no MFL movies seeded', async () => {
      const result = await dc.dbGetMFLMovies();

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    describe('with a seeded season', () => {
      const PICKER = 'test_user_active';
      const OTHER = 'test_user_minimal';
      let pickerRoster: number;

      beforeAll(async () => {
        await db.insert(mflFilms).values([
          { filmSlug: 'zulu-dawn', title: 'Zulu Dawn', price: 10 },
          { filmSlug: 'anatomy-of-a-fall', title: 'Anatomy of a Fall', price: 30 },
          { filmSlug: 'nobody-picked-me', title: 'Nobody Picked Me', price: 5 },
        ]);
        await db.insert(mflScoringMetrics).values([
          {
            metricId: 9001,
            metricName: 'Oscars',
            category: 'awards',
            pointValue: 25,
            awardDate: '2027-03-07',
          },
          {
            metricId: 9002,
            metricName: 'Box Office',
            category: 'box_office',
            pointValue: 10,
            isEventDated: false,
          },
          {
            metricId: 9003,
            metricName: 'Globes',
            category: 'awards',
            pointValue: 5,
            awardDate: '2027-01-10',
          },
          {
            metricId: 9004,
            metricName: 'Mystery',
            category: null,
            pointValue: 3,
            isEventDated: false,
          },
        ]);
        await db.insert(mflScoringTally).values([
          { filmSlug: 'anatomy-of-a-fall', metricId: 9001, pointsAwarded: 25 },
          { filmSlug: 'anatomy-of-a-fall', metricId: 9002, pointsAwarded: 10 },
          { filmSlug: 'anatomy-of-a-fall', metricId: 9003, pointsAwarded: 5 },
          { filmSlug: 'anatomy-of-a-fall', metricId: 9004, pointsAwarded: 3 },
          // A null award, which must count as 0 rather than poison the sum.
          { filmSlug: 'nobody-picked-me', metricId: 9001, pointsAwarded: null },
        ]);
        [{ rosterId: pickerRoster }] = await db
          .insert(mflRosters)
          .values({ lbusername: PICKER, name: 'My Picks' })
          .returning({ rosterId: mflRosters.rosterId });
        await db.insert(mflUserPicks).values([
          { rosterId: pickerRoster, filmSlug: 'anatomy-of-a-fall' },
        ]);
      });

      afterAll(async () => {
        await db.delete(mflScoringTally).where(sql`1=1`);
        await db.delete(mflScoringMetrics).where(sql`1=1`);
        await db.delete(mflUserPicks).where(sql`1=1`);
        await db.delete(mflRosters).where(sql`1=1`);
        await db.delete(mflFilms).where(sql`1=1`);
      });

      it('dbGetMFLMovies lists a film nobody picked', async () => {
        const result = await dc.dbGetMFLMovies();

        expect(result.data!.map((m) => m.film_slug)).toContain('nobody-picked-me');
      });

      it('dbGetMFLMovies orders by title and returns one row per film', async () => {
        const result = await dc.dbGetMFLMovies();

        expect(result.data!.map((m) => m.film_slug)).toEqual([
          'anatomy-of-a-fall',
          'nobody-picked-me',
          'zulu-dawn',
        ]);
      });

      // SUM widens bigint to numeric and COUNT is bigint; postgres.js hands both
      // back as strings, which sort lexically and concatenate under +.
      it('dbGetMFLMovies returns points as numbers, not numeric strings', async () => {
        const result = await dc.dbGetMFLMovies();
        const scored = result.data!.find((m) => m.film_slug === 'anatomy-of-a-fall')!;

        expect(typeof scored.total_points).toBe('number');
        for (const points of Object.values(scored.points_by_category)) {
          expect(typeof points).toBe('number');
        }
      });

      it('dbGetMFLMovies sums two metrics sharing a category and splits the rest', async () => {
        const result = await dc.dbGetMFLMovies();
        const scored = result.data!.find((m) => m.film_slug === 'anatomy-of-a-fall')!;

        expect(scored.points_by_category).toEqual({
          awards: 30,
          box_office: 10,
          uncategorised: 3,
        });
        expect(scored.total_points).toBe(43);
      });

      it('dbGetMFLMovies gives an unscored film zero and an empty category map', async () => {
        const result = await dc.dbGetMFLMovies();
        const unscored = result.data!.find((m) => m.film_slug === 'zulu-dawn')!;

        expect(unscored.total_points).toBe(0);
        expect(unscored.points_by_category).toEqual({});
      });

      it('dbGetMFLMovies counts a null award as zero without dropping the bucket', async () => {
        const result = await dc.dbGetMFLMovies();
        const nulled = result.data!.find((m) => m.film_slug === 'nobody-picked-me')!;

        expect(nulled.total_points).toBe(0);
        expect(nulled.points_by_category).toEqual({ awards: 0 });
      });

      it('dbGetMFLMovies carries price and release date through', async () => {
        const result = await dc.dbGetMFLMovies();
        const scored = result.data!.find((m) => m.film_slug === 'anatomy-of-a-fall')!;

        expect(scored.price).toBe(30);
        expect(scored.release_date).toBeNull();
      });

      it('dbGetMFLUserScores resolves through the user picks', async () => {
        const result = await dc.dbGetMFLUserScores(PICKER);

        expect(result.success).toBe(true);
        expect(result.data).toEqual(
          expect.arrayContaining([
            { username: PICKER, metric_id: 9001, points_awarded: 25, category: 'awards' },
            { username: PICKER, metric_id: 9002, points_awarded: 10, category: 'box_office' },
          ]),
        );
      });

      it('dbGetMFLUserScores buckets a null category the same way the catalogue does', async () => {
        const result = await dc.dbGetMFLUserScores(PICKER);
        const catalogue = await dc.dbGetMFLMovies();
        const scored = catalogue.data!.find((m) => m.film_slug === 'anatomy-of-a-fall')!;

        const uncategorised = result.data!.filter((r) => r.metric_id === 9004);
        expect(uncategorised).toHaveLength(1);
        expect(uncategorised[0]!.category).toBe('uncategorised');
        expect(Object.keys(scored.points_by_category)).toContain(
          uncategorised[0]!.category,
        );
      });

      it('dbGetMFLUserScores excludes awards for films the user did not pick', async () => {
        const result = await dc.dbGetMFLUserScores(PICKER);

        expect(result.data!.every((r) => r.points_awarded !== 25 || r.metric_id === 9001)).toBe(true);
        expect(result.data).toHaveLength(4);
      });

      it('dbGetUserRosters returns only the caller\'s own rosters', async () => {
        const mine = await dc.dbGetUserRosters(PICKER);
        const theirs = await dc.dbGetUserRosters(OTHER);

        expect(mine.data!.map((r) => r.name)).toEqual(['My Picks']);
        expect(theirs.data).toEqual([]);
      });

      it('dbGetRosterOwner returns the owner, and null for an unknown roster', async () => {
        const owner = await dc.dbGetRosterOwner(pickerRoster);
        const missing = await dc.dbGetRosterOwner(999999);

        expect(owner.data).toBe(PICKER);
        expect(missing.data).toBeNull();
      });

      it('dbGetRosterPicks carries the catalogue columns through', async () => {
        const picks = await dc.dbGetRosterPicks(pickerRoster);
        const pick = picks.data![0]!;

        expect(pick.film_slug).toBe('anatomy-of-a-fall');
        expect(pick.title).toBe('Anatomy of a Fall');
        expect(pick.price).toBe(30);
        expect(pick.release_date).toBeNull();
      });

      it('dbGetRosterView returns films with points and the roster total', async () => {
        const view = await dc.dbGetRosterView(pickerRoster, CUTOFF);

        expect(view.success).toBe(true);
        expect(view.data!.name).toBe('My Picks');
        expect(view.data!.lbusername).toBe(PICKER);
        expect(view.data!.picks).toEqual([
          {
            film_slug: 'anatomy-of-a-fall',
            title: 'Anatomy of a Fall',
            release_date: null,
            price: 30,
            total_points: 43,
            weekly_points: 18,
          },
        ]);
        // Matches the same film's total in dbGetMFLMovies.
        expect(view.data!.total_points).toBe(43);
      });

      it('dbGetRosterView counts only awards dated before the cutoff toward weekly', async () => {
        const view = await dc.dbGetRosterView(pickerRoster, CUTOFF);

        // Globes (Jan 10) plus the undated Box Office and Mystery; Oscars (Mar 7) waits.
        expect(view.data!.picks[0]!.weekly_points).toBe(18);
        expect(view.data!.weekly_points).toBe(18);
        expect(view.data!.total_points).toBe(43);
      });

      it('dbGetRosterView leaves an award dated on the cutoff day out of weekly', async () => {
        const view = await dc.dbGetRosterView(pickerRoster, '2027-01-10');

        expect(view.data!.weekly_points).toBe(13);
      });

      it('dbGetRosterView returns null (not an error) for a missing roster', async () => {
        const view = await dc.dbGetRosterView(999999, CUTOFF);

        expect(view.success).toBe(true);
        expect(view.data).toBeNull();
      });

      it('dbGetRosterView returns an existing empty roster with no picks at zero', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Empty View', [], 10, false);

        const view = await dc.dbGetRosterView(id!, CUTOFF);
        expect(view.data!.picks).toEqual([]);
        expect(view.data!.total_points).toBe(0);
        expect(view.data!.weekly_points).toBe(0);

        await dc.dbDeleteRoster(id!);
      });

      it('dbCreateRoster creates a named roster with its picks', async () => {
        const created = await dc.dbCreateRoster(OTHER, 'Contenders', ['zulu-dawn'], 10, false);
        expect(created.success).toBe(true);

        const picks = await dc.dbGetRosterPicks(created.data!);
        expect(picks.data!.map((p) => p.film_slug)).toEqual(['zulu-dawn']);

        await dc.dbDeleteRoster(created.data!);
      });

      it('dbCreateRoster rejects a duplicate name for the same user', async () => {
        const first = await dc.dbCreateRoster(OTHER, 'Dupe', [], 10, false);
        const second = await dc.dbCreateRoster(OTHER, 'Dupe', [], 10, false);

        expect(second.success).toBe(false);
        expect(second.conflict).toBe(true);

        await dc.dbDeleteRoster(first.data!);
      });

      it('dbCreateRoster rejects an unknown slug and creates nothing', async () => {
        const result = await dc.dbCreateRoster(OTHER, 'Bad', ['not-a-real-film'], 10, false);

        expect(result.success).toBe(false);
        expect(result.notFound).toBe(true);
        expect((await dc.dbGetUserRosters(OTHER)).data).toEqual([]);
      });

      it('dbCreateRoster refuses to exceed the per-user cap', async () => {
        const a = await dc.dbCreateRoster(OTHER, 'Cap 1', [], 2, false);
        const b = await dc.dbCreateRoster(OTHER, 'Cap 2', [], 2, false);
        const over = await dc.dbCreateRoster(OTHER, 'Cap 3', [], 2, false);

        expect(a.success).toBe(true);
        expect(b.success).toBe(true);
        expect(over.success).toBe(false);
        expect(over.limitReached).toBe(true);
        expect((await dc.dbGetUserRosters(OTHER)).data).toHaveLength(2);

        await dc.dbDeleteRoster(a.data!);
        await dc.dbDeleteRoster(b.data!);
      });

      it('dbUpdateRoster swaps the whole roster', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Swap', ['zulu-dawn'], 10, false);

        await dc.dbUpdateRoster(OTHER, id!, { filmSlugs: ['zulu-dawn', 'nobody-picked-me'] });
        let picks = await dc.dbGetRosterPicks(id!);
        expect(picks.data!.map((p) => p.film_slug).sort()).toEqual([
          'nobody-picked-me',
          'zulu-dawn',
        ]);

        await dc.dbUpdateRoster(OTHER, id!, { filmSlugs: [] });
        picks = await dc.dbGetRosterPicks(id!);
        expect(picks.data).toEqual([]);

        await dc.dbDeleteRoster(id!);
      });

      it('dbUpdateRoster leaves the old picks intact when a slug is unknown', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Intact', ['zulu-dawn'], 10, false);

        const result = await dc.dbUpdateRoster(OTHER, id!, {
          filmSlugs: ['zulu-dawn', 'not-a-real-film'],
        });
        expect(result.success).toBe(false);
        expect(result.notFound).toBe(true);

        // The delete and the insert share a transaction, so a rejected submit
        // must not have emptied the roster on its way through.
        const picks = await dc.dbGetRosterPicks(id!);
        expect(picks.data!.map((p) => p.film_slug)).toEqual(['zulu-dawn']);

        await dc.dbDeleteRoster(id!);
      });

      it('dbUpdateRoster renames without touching picks', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Old Name', ['zulu-dawn'], 10, false);

        await dc.dbUpdateRoster(OTHER, id!, { name: 'New Name' });

        expect((await dc.dbGetUserRosters(OTHER)).data!.map((r) => r.name)).toEqual([
          'New Name',
        ]);
        expect((await dc.dbGetRosterPicks(id!)).data!.map((p) => p.film_slug)).toEqual([
          'zulu-dawn',
        ]);

        await dc.dbDeleteRoster(id!);
      });

      it('dbCreateRoster can create the roster already official', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Official', [], 10, true);

        const official = (await dc.dbGetUserRosters(OTHER)).data!.filter(
          (r) => r.is_official,
        );
        expect(official.map((r) => r.roster_id)).toEqual([id]);

        await dc.dbDeleteRoster(id!);
      });

      it('dbUpdateRoster moves official from one roster to another in one call', async () => {
        const { data: a } = await dc.dbCreateRoster(OTHER, 'Roster A', [], 10, true);
        const { data: b } = await dc.dbCreateRoster(OTHER, 'Roster B', [], 10, false);

        const result = await dc.dbUpdateRoster(OTHER, b!, { isOfficial: true });
        expect(result.success).toBe(true);

        const byId = new Map(
          (await dc.dbGetUserRosters(OTHER)).data!.map((r) => [r.roster_id, r.is_official]),
        );
        expect(byId.get(a!)).toBe(false);
        expect(byId.get(b!)).toBe(true);

        await dc.dbDeleteRoster(a!);
        await dc.dbDeleteRoster(b!);
      });

      it('dbUpdateRoster can clear official, leaving the user with none', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Sole', [], 10, true);

        await dc.dbUpdateRoster(OTHER, id!, { isOfficial: false });

        expect(
          (await dc.dbGetUserRosters(OTHER)).data!.every((r) => !r.is_official),
        ).toBe(true);

        await dc.dbDeleteRoster(id!);
      });

      it('dbDeleteRoster removes the roster and cascades its picks', async () => {
        const { data: id } = await dc.dbCreateRoster(OTHER, 'Doomed', ['zulu-dawn'], 10, false);

        await dc.dbDeleteRoster(id!);

        expect((await dc.dbGetUserRosters(OTHER)).data).toEqual([]);
        expect(
          await db.select().from(mflUserPicks).where(eq(mflUserPicks.rosterId, id!)),
        ).toEqual([]);
      });

      it('dbResolveLbusername returns null for an account with nothing linked', async () => {
        const result = await dc.dbResolveLbusername(
          '00000000-0000-0000-0000-000000000000',
        );

        expect(result.success).toBe(true);
        expect(result.data).toBeNull();
      });

      it('dbGetMFLUserScores returns empty for a user with no picks', async () => {
        const result = await dc.dbGetMFLUserScores(OTHER);

        expect(result.success).toBe(true);
        expect(result.data).toEqual([]);
      });
    });
  });

  describe('MFL Leaderboard', () => {
    it('dbGetMFLLeaderboard returns empty when nobody has picks', async () => {
      const result = await dc.dbGetMFLLeaderboard(CUTOFF);

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    describe('with a ranked season', () => {
      // Dedicated users so totals are controlled independently of fixtures.
      const ALPHA = 'lb_alpha';
      const BRAVO = 'lb_bravo';
      const CHARLIE = 'lb_charlie';
      const DELTA = 'lb_delta';
      const ECHO = 'lb_echo';

      beforeAll(async () => {
        await db.insert(users).values([
          { lbusername: ALPHA, displayName: 'Alpha' },
          { lbusername: BRAVO, displayName: 'Bravo' },
          { lbusername: CHARLIE, displayName: null },
          { lbusername: DELTA, displayName: 'Delta' },
          { lbusername: ECHO, displayName: 'Echo' },
        ]);
        await db.insert(mflFilms).values([
          { filmSlug: 'lb-worth-30', title: 'Worth Thirty', price: 10 },
          { filmSlug: 'lb-worth-20', title: 'Worth Twenty', price: 10 },
          { filmSlug: 'lb-worth-0', title: 'Worth Nothing', price: 10 },
        ]);
        await db.insert(mflScoringMetrics).values([
          {
            metricId: 8001,
            metricName: 'A',
            category: 'awards',
            pointValue: 30,
            awardDate: '2027-02-15',
          },
          {
            metricId: 8002,
            metricName: 'B',
            category: 'box_office',
            pointValue: 20,
            isEventDated: false,
          },
        ]);
        await db.insert(mflScoringTally).values([
          { filmSlug: 'lb-worth-30', metricId: 8001, pointsAwarded: 30 },
          { filmSlug: 'lb-worth-20', metricId: 8002, pointsAwarded: 20 },
          // lb-worth-0 stays unscored.
        ]);
        // One roster per user, named after the user so ties order the same way
        // the pre-multi-roster tests expected. ECHO gets a roster with no picks.
        const rosters = await db
          .insert(mflRosters)
          .values([ALPHA, BRAVO, CHARLIE, DELTA, ECHO].map((u) => ({ lbusername: u, name: u })))
          .returning({ rosterId: mflRosters.rosterId, lbusername: mflRosters.lbusername });
        const rosterOf = new Map(rosters.map((r) => [r.lbusername, r.rosterId]));
        await db.insert(mflUserPicks).values([
          { rosterId: rosterOf.get(ALPHA)!, filmSlug: 'lb-worth-30' },
          { rosterId: rosterOf.get(ALPHA)!, filmSlug: 'lb-worth-20' },
          { rosterId: rosterOf.get(BRAVO)!, filmSlug: 'lb-worth-30' },
          { rosterId: rosterOf.get(CHARLIE)!, filmSlug: 'lb-worth-30' },
          { rosterId: rosterOf.get(DELTA)!, filmSlug: 'lb-worth-0' },
          // ECHO's roster holds no picks.
        ]);
      });

      afterAll(async () => {
        await db.delete(mflScoringTally).where(sql`1=1`);
        await db.delete(mflScoringMetrics).where(sql`1=1`);
        await db.delete(mflUserPicks).where(sql`1=1`);
        await db.delete(mflRosters).where(sql`1=1`);
        await db.delete(mflFilms).where(sql`1=1`);
        await db
          .delete(users)
          .where(sql`${users.lbusername} IN (${ALPHA}, ${BRAVO}, ${CHARLIE}, ${DELTA}, ${ECHO})`);
      });

      it('omits a member who submitted no picks', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);

        expect(result.data!.map((r) => r.lbusername)).not.toContain(ECHO);
      });

      it('keeps a member whose picks are all unscored at zero', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);
        const delta = result.data!.find((r) => r.lbusername === DELTA)!;

        expect(delta.total_points).toBe(0);
      });

      it('returns totals as numbers, not numeric strings', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);

        for (const row of result.data!) {
          expect(typeof row.total_points).toBe('number');
        }
      });

      it('orders by total desc, breaking ties on roster name then lbusername', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);

        expect(result.data!.map((r) => [r.lbusername, r.total_points])).toEqual([
          [ALPHA, 50],
          [BRAVO, 30],
          [CHARLIE, 30],
          [DELTA, 0],
        ]);
      });

      it('ranks each of a user\'s rosters as its own row', async () => {
        const { data: extra } = await dc.dbCreateRoster(BRAVO, 'Bravo Backup', ['lb-worth-20'], 10, false);
        try {
          const result = await dc.dbGetMFLLeaderboard(CUTOFF);
          const bravoRows = result.data!.filter((r) => r.lbusername === BRAVO);
          expect(bravoRows.map((r) => r.total_points).sort((a, b) => b - a)).toEqual([30, 20]);
          const backup = bravoRows.find((r) => r.name === 'Bravo Backup');
          expect(backup!.total_points).toBe(20);
        } finally {
          await dc.dbDeleteRoster(extra!);
        }
      });

      it('carries is_official through for each roster', async () => {
        const [alpha] = await db
          .select({ id: mflRosters.rosterId })
          .from(mflRosters)
          .where(eq(mflRosters.lbusername, ALPHA));
        await db
          .update(mflRosters)
          .set({ isOfficial: true })
          .where(eq(mflRosters.rosterId, alpha!.id));
        try {
          const result = await dc.dbGetMFLLeaderboard(CUTOFF);
          const byUser = new Map(result.data!.map((r) => [r.lbusername, r]));
          expect(byUser.get(ALPHA)!.is_official).toBe(true);
          expect(byUser.get(BRAVO)!.is_official).toBe(false);
        } finally {
          await db
            .update(mflRosters)
            .set({ isOfficial: false })
            .where(eq(mflRosters.rosterId, alpha!.id));
        }
      });

      it('sums weekly points from undated metrics and awards before the cutoff', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);
        const weekly = new Map(result.data!.map((r) => [r.lbusername, r.weekly_points]));

        // Metric A (30) is dated Feb 15, after the cutoff; B (20) is undated.
        expect(Object.fromEntries(weekly)).toEqual({
          [ALPHA]: 20,
          [BRAVO]: 0,
          [CHARLIE]: 0,
          [DELTA]: 0,
        });
      });

      it('counts a legacy event-dated metric with no award_date in weekly', async () => {
        // The NOT VALID CHECK still rejects this insert, so lift it just for the
        // seed. Prod rows look like this until the Studio backfill.
        await db.transaction(async (tx) => {
          await tx.execute(sql`ALTER TABLE "MFLScoringMetrics" DROP CONSTRAINT mfl_metrics_dated_requires_award_date`);
          await tx.insert(mflScoringMetrics).values({
            metricId: 8003,
            metricName: 'Legacy',
            pointValue: 7,
            isEventDated: true,
            awardDate: null,
          });
          await tx.execute(sql`ALTER TABLE "MFLScoringMetrics" ADD CONSTRAINT mfl_metrics_dated_requires_award_date
            CHECK (is_event_dated = false OR award_date IS NOT NULL) NOT VALID`);
        });
        await db.insert(mflScoringTally).values({ filmSlug: 'lb-worth-0', metricId: 8003, pointsAwarded: 7 });
        try {
          const result = await dc.dbGetMFLLeaderboard(CUTOFF);
          const delta = result.data!.find((r) => r.lbusername === DELTA)!;
          expect(delta.weekly_points).toBe(7);
          expect(delta.total_points).toBe(7);
        } finally {
          await db.delete(mflScoringTally).where(eq(mflScoringTally.metricId, 8003));
          await db.delete(mflScoringMetrics).where(eq(mflScoringMetrics.metricId, 8003));
        }
      });

      it('weekly equals current once the cutoff passes every award date', async () => {
        const result = await dc.dbGetMFLLeaderboard('2027-03-01');

        for (const row of result.data!) {
          expect(row.weekly_points).toBe(row.total_points);
        }
      });

      it('numbers rosters by name then lbusername for tie-breaking', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);
        const byOrder = [...result.data!].sort((a, b) => a.name_order - b.name_order);

        expect(byOrder.map((r) => r.lbusername)).toEqual([ALPHA, BRAVO, CHARLIE, DELTA]);
      });

      it('carries the display name through, null when unset', async () => {
        const result = await dc.dbGetMFLLeaderboard(CUTOFF);
        const byUser = new Map(result.data!.map((r) => [r.lbusername, r]));

        expect(byUser.get(ALPHA)!.display_name).toBe('Alpha');
        expect(byUser.get(CHARLIE)!.display_name).toBeNull();
      });

      // The build-together invariant: a member's total is exactly the sum of
      // their picked films' totals in the catalogue read.
      it('totals match summing the same films in dbGetMFLMovies', async () => {
        const leaderboard = await dc.dbGetMFLLeaderboard(CUTOFF);
        const catalogue = await dc.dbGetMFLMovies();
        const filmTotal = new Map(
          catalogue.data!.map((f) => [f.film_slug, f.total_points]),
        );
        const picks: Record<string, string[]> = {
          [ALPHA]: ['lb-worth-30', 'lb-worth-20'],
          [BRAVO]: ['lb-worth-30'],
          [CHARLIE]: ['lb-worth-30'],
          [DELTA]: ['lb-worth-0'],
        };

        for (const row of leaderboard.data!) {
          const expected = picks[row.lbusername]!.reduce(
            (sum, slug) => sum + filmTotal.get(slug)!,
            0,
          );
          expect(row.total_points).toBe(expected);
        }
      });
    });
  });

  describe('Top Rated Films', () => {
    it('excludes non-discord raters from count and average', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ minRatings: 1 });

      expect(result.success).toBe(true);
      // Popular has 3 raters in fixtures (active 4.0, minimal 4.5, non_discord 2.0)
      // but non_discord must be filtered out: count=2, avg=4.25 (not 3.5).
      const popular = result.data!.find(f => f.film_slug === 'test-film-popular');
      expect(popular?.rating_count).toBe(2);
      expect(popular?.average_rating).toBeCloseTo(4.25, 2);
    });

    it('orders by average_rating desc, then rating_count desc', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ minRatings: 1 });

      const slugs = result.data!.map(f => f.film_slug);
      expect(slugs).toEqual([
        'test-film-classic',
        'test-film-popular',
        'test-film-new',
        'test-film-obscure',
        'test-film-unlisted',
        'test-film-divisive',
      ]);
    });

    it('applies minRatings as a HAVING threshold', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ minRatings: 2 });

      expect(result.success).toBe(true);
      expect(result.data!.length).toBe(2);
      const slugs = result.data!.map(f => f.film_slug).sort();
      expect(slugs).toEqual(['test-film-classic', 'test-film-popular']);
    });

    it('honors the limit parameter', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ limit: 2, minRatings: 1 });

      expect(result.success).toBe(true);
      expect(result.data!.length).toBe(2);
      expect(result.data![0]!.film_slug).toBe('test-film-classic');
      expect(result.data![1]!.film_slug).toBe('test-film-popular');
    });

    it('returns empty array when no film meets the default minRatings threshold', async () => {
      const result = await dc.dbGetTopRatedUserFilms();

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('aggregates distinct discord usernames into the users field', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ minRatings: 1 });
      const popular = result.data!.find(f => f.film_slug === 'test-film-popular');

      // STRING_AGG(DISTINCT ...) ordering is unspecified — split + sort.
      const userList = popular!.users.split(', ').sort();
      expect(userList).toEqual(['test_user_active', 'test_user_minimal']);
      expect(userList).not.toContain('test_user_non_discord');
    });

    it('returns rating_count and average_rating as JS numbers (not strings)', async () => {
      const result = await dc.dbGetTopRatedUserFilms({ minRatings: 1 });
      const first = result.data![0]!;

      expect(typeof first.rating_count).toBe('number');
      expect(typeof first.average_rating).toBe('number');
    });
  });

  describe('Top User Films (dbGetTopUserFilms)', () => {
    it('defaults to MostWatched ordering (watch_count desc, title asc)', async () => {
      const result = await dc.dbGetTopUserFilms();

      expect(result.success).toBe(true);
      const slugs = result.data!.map(f => f.film_slug);
      expect(slugs).toEqual([
        'test-film-classic',
        'test-film-popular',
        'test-film-divisive',
        'test-film-new',
        'test-film-obscure',
        'test-film-unlisted',
      ]);
    });

    it('HighestRated orders by average desc, rating_count desc, slug asc', async () => {
      const result = await dc.dbGetTopUserFilms({
        orderBy: dc.TopUserFilmsOrder.HighestRated,
      });

      const slugs = result.data!.map(f => f.film_slug);
      expect(slugs).toEqual([
        'test-film-classic',
        'test-film-popular',
        'test-film-new',
        'test-film-obscure',
        'test-film-unlisted',
        'test-film-divisive',
      ]);
    });

    it('excludes non-discord watchers from watch_count and average', async () => {
      const result = await dc.dbGetTopUserFilms({
        orderBy: dc.TopUserFilmsOrder.HighestRated,
      });

      // Popular has 3 watchers in fixtures (active 4.0, minimal 4.5, non_discord 2.0)
      // but non_discord must be filtered out: watch_count=2, avg=4.25 (not 3.5).
      const popular = result.data!.find(f => f.film_slug === 'test-film-popular');
      expect(popular?.watch_count).toBe(2);
      expect(popular?.rating_count).toBe(2);
      expect(popular?.average_rating).toBeCloseTo(4.25, 2);
    });

    it('applies minRatings as a HAVING threshold only when > 0', async () => {
      const filtered = await dc.dbGetTopUserFilms({
        orderBy: dc.TopUserFilmsOrder.HighestRated,
        minRatings: 2,
      });
      expect(filtered.data!.length).toBe(2);
      expect(filtered.data!.map(f => f.film_slug).sort()).toEqual([
        'test-film-classic',
        'test-film-popular',
      ]);

      // Default minRatings=0 → no HAVING clause → all 6 films returned.
      const unfiltered = await dc.dbGetTopUserFilms();
      expect(unfiltered.data!.length).toBe(6);
    });

    it('honors the limit parameter', async () => {
      const result = await dc.dbGetTopUserFilms({ limit: 2 });

      expect(result.data!.length).toBe(2);
      expect(result.data![0]!.film_slug).toBe('test-film-classic');
      expect(result.data![1]!.film_slug).toBe('test-film-popular');
    });

    it('limit: null returns every matching row (no LIMIT)', async () => {
      const capped = await dc.dbGetTopUserFilms({ limit: 2 });
      const unbounded = await dc.dbGetTopUserFilms({ limit: null });

      expect(capped.data!.length).toBe(2);
      expect(unbounded.data!.length).toBe(6);
    });

    it('applies minWatched as a HAVING threshold on watch_count', async () => {
      const result = await dc.dbGetTopUserFilms({ minWatched: 2 });

      expect(result.success).toBe(true);
      expect(result.data!.length).toBeGreaterThan(0);
      expect(result.data!.every(f => f.watch_count >= 2)).toBe(true);
    });

    it('returns watch_count, rating_count, average_rating as JS numbers (not strings)', async () => {
      const result = await dc.dbGetTopUserFilms();
      const first = result.data![0]!;

      expect(typeof first.watch_count).toBe('number');
      expect(typeof first.rating_count).toBe('number');
      expect(typeof first.average_rating).toBe('number');
    });

    // Fixture release years: popular/classic=2020, divisive/obscure=2021,
    // new=2022, unlisted=NULL.
    it('year filter restricts to films released that year', async () => {
      const result = await dc.dbGetTopUserFilms({ year: 2020 });

      expect(result.success).toBe(true);
      // Both watch_count 2 → MostWatched tie broken by title asc.
      expect(result.data!.map(f => f.film_slug)).toEqual([
        'test-film-classic',
        'test-film-popular',
      ]);
    });

    it('year filter excludes films with a NULL release year', async () => {
      const slugs = (await dc.dbGetTopUserFilms({ year: 2021 })).data!.map(
        f => f.film_slug,
      );
      expect(slugs.sort()).toEqual(['test-film-divisive', 'test-film-obscure']);
      expect(slugs).not.toContain('test-film-unlisted');
    });

    it('year with no released films returns an empty list', async () => {
      const result = await dc.dbGetTopUserFilms({ year: 1999 });
      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('omitting year is unchanged (no release-year filter applied)', async () => {
      const result = await dc.dbGetTopUserFilms();
      expect(result.data!.length).toBe(6);
    });
  });

  describe('Mutation Operations', () => {
    it('dbUpsertUserProfile creates new user', async () => {
      const newUser = {
        displayName: 'New Test User',
        followers: 10,
        following: 5,
        numberOfLists: 1,
      };

      const result = await dc.dbUpsertUserProfile('test_user_new', newUser);
      expect(result.success).toBe(true);

      const profile = await dc.dbGetUserProfile('test_user_new');
      expect(profile.data?.displayName).toBe('New Test User');
    });

    it('dbUpsertUserProfile updates existing user', async () => {
      const updates = {
        displayName: 'Updated Display Name',
        followers: 200,
        following: 100,
        numberOfLists: 10,
      };

      const result = await dc.dbUpsertUserProfile('test_user_active', updates);
      expect(result.success).toBe(true);

      const profile = await dc.dbGetUserProfile('test_user_active');
      expect(profile.data?.displayName).toBe('Updated Display Name');
      expect(profile.data?.followers).toBe(200);
    });

    it('dbDeleteUserRatings removes all ratings for user', async () => {
      // First verify ratings exist
      const before = await dc.dbGetUserRatings('test_user_minimal');
      expect(before.data!.length).toBeGreaterThan(0);

      // Delete
      const result = await dc.dbDeleteUserRatings('test_user_minimal');
      expect(result.success).toBe(true);

      const after = await dc.dbGetUserRatings('test_user_minimal');
      expect(after.data).toEqual([]);
    });
  });
});

// Isolated because it adds rows the shared fixture assertions don't expect;
// afterAll restores the standard fixtures.
describe('dbGetFilmDetail — rows the standard fixtures do not cover', () => {
  beforeAll(async () => {
    await db.insert(films).values([
      { filmSlug: 'detail-unwatched', title: 'Unwatched Film', lbRating: 3.3 },
      { filmSlug: 'detail-zero-rated', title: 'Zero Rated Film' },
    ]);
    await db.insert(userFilms).values([
      {
        lbusername: 'test_user_active',
        filmSlug: 'detail-zero-rated',
        title: 'Zero Rated Film',
        rating: 0,
      },
    ]);
  });

  afterAll(async () => {
    await resetDatabase();
  });

  it('treats a 0 rating as watched-but-unrated', async () => {
    const result = await dc.dbGetFilmDetail('detail-zero-rated');

    expect(result.data!.watchedCount).toBe(1);
    expect(result.data!.ratedCount).toBe(0);
    expect(result.data!.averageRating).toBeNull();
    expect(result.data!.ratings).toEqual([]);
  });

  it('picks the most common title when users disagree and no Films row exists', async () => {
    // Deterministic across calls: frequency first, alphabetical tiebreak.
    await db.insert(userFilms).values([
      { lbusername: 'test_user_active', filmSlug: 'detail-untitled', title: 'The Real Title' },
      { lbusername: 'test_user_minimal', filmSlug: 'detail-untitled', title: 'The Real Title' },
      { lbusername: 'test_user_non_discord', filmSlug: 'detail-untitled', title: 'A Typo Title' },
    ]);

    const first = await dc.dbGetFilmDetail('detail-untitled');
    const second = await dc.dbGetFilmDetail('detail-untitled');

    expect(first.data!.title).toBe('The Real Title');
    expect(second.data!.title).toBe(first.data!.title);
  });

  it('returns a catalogued film nobody has watched with zeroed stats', async () => {
    const result = await dc.dbGetFilmDetail('detail-unwatched');

    expect(result.data).toMatchObject({
      title: 'Unwatched Film',
      letterboxdRating: 3.3,
      watchedCount: 0,
      ratedCount: 0,
      averageRating: null,
    });
  });
});

// Isolated because the weighted score depends on the global mean over ALL
// ratings, so this block owns the whole rating population and restores it after.
describe('dbGetTopUserFilms — highest-rated membership gate', () => {
  // c = (2*5 + 6*4.5 + 8*1)/16 = 2.8125, m = 10 → adj(FLUKE) ≈ 3.18 vs
  // adj(SOLID) ≈ 3.45, so SOLID wins despite the lower raw average.
  beforeAll(async () => {
    await cleanDatabase();
    await db.insert(users).values(
      Array.from({ length: 8 }, (_, i) => ({
        lbusername: `gate_u${i + 1}`,
        isDiscord: true,
      })),
    );
    await db.insert(films).values([
      { filmSlug: 'gate-fluke', title: 'Fluke', releaseYear: 2020 },
      { filmSlug: 'gate-solid', title: 'Solid', releaseYear: 2020 },
      { filmSlug: 'gate-anchor', title: 'Anchor', releaseYear: 1990 },
    ]);
    const rows: { filmSlug: string; lbusername: string; rating: number }[] = [];
    for (let i = 1; i <= 2; i++)
      rows.push({ filmSlug: 'gate-fluke', lbusername: `gate_u${i}`, rating: 5.0 });
    for (let i = 1; i <= 6; i++)
      rows.push({ filmSlug: 'gate-solid', lbusername: `gate_u${i}`, rating: 4.5 });
    for (let i = 1; i <= 8; i++)
      rows.push({ filmSlug: 'gate-anchor', lbusername: `gate_u${i}`, rating: 1.0 });
    await db.insert(userFilms).values(rows);
  });

  afterAll(async () => {
    await resetDatabase();
  });

  it('drops a high-average low-sample film for a well-sampled one when the limit binds', async () => {
    const result = await dc.dbGetTopUserFilms({
      orderBy: dc.TopUserFilmsOrder.HighestRated,
      year: 2020,
      minRatings: 2,
      m: 10,
      limit: 1,
    });
    // Naive top-1-by-average would return the 5.0 fluke; the gate prefers the
    // confidence-weighted winner.
    expect(result.data!.map((f) => f.film_slug)).toEqual(['gate-solid']);
  });

  it('presents the selected set by raw average desc, not by the weighted score', async () => {
    const result = await dc.dbGetTopUserFilms({
      orderBy: dc.TopUserFilmsOrder.HighestRated,
      year: 2020,
      minRatings: 2,
      m: 10,
      limit: 25,
    });
    // Both qualify; display order is by raw average → the 5.0 fluke is shown
    // first even though it lost the (hidden) selection tiebreak.
    expect(result.data!.map((f) => f.film_slug)).toEqual([
      'gate-fluke',
      'gate-solid',
    ]);
    expect(result.data![0]!.average_rating).toBeCloseTo(5.0, 2);
    expect(result.data![1]!.average_rating).toBeCloseTo(4.5, 2);
  });
});

// Owns the whole rating population so the extremes are deterministic.
describe('dbGetRatingDeviationExtremes', () => {
  beforeAll(async () => {
    await cleanDatabase();
    await db.insert(users).values([
      { lbusername: 'du1', isDiscord: true },
      { lbusername: 'du2', isDiscord: true },
      { lbusername: 'du3', isDiscord: true },
      { lbusername: 'du4', isDiscord: true },
      { lbusername: 'nd1', isDiscord: false },
    ]);
    await db.insert(films).values([
      { filmSlug: 'diff-over', title: 'Over', lbRating: 3.0, releaseYear: 2020 },
      { filmSlug: 'diff-under', title: 'Under', lbRating: 4.0, releaseYear: 2020 },
      { filmSlug: 'diff-mid', title: 'Mid', lbRating: 3.0, releaseYear: 2020 },
      { filmSlug: 'diff-null', title: 'NoLb', lbRating: null, releaseYear: 2020 },
      { filmSlug: 'diff-lowsample', title: 'Lonely', lbRating: 1.0, releaseYear: 2020 },
      { filmSlug: 'diff-zeros', title: 'Zeros', lbRating: 3.0, releaseYear: 2001 },
      { filmSlug: 'neg-a', title: 'Neg A', lbRating: 4.0, releaseYear: 2011 },
      { filmSlug: 'neg-b', title: 'Neg B', lbRating: 4.5, releaseYear: 2011 },
      { filmSlug: 'tie-a', title: 'Tie A', lbRating: 3.0, releaseYear: 2005 },
      { filmSlug: 'tie-b', title: 'Tie B', lbRating: 3.0, releaseYear: 2005 },
      { filmSlug: 'tie-c', title: 'Tie C', lbRating: 3.0, releaseYear: 2005 },
      { filmSlug: 'tie-d', title: 'Tie D', lbRating: 3.0, releaseYear: 2005 },
    ]);
    const du = ['du1', 'du2', 'du3', 'du4'];
    const rows: { filmSlug: string; lbusername: string; rating: number }[] = [];
    du.forEach((u) => rows.push({ filmSlug: 'diff-over', lbusername: u, rating: 4.0 }));
    rows.push({ filmSlug: 'diff-over', lbusername: 'nd1', rating: 5.0 }); // non-discord, ignored
    du.forEach((u) => rows.push({ filmSlug: 'diff-under', lbusername: u, rating: 2.5 }));
    du.forEach((u) => rows.push({ filmSlug: 'diff-mid', lbusername: u, rating: 3.25 }));
    du.forEach((u) => rows.push({ filmSlug: 'diff-null', lbusername: u, rating: 5.0 }));
    rows.push({ filmSlug: 'diff-lowsample', lbusername: 'du1', rating: 5.0 }); // count 1
    rows.push({ filmSlug: 'diff-zeros', lbusername: 'du1', rating: 4.0 });
    rows.push({ filmSlug: 'diff-zeros', lbusername: 'du2', rating: 4.0 });
    rows.push({ filmSlug: 'diff-zeros', lbusername: 'du3', rating: 0 }); // unrated
    rows.push({ filmSlug: 'diff-zeros', lbusername: 'du4', rating: 0 }); // unrated
    du.forEach((u) => rows.push({ filmSlug: 'neg-a', lbusername: u, rating: 3.5 })); // dev -0.5
    du.forEach((u) => rows.push({ filmSlug: 'neg-b', lbusername: u, rating: 3.0 })); // dev -1.5
    ['tie-a', 'tie-b', 'tie-c', 'tie-d'].forEach((f) =>
      du.forEach((u) => rows.push({ filmSlug: f, lbusername: u, rating: 4.0 })),
    );
    await db.insert(userFilms).values(rows);
  });

  afterAll(async () => {
    await resetDatabase();
  });

  it('returns the most over- and under-performing film with the right sign, discord-scoped', async () => {
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2020,
      minRatings: 2,
    });

    expect(data!.over).toHaveLength(1);
    expect(data!.over[0]).toMatchObject({
      film_slug: 'diff-over',
      lb_rating: 3.0,
    });
    // 4.0, not 4.2 — the non-discord 5.0 rating is excluded.
    expect(data!.over[0]!.average_rating).toBeCloseTo(4.0, 2);
    expect(data!.over[0]!.deviation).toBeCloseTo(1.0, 2);

    expect(data!.under).toHaveLength(1);
    expect(data!.under[0]!.film_slug).toBe('diff-under');
    expect(data!.under[0]!.deviation).toBeCloseTo(-1.5, 2);
  });

  it('excludes films with no Letterboxd rating and films below the minRatings gate', async () => {
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2020,
      minRatings: 2,
    });
    const slugs = [...data!.over, ...data!.under].map((f) => f.film_slug);
    expect(slugs).not.toContain('diff-null'); // lb_rating IS NULL
    expect(slugs).not.toContain('diff-lowsample'); // only 1 rating
  });

  it('lets a low-sample film win once the gate is lowered', async () => {
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2020,
      minRatings: 1,
    });
    expect(data!.over[0]!.film_slug).toBe('diff-lowsample');
    expect(data!.over[0]!.deviation).toBeCloseTo(4.0, 2);
  });

  it('ignores 0-rated (unwatched) rows when averaging', async () => {
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2001,
      minRatings: 2,
    });
    // With the two 0s counted the average would be 2.0 (diff -1.0); excluding
    // them gives 4.0 (diff +1.0).
    expect(data!.over[0]!.film_slug).toBe('diff-zeros');
    expect(data!.over[0]!.average_rating).toBeCloseTo(4.0, 2);
    expect(data!.over[0]!.deviation).toBeCloseTo(1.0, 2);
  });

  it('returns up to 3 films tied at the extreme, capped at 3', async () => {
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2005,
      minRatings: 2,
    });
    expect(data!.over).toHaveLength(3);
    data!.over.forEach((f) => expect(f.deviation).toBeCloseTo(1.0, 2));
  });

  it('leaves the over side empty when no film beat its Letterboxd average', async () => {
    // 2011 holds only under-performers; the sign gate keeps the least-negative
    // film out of `over` rather than surfacing it as an over-performer.
    const { data } = await dc.dbGetRatingDeviationExtremes({
      year: 2011,
      minRatings: 2,
    });
    expect(data!.over).toHaveLength(0);
    expect(data!.under[0]!.film_slug).toBe('neg-b');
    expect(data!.under[0]!.deviation).toBeCloseTo(-1.5, 2);
  });
});

describe('dbGetCompatibilityExtremes — Discord flag', () => {
  const SLUGS = Array.from({ length: 10 }, (_, i) => `ce-f${i}`);

  beforeAll(async () => {
    await cleanDatabase();
    await db.insert(users).values([
      { lbusername: 'ce_me', isDiscord: true },
      { lbusername: 'ce_twin', isDiscord: false },
      { lbusername: 'ce_mirror', isDiscord: true },
    ]);
    const rating = (i: number) => (i % 5) + 1;
    await db.insert(userFilms).values(
      SLUGS.flatMap((filmSlug, i) => [
        { lbusername: 'ce_me', filmSlug, rating: rating(i) },
        { lbusername: 'ce_twin', filmSlug, rating: rating(i) },
        { lbusername: 'ce_mirror', filmSlug, rating: 6 - rating(i) },
      ]),
    );
  });

  afterAll(async () => {
    await resetDatabase();
  });

  it('flags non-Discord matches', async () => {
    const result = await dc.dbGetCompatibilityExtremes('ce_me');

    expect(result.success).toBe(true);
    const byName = new Map(
      result.data!.mostCompatible.map((r) => [r.username, r.isDiscord]),
    );
    expect(byName).toEqual(
      new Map([
        ['ce_twin', false],
        ['ce_mirror', true],
      ]),
    );
  });
});
