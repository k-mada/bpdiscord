import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

import type { Wrapped } from "../../shared/wrapped";
import { ODYSSEY_SLUG, edition2026 } from "../wrapped/editions/2026";
import { daysInYear, heatScale } from "../wrapped/page/kit";
import { renderWrapped } from "../wrapped/page/render";
import { wrappedPaths } from "../scripts/renderWrapped";

const paths = wrappedPaths(2026);
const committed = () => JSON.parse(readFileSync(paths.data, "utf8")) as Wrapped;

describe("renderWrapped", () => {
  it("matches the committed page, so the HTML cannot drift from the JSON", () => {
    expect(renderWrapped(committed()) === readFileSync(paths.page, "utf8")).toBe(true);
  });

  it("fills every slot and renders every slide", () => {
    const html = renderWrapped(committed());
    expect(html).not.toContain("/*@edition-css*/");
    expect(html.match(/<section /g)).toHaveLength(21);
  });

  it("refuses a year with no edition", () => {
    expect(() => renderWrapped({ ...committed(), year: 2027 })).toThrow(/No Wrapped edition for 2027/);
  });

  it("escapes film titles", () => {
    const w = committed();
    w.foty[0]!.title = `Tom & Jerry's <script>`;
    expect(renderWrapped(w)).toContain("Tom &amp; Jerry&#x27;s &lt;script&gt;");
  });

  it("numbers the Odyssey stamps in slide order and marks the last one final", () => {
    const html = renderWrapped(committed());
    expect(html).toContain("ODYSSEY SIGHTING NO. 2");
    expect(html).toContain("Odyssey sighting No.\u00a07 · final");
  });

  it("drops a stamp and renumbers when the Odyssey leaves a list", () => {
    const w = committed();
    w.rewatch.top = w.rewatch.top.map((f) => (f.slug === ODYSSEY_SLUG ? { ...f, slug: "other" } : f));
    const html = renderWrapped(w);
    expect(html).toContain("ODYSSEY SIGHTING NO. 1");
    expect(html).toContain("Odyssey sighting No.\u00a06 · final");
    expect(html).not.toContain("No.\u00a07");
  });

  it("marks the last stamp final when a heat note took the last number", () => {
    const w = committed();
    w.rewatch.top[0]!.slug = "only-here";
    const html = renderWrapped(w, { ...edition2026, sighting: { slug: "only-here", label: "Sighting" }, actorsNote: null });
    expect(html).toContain("Sighting No.\u00a01 · final");
    expect(html).toContain("SIGHTING NO. 2");
  });

  it("drops the heat lead sentence when some day had no logs", () => {
    const w = committed();
    w.heat[0] = { ...w.heat[0]!, logs: 0, members: 0 };
    expect(renderWrapped(w)).not.toContain("logged a film on every single day");
  });

  it("states the thresholds the file says the metrics used", () => {
    const w = committed();
    w.rules = { ...w.rules, rankedMinMembers: 12, lbMinRaters: 20, dayFilmMinLogs: 4, divisive: { minRaters: 11, low: 1.5, high: 4.5 } };
    const html = renderWrapped(w);
    expect(html.match(/Minimum 12 members\./g)).toHaveLength(2);
    expect(html).toContain("By 2 to 11 members");
    expect(html).toContain("rated by 20 or more members");
    expect(html).toContain("with at least 4 logs");
    w.rules.divisive = { minRaters: 11, low: 1, high: 4.5 };
    expect(renderWrapped(w)).toContain("1 star or less, and 4.5 or more");
    expect(html).toContain("rated by 11 or more members, ranked by how evenly they split into two camps: 1.5 stars or less, and 4.5 or more");
  });
});

describe("editions", () => {
  const pageData = (html: string) => JSON.parse(/id="wrapped-data">(.*?)<\/script>/.exec(html)![1]!);

  it("renders another year from an edition alone", () => {
    const html = renderWrapped({ ...committed(), year: 2028 }, { ...edition2026, year: 2028, titles: { ...edition2026.titles, hours: "Hours 2028" } });
    expect(html).toContain("Wrapped 2028</title>");
    expect(html).toContain("Hours 2028</h2>");
    expect(html).toContain("in a year that had 366.");
    expect(pageData(html).year).toBe(2028);
  });

  it("drops the actors note when the file excluded no film", () => {
    const w = committed();
    w.rules = { ...w.rules, actorExcludedSlugs: [] };
    expect(renderWrapped(w)).not.toContain("Not counting The Odyssey");
  });

  it("escapes edition copy and keeps its markup", () => {
    const html = renderWrapped(committed(), { ...edition2026, titles: { ...edition2026.titles, hours: "<b>Hours</b> & more" } });
    expect(html).toContain("&lt;b&gt;Hours&lt;/b&gt; &amp; more</h2>");
    expect(html).toContain('Film of the Year <span class="hdiv">(Hater Division)</span></h2>');
  });

  it("drops every stamp and the actors note when the edition has none", () => {
    const html = renderWrapped(committed(), { ...edition2026, sighting: null, actorsNote: null });
    expect(html).not.toContain('class="sight"');
    expect(html).not.toContain("Not counting The Odyssey");
    expect(pageData(html).heatNotes).toContainEqual(["07-17", "07-19", "Odyssey Premiere Weekend"]);
  });
});

describe("decades", () => {
  it("pools fewer decades on desktop when the first decade is late", () => {
    const w = committed();
    w.rules = { ...w.rules, firstDecade: 2000 };
    w.decades.top = w.decades.top.filter((f) => f.decade >= 2000);
    const html = renderWrapped(w);
    expect(html).toContain('<span style="grid-column:1 / 4"><b>Before 2020</b>');
    expect(html).toContain(`<ol class="decposters" style="--n:${w.decades.top.length}">`);
  });
});

describe("daysInYear", () => {
  it("counts leap years", () => {
    expect([2026, 2028, 1900, 2000].map(daysInYear)).toEqual([365, 366, 365, 366]);
  });
});

describe("heatScale", () => {
  it("cuts members per day at the quintiles, which gives the approved 2026 scale", () => {
    expect(heatScale(committed().heat.map((d) => d.members))).toEqual([
      [0, "≤16", 0],
      [17, "17–18", 1],
      [19, "19–20", 2],
      [21, "21–22", 3],
      [23, "23+", 4],
    ]);
  });

  it("drops repeated and empty cut points and keeps the busiest days on the top colour", () => {
    expect(heatScale([1, 1, 1, 1, 1, 2, 3, 4, 5, 6])).toEqual([
      [0, "≤2", 2],
      [3, "3–4", 3],
      [5, "5+", 4],
    ]);
  });

  it("uses one top step when every day has the same count", () => {
    expect(heatScale([4, 4, 4])).toEqual([[0, "0+", 4]]);
  });

  it("labels a one-number step without a range", () => {
    expect(heatScale([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).map(([, label]) => label)).toEqual(["≤1", "2–3", "4–5", "6–7", "8+"]);
    expect(heatScale([0, 0, 2, 3, 3, 3, 5, 5, 6, 9])[1]).toEqual([2, "2", 1]);
  });
});
