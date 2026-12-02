/**
 * Wire-shape tests for the MFL read handlers.
 *
 * The DB layer returns snake_case and getMFLMovies renames film_slug to
 * filmSlug for the client. Nothing tested that rename: dataController.test.ts
 * asserts the snake_case side, api.test.ts asserts a payload it mocked itself,
 * and mflRoutes.test.ts asserts middleware names. Deleting the map broke the
 * /mfl dropdown with the whole suite still green.
 *
 * Run with: yarn test
 */

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mockReqRes } from "./helpers/mockReqRes";

// Hoisted so the controller picks up the stub at import time. Covers the
// response contract only; the queries are dataController.test.ts's job.
vi.mock('../controllers/dataController', () => ({
  dbGetMFLMovies: vi.fn(),
  dbGetMFLLeaderboard: vi.fn(),
  dbGetMFLUserScores: vi.fn(),
  dbGetMFLScoringMetrics: vi.fn(),
  dbGetMflMovieScore: vi.fn(),
  dbUpsertMflMovieScore: vi.fn(),
  dbDeleteMflMovieScore: vi.fn(),
  dbResolveLbusername: vi.fn(),
  dbGetUserRosters: vi.fn(),
  dbGetRosterOwner: vi.fn(),
  dbGetRosterPicks: vi.fn(),
  dbGetRosterView: vi.fn(),
  dbCreateRoster: vi.fn(),
  dbUpdateRoster: vi.fn(),
  dbDeleteRoster: vi.fn(),
}));

import {
  getMFLMovies,
  getMFLLeaderboard,
  getMFLUserScores,
  upsertMflMovieScore,
  listRosters,
  getRosterPicks,
  getRosterView,
  createRoster,
  updateRoster,
  deleteRoster,
} from '../controllers/mflController';
import {
  dbGetMFLMovies,
  dbGetMFLLeaderboard,
  dbGetMFLUserScores,
  dbUpsertMflMovieScore,
  dbResolveLbusername,
  dbGetUserRosters,
  dbGetRosterOwner,
  dbGetRosterPicks,
  dbGetRosterView,
  dbCreateRoster,
  dbUpdateRoster,
  dbDeleteRoster,
} from '../controllers/dataController';



beforeEach(() => {
  vi.resetAllMocks();
});

