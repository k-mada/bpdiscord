import { describe, it, expect } from "vitest";

import { WRAPPED_RULES, WRAPPED_VERSION, assertWrapped, type FilmRef, type Wrapped } from "../../shared/wrapped";

const film = (n: number): FilmRef => ({ slug: `film-${n}`, title: `Film ${n}`, poster: null });
const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
const ranked = (i: number) => ({ ...film(i), members: 10, ratings: [3, 4], avg: 3.5 });

function validWrapped(): Wrapped {
  return {
    version: WRAPPED_VERSION,
    year: 2026,
    dataThrough: "2026-12-23",
    rules: WRAPPED_RULES,
    intro: { posters: times(72, (i) => `/p${i}.jpg`) },
    hours: { hours: 100, members: 3 },
    ratings: { ratings: 10, reviews: 5, logs: 20, reviewers: 2, members: 3 },
    rewatch: { rewatches: 4, logs: 20, top: times(5, (i) => ({ ...film(i), rewatches: 2, members: 1 })) },
    heat: [{ date: "2026-01-01", logs: 3, members: 2 }],
    when: { months: times(12, () => 1), weekdays: times(7, () => 1) },
    days: times(5, (i) => ({ date: `2026-01-0${i + 1}`, members: 2, logs: 3, film: null })),
    opening: times(5, (i) => ({ ...film(i), releaseDate: "2026-07-17", logs: 4 })),
    decades: { logs: [{ decade: 2020, logs: 10 }], oldestYear: 1931, top: [{ ...film(1), decade: 2020, logs: 3 }] },
    genres: {
      logs: 20,
      top: times(10, (i) => ({ genre: `G${i}`, logs: 5, film: film(i) })),
      highest: { genre: "Western", avg: 3.6, logs: 150 },
      lowest: { genre: "Horror", avg: 3.1, logs: 200 },
    },
    lang: {
      logs: 5,
      allLogs: 20,
      films: 3,
      languages: 2,
      top: times(7, (i) => ({ code: `l${i}`, logs: 1, film: { ...film(i), logs: 1 } })),
      other: { languages: 1, logs: 1, film: { ...film(9), logs: 1, code: "pt" } },
    },
    solo: { films: 10, solo: 6, wide: 1, members: 3, membersWithSolo: 3, medianSolo: 2 },
    directors: times(5, (i) => ({
      names: [`Director ${i}`], face: null, logs: 5, films: 2, members: 2, avg: 3.5, topFilm: { ...film(i), logs: 2 },
    })),
    actors: times(8, (i) => ({ rank: i + 1, name: `Actor ${i}`, face: null, logs: 5, films: 2, members: 2, topFilm: { ...film(i), logs: 3 } })),
    rate: { stars: 4, count: 5, ratings: 10, films: 4, topFilm: { ...film(1), count: 2, ratings: 3 } },
    divisive: times(5, (i) => ({ ...film(i), ratings: [1, 5] })),
    lb: {
      films: 6,
      below: 4,
      more: times(3, (i) => ({ ...film(i), members: 15, ours: 4, letterboxd: 3.5 })),
      less: times(3, (i) => ({ ...film(i + 3), members: 15, ours: 3, letterboxd: 4 })),
    },
    hater: times(5, ranked),
    foty: times(5, ranked),
  };
}

describe("assertWrapped", () => {
  it("accepts a complete file", () => {
    expect(() => assertWrapped(validWrapped())).not.toThrow();
  });

  it("rejects NaN anywhere", () => {
    const w = validWrapped();
    w.rate.count = NaN;
    expect(() => assertWrapped(w)).toThrow(/rate\.count/);
  });

  it("rejects a short ranked list", () => {
    const w = validWrapped();
    w.rewatch.top = [];
    expect(() => assertWrapped(w)).toThrow(/rewatch\.top: expected 5, got 0/);
  });

  it("rejects a wrong month count", () => {
    const w = validWrapped();
    w.when.months = [1];
    expect(() => assertWrapped(w)).toThrow(/when\.months: expected 12/);
  });

  it("rejects an empty title", () => {
    const w = validWrapped();
    w.foty[0].title = "";
    expect(() => assertWrapped(w)).toThrow(/foty\[0\]\.title/);
  });

  it("rejects null outside the nullable fields", () => {
    const w = validWrapped();
    w.directors[0]!.avg = null;
    w.rewatch.top[0]!.poster = null;
    expect(() => assertWrapped(w)).not.toThrow();
    (w.decades as { oldestYear: number | null }).oldestYear = null;
    expect(() => assertWrapped(w)).toThrow(/decades\.oldestYear: null/);
  });

  it("rejects a file from another version", () => {
    const w = { ...validWrapped(), version: 1 } as unknown as Wrapped;
    expect(() => assertWrapped(w)).toThrow(/version: expected 2, got 1/);
  });

  it.each([
    [{ rankedMinMembers: 2, divisive: { minRaters: 10, low: 2, high: 4 } }, /rankedMinMembers: must be at least 3/],
    [{ divisive: { minRaters: 10, low: 4, high: 3 } }, /low must be below high/],
    [{ firstDecade: 1925 }, /multiple of 10/],
    [{ divisive: { minRaters: 10, low: 2.25, high: 4 } }, /star values/],
    [{ dayFilmMinLogs: 0 }, /dayFilmMinLogs: must be a whole number/],
    [{ firstDecade: 2020 }, /before the year's decade/],
    [{ actorExcludedSlugs: undefined as unknown as string[] }, /rules\.actorExcludedSlugs: missing/],
    [{ actorExcludedSlugs: [""] }, /actorExcludedSlugs: must be a list/],
  ])("rejects inconsistent rules %o", (patch, message) => {
    const w = validWrapped();
    w.rules = { ...w.rules, ...patch };
    expect(() => assertWrapped(w)).toThrow(message);
  });

  it("rejects rater minimums below the ranked member minimum", () => {
    const w = validWrapped();
    w.rules = { ...w.rules, lbMinRaters: 9 };
    expect(() => assertWrapped(w)).toThrow(/rules: divisive\.minRaters and lbMinRaters/);
  });

  it("rejects too few actors", () => {
    const w = validWrapped();
    w.actors = w.actors.slice(0, 7);
    expect(() => assertWrapped(w)).toThrow(/actors: expected at least 8, got 7/);
  });
});