describe('getMFLMovies', () => {
  it('renames every snake_case column for the client', async () => {
    vi.mocked(dbGetMFLMovies).mockResolvedValue({
      success: true,
      data: [{
        title: 'Zulu Dawn',
        film_slug: 'zulu-dawn',
        release_date: '2026-10-18',
        price: 40,
        total_points: 35,
        points_by_category: { awards: 25, box_office: 10 },
      }],
    } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await getMFLMovies(req, res);

    expect(statusCalls).toEqual([]);
    expect(jsonCalls[0]).toMatchObject({
      data: [
        {
          title: 'Zulu Dawn',
          filmSlug: 'zulu-dawn',
          releaseDate: '2026-10-18',
          price: 40,
          totalPoints: 35,
          pointsByCategory: { awards: 25, box_office: 10 },
        },
      ],
    });
  });

  it('emits no snake_case key the client would miss', async () => {
    vi.mocked(dbGetMFLMovies).mockResolvedValue({
      success: true,
      data: [{
        title: 'Zulu Dawn',
        film_slug: 'zulu-dawn',
        release_date: '2026-10-18',
        price: 40,
        total_points: 35,
        points_by_category: { awards: 25, box_office: 10 },
      }],
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLMovies(req, res);

    const [movie] = (jsonCalls[0] as { data: Record<string, unknown>[] }).data;
    expect(Object.keys(movie).sort()).toEqual([
      'filmSlug',
      'pointsByCategory',
      'price',
      'releaseDate',
      'title',
      'totalPoints',
    ]);
  });

  it('passes a null release date and price through rather than defaulting them', async () => {
    vi.mocked(dbGetMFLMovies).mockResolvedValue({
      success: true,
      data: [
        {
          title: 'Unpriced',
          film_slug: 'unpriced',
          release_date: null,
          price: null,
          total_points: 0,
          points_by_category: {},
        },
      ],
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLMovies(req, res);

    expect(jsonCalls[0]).toMatchObject({
      data: [{ releaseDate: null, price: null, pointsByCategory: {} }],
    });
  });

  it('returns an empty list rather than failing when no season is loaded', async () => {
    vi.mocked(dbGetMFLMovies).mockResolvedValue({
      success: true,
      data: [],
    } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await getMFLMovies(req, res);

    expect(statusCalls).toEqual([]);
    expect(jsonCalls[0]).toMatchObject({ data: [] });
  });

  it('500s when the query fails', async () => {
    vi.mocked(dbGetMFLMovies).mockResolvedValue({
      success: false,
      error: 'boom',
    } as never);

    const { req, res, statusCalls } = mockReqRes();
    await getMFLMovies(req, res);

    expect(statusCalls).toEqual([500]);
  });
});

describe('getMFLLeaderboard', () => {
  type LbTuple = [string, string | null, number, boolean?, number?];
  const rows = (entries: Array<LbTuple>) =>
    entries.map(([lbusername, display_name, total_points, is_official, weekly_points], i) => ({
      roster_id: i + 1,
      name: `${lbusername}'s roster`,
      lbusername,
      display_name,
      is_official: is_official ?? false,
      total_points,
      weekly_points: weekly_points ?? total_points,
      name_order: i + 1,
    }));

  type Entry = Record<string, unknown>;
  type Lists = { official: Entry[]; all: Entry[] };
  type Body = Lists & { cutoffDate: string; weekly: Lists; current: Lists };
  const lists = (jsonCalls: unknown[]) => (jsonCalls[0] as { data: Body }).data;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-12T15:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('cuts the weekly view off at the last Tuesday refresh and returns that date', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({ success: true, data: [] } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    expect(dbGetMFLLeaderboard).toHaveBeenCalledWith('2026-11-10');
    expect(lists(jsonCalls).cutoffDate).toBe('2026-11-10');
  });

  it('ranks the weekly lists by weekly points, independently of current', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: rows([
        ['alpha', 'Alpha', 50, true, 10],
        ['bravo', 'Bravo', 30, false, 20],
        ['charlie', null, 20, true, 20],
      ]),
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    const { weekly, current } = lists(jsonCalls);
    // bravo and charlie tie on 20; name_order keeps bravo first.
    expect(weekly.all.map((r) => [r.lbusername, r.rank, r.totalPoints])).toEqual([
      ['bravo', 1, 20],
      ['charlie', 1, 20],
      ['alpha', 3, 10],
    ]);
    expect(weekly.official.map((r) => [r.lbusername, r.rank])).toEqual([
      ['charlie', 1],
      ['alpha', 2],
    ]);
    expect(current.all.map((r) => [r.lbusername, r.totalPoints])).toEqual([
      ['alpha', 50],
      ['bravo', 30],
      ['charlie', 20],
    ]);
  });

  it('breaks ties on name_order, not the order rows arrive in', async () => {
    const [first, second] = rows([
      ['alpha', 'Alpha', 30],
      ['bravo', 'Bravo', 30],
    ]);
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: [second, first],
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    expect(lists(jsonCalls).current.all.map((r) => r.lbusername)).toEqual(['alpha', 'bravo']);
  });

  it('keeps the top-level official/all lists equal to current', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: rows([
        ['alpha', 'Alpha', 50, true, 0],
        ['bravo', 'Bravo', 30, false, 30],
      ]),
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    const body = lists(jsonCalls);
    expect(body.official).toEqual(body.current.official);
    expect(body.all).toEqual(body.current.all);
  });

  it('assigns competition rank in the all list: ties share a rank, the next skips', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: rows([
        ['alpha', 'Alpha', 50],
        ['bravo', 'Bravo', 30],
        ['charlie', null, 30],
        ['delta', 'Delta', 0],
      ]),
    } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    expect(statusCalls).toEqual([]);
    const { all } = lists(jsonCalls);
    expect(all.map((r) => [r.lbusername, r.rank, r.totalPoints])).toEqual([
      ['alpha', 1, 50],
      ['bravo', 2, 30],
      ['charlie', 2, 30],
      ['delta', 4, 0],
    ]);
  });

  it('ranks the official list among itself, not by all-roster position', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: rows([
        ['alpha', 'Alpha', 50, false],
        ['bravo', 'Bravo', 30, true],
        ['charlie', null, 20, true],
      ]),
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    const { official, all } = lists(jsonCalls);
    // Official excludes alpha and re-ranks bravo/charlie from 1.
    expect(official.map((r) => [r.lbusername, r.rank])).toEqual([
      ['bravo', 1],
      ['charlie', 2],
    ]);
    expect(all.map((r) => r.lbusername)).toEqual(['alpha', 'bravo', 'charlie']);
  });

  it('renames every column and carries a null display name through', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: rows([['charlie', null, 10, true]]),
    } as never);

    const { req, res, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    const { official, all } = lists(jsonCalls);
    const expected = {
      rank: 1,
      rosterId: 1,
      name: "charlie's roster",
      lbusername: 'charlie',
      displayName: null,
      totalPoints: 10,
    };
    expect(all[0]).toEqual(expected);
    expect(official[0]).toEqual(expected);
  });

  it('returns empty lists rather than failing when nobody has picks', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: true,
      data: [],
    } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    expect(statusCalls).toEqual([]);
    expect(jsonCalls[0]).toMatchObject({ data: { official: [], all: [] } });
  });

  it('500s when the query fails', async () => {
    vi.mocked(dbGetMFLLeaderboard).mockResolvedValue({
      success: false,
      error: 'boom',
    } as never);

    const { req, res, statusCalls } = mockReqRes();
    await getMFLLeaderboard(req, res);

    expect(statusCalls).toEqual([500]);
  });
});

describe('getMFLUserScores', () => {
  const row = {
    username: 'alice_lb',
    metric_id: 9001,
    points_awarded: 25,
    category: 'awards',
  };

  it('passes the score rows through unchanged', async () => {
    vi.mocked(dbGetMFLUserScores).mockResolvedValue({
      success: true,
      data: [row],
    } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes({ params: {
      username: 'alice_lb',
    } });
    await getMFLUserScores(req, res);

    expect(statusCalls).toEqual([]);
    expect(jsonCalls[0]).toMatchObject({ data: [row] });
    expect(dbGetMFLUserScores).toHaveBeenCalledWith('alice_lb');
  });

  it('keeps the snake_case score keys the response shape promises', async () => {
    vi.mocked(dbGetMFLUserScores).mockResolvedValue({
      success: true,
      data: [row],
    } as never);

    const { req, res, jsonCalls } = mockReqRes({ params: { username: 'alice_lb' } });
    await getMFLUserScores(req, res);

    const [score] = (jsonCalls[0] as { data: Record<string, unknown>[] }).data;
    expect(Object.keys(score).sort()).toEqual([
      'category',
      'metric_id',
      'points_awarded',
      'username',
    ]);
  });

  it('400s without a username', async () => {
    const { req, res, statusCalls } = mockReqRes({ params: {} });
    await getMFLUserScores(req, res);

    expect(statusCalls).toEqual([400]);
    expect(dbGetMFLUserScores).not.toHaveBeenCalled();
  });

  it('500s when the query fails', async () => {
    vi.mocked(dbGetMFLUserScores).mockResolvedValue({
      success: false,
      error: 'boom',
    } as never);

    const { req, res, statusCalls } = mockReqRes({ params: { username: 'alice_lb' } });
    await getMFLUserScores(req, res);

    expect(statusCalls).toEqual([500]);
  });
});

describe('upsertMflMovieScore', () => {
  const award = { filmSlug: 'zulu-dawn', pointsAwarded: 25, metricId: 9001 };

  it('accepts an award of zero points', async () => {
    vi.mocked(dbUpsertMflMovieScore).mockResolvedValue({ success: true });

    const { req, res, statusCalls } = mockReqRes({
      body: { ...award, pointsAwarded: 0 },
    });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([200]);
    expect(dbUpsertMflMovieScore).toHaveBeenCalledWith(
      'zulu-dawn',
      0,
      9001,
      undefined,
    );
  });

  it('accepts a negative award', async () => {
    vi.mocked(dbUpsertMflMovieScore).mockResolvedValue({ success: true });

    const { req, res, statusCalls } = mockReqRes({
      body: { ...award, pointsAwarded: -10 },
    });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([200]);
  });

  it('passes scoringId through on the update branch', async () => {
    vi.mocked(dbUpsertMflMovieScore).mockResolvedValue({ success: true });

    const { req, res, statusCalls } = mockReqRes({
      body: { ...award, scoringId: 7 },
    });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([200]);
    expect(dbUpsertMflMovieScore).toHaveBeenCalledWith('zulu-dawn', 25, 9001, 7);
  });

  it.each([
    ['a missing film slug', { pointsAwarded: 25, metricId: 9001 }],
    ['a blank film slug', { ...award, filmSlug: '   ' }],
    ['missing points', { filmSlug: 'zulu-dawn', metricId: 9001 }],
    ['fractional points', { ...award, pointsAwarded: 1.5 }],
    ['numeric-string points', { ...award, pointsAwarded: '25' }],
    ['NaN points', { ...award, pointsAwarded: Number.NaN }],
    ['a missing metric id', { filmSlug: 'zulu-dawn', pointsAwarded: 25 }],
    ['a zero metric id', { ...award, metricId: 0 }],
    ['a fractional scoring id', { ...award, scoringId: 1.5 }],
  ])('400s on %s without touching the DB', async (_label, body) => {
    const { req, res, statusCalls } = mockReqRes({ body });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([400]);
    expect(dbUpsertMflMovieScore).not.toHaveBeenCalled();
  });

  it('409s on a duplicate film/metric award and names the conflict', async () => {
    vi.mocked(dbUpsertMflMovieScore).mockResolvedValue({
      success: false,
      conflict: true,
      error: 'Film zulu-dawn already has an award for metric 9001.',
    });

    const { req, res, statusCalls, jsonCalls } = mockReqRes({ body: award });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([409]);
    expect(jsonCalls[0]).toEqual({
      error: 'Film zulu-dawn already has an award for metric 9001.',
    });
  });

  it('500s on any other DB failure', async () => {
    vi.mocked(dbUpsertMflMovieScore).mockResolvedValue({
      success: false,
      error: 'boom',
    });

    const { req, res, statusCalls } = mockReqRes({ body: award });
    await upsertMflMovieScore(req, res);

    expect(statusCalls).toEqual([500]);
  });
});

describe('getRosterView (public)', () => {
  const view = {
    roster_id: 7,
    name: 'My Movie Picks',
    lbusername: 'rooney',
    display_name: 'Rooney',
    total_points: 55,
    weekly_points: 40,
    picks: [
      { film_slug: 'anora', title: 'Anora', release_date: '2026-10-18', price: 40, total_points: 30, weekly_points: 15 },
      { film_slug: 'hamnet', title: 'Hamnet', release_date: null, price: 25, total_points: 25, weekly_points: 25 },
    ],
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-12T15:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the roster with camelCase picks and no auth required', async () => {
    vi.mocked(dbGetRosterView).mockResolvedValue({ success: true, data: view } as never);

    const { req, res, statusCalls, jsonCalls } = mockReqRes({ params: { rosterId: '7' } });
    await getRosterView(req, res);

    expect(statusCalls).toEqual([]);
    expect(dbGetRosterView).toHaveBeenCalledWith(7, '2026-11-10');
    expect(jsonCalls[0]).toMatchObject({
      data: {
        rosterId: 7,
        name: 'My Movie Picks',
        lbusername: 'rooney',
        displayName: 'Rooney',
        cutoffDate: '2026-11-10',
        totalPoints: 55,
        weeklyPoints: 40,
        picks: [
          { filmSlug: 'anora', title: 'Anora', releaseDate: '2026-10-18', price: 40, totalPoints: 30, weeklyPoints: 15 },
          { filmSlug: 'hamnet', title: 'Hamnet', releaseDate: null, price: 25, totalPoints: 25, weeklyPoints: 25 },
        ],
      },
    });
  });

  it('emits exactly the camelCase pick keys the client expects', async () => {
    vi.mocked(dbGetRosterView).mockResolvedValue({ success: true, data: view } as never);

    const { req, res, jsonCalls } = mockReqRes({ params: { rosterId: '7' } });
    await getRosterView(req, res);

    const [pick] = (jsonCalls[0] as { data: { picks: Record<string, unknown>[] } }).data.picks;
    expect(Object.keys(pick).sort()).toEqual([
      'filmSlug',
      'price',
      'releaseDate',
      'title',
      'totalPoints',
      'weeklyPoints',
    ]);
  });

  it('404s when the roster does not exist', async () => {
    vi.mocked(dbGetRosterView).mockResolvedValue({ success: true, data: null } as never);

    const { req, res, statusCalls } = mockReqRes({ params: { rosterId: '999' } });
    await getRosterView(req, res);

    expect(statusCalls).toEqual([404]);
  });

  it('500s when the query fails', async () => {
    vi.mocked(dbGetRosterView).mockResolvedValue({ success: false, error: 'boom' } as never);

    const { req, res, statusCalls } = mockReqRes({ params: { rosterId: '7' } });
    await getRosterView(req, res);

    expect(statusCalls).toEqual([500]);
  });
});

describe('MFL rosters', () => {
  const AUTH = { user: { id: 'auth-uuid' } };

  const linked = () =>
    vi.mocked(dbResolveLbusername).mockResolvedValue({
      success: true,
      data: 'rooney',
    });
  const owns = () =>
    vi.mocked(dbGetRosterOwner).mockResolvedValue({ success: true, data: 'rooney' });

  describe('createRoster', () => {
    const body = { name: 'My Movie Picks', filmSlugs: ['anora', 'hamnet'] };

    it('401s when the request carries no authenticated user', async () => {
      const { req, res, statusCalls } = mockReqRes({ body });
      await createRoster(req, res);

      expect(statusCalls).toEqual([401]);
      expect(dbCreateRoster).not.toHaveBeenCalled();
    });

    // Reachable: signup makes lbusername optional.
    it('409s when the account has no Letterboxd username linked', async () => {
      vi.mocked(dbResolveLbusername).mockResolvedValue({ success: true, data: null });

      const { req, res, statusCalls, jsonCalls } = mockReqRes({ ...AUTH, body });
      await createRoster(req, res);

      expect(statusCalls).toEqual([409]);
      expect(jsonCalls[0]).toMatchObject({ error: expect.stringContaining('admin') });
      expect(dbCreateRoster).not.toHaveBeenCalled();
    });

    it('passes the resolved lbusername, never anything from the request', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({ success: true, data: 5 });

      const { req, res, statusCalls, jsonCalls } = mockReqRes({
        ...AUTH,
        body: { ...body, lbusername: 'someone-else' },
      });
      await createRoster(req, res);

      expect(statusCalls).toEqual([201]);
      expect(jsonCalls[0]).toMatchObject({ data: { rosterId: 5 } });
      expect(dbCreateRoster).toHaveBeenCalledWith('rooney', 'My Movie Picks', ['anora', 'hamnet'], 10, false);
    });

    it('trims the roster name', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({ success: true, data: 1 });

      const { req, res } = mockReqRes({ ...AUTH, body: { ...body, name: '  Padded  ' } });
      await createRoster(req, res);

      expect(dbCreateRoster).toHaveBeenCalledWith('rooney', 'Padded', ['anora', 'hamnet'], 10, false);
    });

    it('forwards isOfficial to the create', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({ success: true, data: 1 });

      const { req, res } = mockReqRes({ ...AUTH, body: { ...body, isOfficial: true } });
      await createRoster(req, res);

      expect(dbCreateRoster).toHaveBeenCalledWith('rooney', 'My Movie Picks', ['anora', 'hamnet'], 10, true);
    });

    it('400s on a non-boolean isOfficial before touching the database', async () => {
      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        body: { ...body, isOfficial: 'yes' },
      });
      await createRoster(req, res);

      expect(statusCalls).toEqual([400]);
      expect(dbResolveLbusername).not.toHaveBeenCalled();
    });

    it('defaults filmSlugs to an empty roster when omitted', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({ success: true, data: 1 });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, body: { name: 'Empty' } });
      await createRoster(req, res);

      expect(statusCalls).toEqual([201]);
      expect(dbCreateRoster).toHaveBeenCalledWith('rooney', 'Empty', [], 10, false);
    });

    it.each([
      ['a missing name', { filmSlugs: ['anora'] }],
      ['a blank name', { name: '   ', filmSlugs: ['anora'] }],
      ['a non-string name', { name: 7, filmSlugs: ['anora'] }],
      ['an over-long name', { name: 'x'.repeat(81), filmSlugs: ['anora'] }],
      ['filmSlugs not an array', { name: 'A', filmSlugs: 'anora' }],
      ['a non-string entry', { name: 'A', filmSlugs: ['anora', 7] }],
      ['a duplicate film', { name: 'A', filmSlugs: ['anora', 'anora'] }],
      ['a payload beyond the integrity cap', {
        name: 'A',
        filmSlugs: Array.from({ length: 21 }, (_, i) => `film-${i}`),
      }],
    ])('400s on %s before touching the database', async (_label, bad) => {
      const { req, res, statusCalls } = mockReqRes({ ...AUTH, body: bad });
      await createRoster(req, res);

      expect(statusCalls).toEqual([400]);
      expect(dbResolveLbusername).not.toHaveBeenCalled();
    });

    it('409s on a duplicate roster name', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({
        success: false,
        conflict: true,
        error: 'You already have a roster with that name.',
      });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, body });
      await createRoster(req, res);

      expect(statusCalls).toEqual([409]);
    });

    it('409s when the per-user roster cap is reached', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({
        success: false,
        limitReached: true,
        error: 'You cannot have more than 10 rosters.',
      });

      const { req, res, statusCalls, jsonCalls } = mockReqRes({ ...AUTH, body });
      await createRoster(req, res);

      expect(statusCalls).toEqual([409]);
      expect(jsonCalls[0]).toMatchObject({ error: expect.stringContaining('10 rosters') });
    });

    it('404s when a slug is not in the catalogue', async () => {
      linked();
      vi.mocked(dbCreateRoster).mockResolvedValue({
        success: false,
        notFound: true,
        error: 'One or more of those films is not in the catalogue.',
      });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, body });
      await createRoster(req, res);

      expect(statusCalls).toEqual([404]);
    });
  });

  describe('updateRoster', () => {
    const params = { rosterId: '3' };

    it('404s a roster the caller does not own, without writing', async () => {
      linked();
      vi.mocked(dbGetRosterOwner).mockResolvedValue({ success: true, data: 'someone-else' });

      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        params,
        body: { filmSlugs: ['anora'] },
      });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([404]);
      expect(dbUpdateRoster).not.toHaveBeenCalled();
    });

    it('404s a roster that does not exist', async () => {
      linked();
      vi.mocked(dbGetRosterOwner).mockResolvedValue({ success: true, data: null });

      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        params,
        body: { filmSlugs: ['anora'] },
      });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([404]);
      expect(dbUpdateRoster).not.toHaveBeenCalled();
    });

    it('replaces picks on an owned roster', async () => {
      linked();
      owns();
      vi.mocked(dbUpdateRoster).mockResolvedValue({ success: true });

      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        params,
        body: { filmSlugs: ['anora', 'hamnet'] },
      });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([]);
      expect(dbUpdateRoster).toHaveBeenCalledWith('rooney', 3, { filmSlugs: ['anora', 'hamnet'] });
    });

    it('renames without touching picks', async () => {
      linked();
      owns();
      vi.mocked(dbUpdateRoster).mockResolvedValue({ success: true });

      const { req, res } = mockReqRes({ ...AUTH, params, body: { name: 'Renamed' } });
      await updateRoster(req, res);

      expect(dbUpdateRoster).toHaveBeenCalledWith('rooney', 3, { name: 'Renamed' });
    });

    it('accepts an empty roster, which clears the picks', async () => {
      linked();
      owns();
      vi.mocked(dbUpdateRoster).mockResolvedValue({ success: true });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params, body: { filmSlugs: [] } });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([]);
      expect(dbUpdateRoster).toHaveBeenCalledWith('rooney', 3, { filmSlugs: [] });
    });

    it('forwards isOfficial alone as a valid change', async () => {
      linked();
      owns();
      vi.mocked(dbUpdateRoster).mockResolvedValue({ success: true });

      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        params,
        body: { isOfficial: true },
      });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([]);
      expect(dbUpdateRoster).toHaveBeenCalledWith('rooney', 3, { isOfficial: true });
    });

    it('400s on a non-boolean isOfficial', async () => {
      linked();
      owns();

      const { req, res, statusCalls } = mockReqRes({
        ...AUTH,
        params,
        body: { isOfficial: 1 },
      });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([400]);
      expect(dbUpdateRoster).not.toHaveBeenCalled();
    });

    it('400s when nothing is provided to change', async () => {
      linked();
      owns();

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params, body: {} });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([400]);
      expect(dbUpdateRoster).not.toHaveBeenCalled();
    });

    it('409s on a duplicate roster name', async () => {
      linked();
      owns();
      vi.mocked(dbUpdateRoster).mockResolvedValue({
        success: false,
        conflict: true,
        error: 'You already have a roster with that name.',
      });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params, body: { name: 'Dup' } });
      await updateRoster(req, res);

      expect(statusCalls).toEqual([409]);
    });
  });

  describe('deleteRoster', () => {
    it('404s a roster the caller does not own, without deleting', async () => {
      linked();
      vi.mocked(dbGetRosterOwner).mockResolvedValue({ success: true, data: 'someone-else' });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params: { rosterId: '3' } });
      await deleteRoster(req, res);

      expect(statusCalls).toEqual([404]);
      expect(dbDeleteRoster).not.toHaveBeenCalled();
    });

    it('deletes an owned roster', async () => {
      linked();
      owns();
      vi.mocked(dbDeleteRoster).mockResolvedValue({ success: true });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params: { rosterId: '3' } });
      await deleteRoster(req, res);

      expect(statusCalls).toEqual([]);
      expect(dbDeleteRoster).toHaveBeenCalledWith(3);
    });
  });

  describe('listRosters', () => {
    it('returns camelCase rosters for the caller', async () => {
      linked();
      vi.mocked(dbGetUserRosters).mockResolvedValue({
        success: true,
        data: [
          { roster_id: 1, name: 'A', is_official: true },
          { roster_id: 2, name: 'B', is_official: false },
        ],
      });

      const { req, res, jsonCalls } = mockReqRes(AUTH);
      await listRosters(req, res);

      expect(jsonCalls[0]).toMatchObject({
        data: [
          { rosterId: 1, name: 'A', isOfficial: true },
          { rosterId: 2, name: 'B', isOfficial: false },
        ],
      });
      expect(dbGetUserRosters).toHaveBeenCalledWith('rooney');
    });
  });

  describe('getRosterPicks', () => {
    it('404s a roster the caller does not own', async () => {
      linked();
      vi.mocked(dbGetRosterOwner).mockResolvedValue({ success: true, data: 'someone-else' });

      const { req, res, statusCalls } = mockReqRes({ ...AUTH, params: { rosterId: '3' } });
      await getRosterPicks(req, res);

      expect(statusCalls).toEqual([404]);
      expect(dbGetRosterPicks).not.toHaveBeenCalled();
    });

    it('returns camelCase picks for an owned roster', async () => {
      linked();
      owns();
      vi.mocked(dbGetRosterPicks).mockResolvedValue({
        success: true,
        data: [
          { film_slug: 'anora', title: 'Anora', release_date: '2026-10-18', price: 40 },
        ],
      });

      const { req, res, jsonCalls } = mockReqRes({ ...AUTH, params: { rosterId: '3' } });
      await getRosterPicks(req, res);

      const picks = (jsonCalls[0] as { data: Record<string, unknown>[] }).data;
      expect(Object.keys(picks[0]!).sort()).toEqual([
        'filmSlug',
        'price',
        'releaseDate',
        'title',
      ]);
      expect(dbGetRosterPicks).toHaveBeenCalledWith(3);
    });
  });
});
