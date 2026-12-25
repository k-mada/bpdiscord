import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

import { ODYSSEY_SLUG, type Wrapped } from "../../shared/wrapped";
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
    expect(html).not.toMatch(/@@|<!--@|\{\{/);
    expect(html.match(/<section /g)).toHaveLength(21);
  });

  it("keeps $ patterns in titles literal", () => {
    const w = committed();
    w.foty[0]!.title = "Ca$$h $& Money $'";
    expect(renderWrapped(w)).toContain("Ca$$h $&amp; Money $&#39;");
  });

  it("refuses a year the template was not written for", () => {
    expect(() => renderWrapped({ ...committed(), year: 2027 })).toThrow(/template is for 2026/);
  });

  it("escapes film titles", () => {
    const w = committed();
    w.foty[0]!.title = `Tom & Jerry <script>`;
    expect(renderWrapped(w)).toContain("Tom &amp; Jerry &lt;script&gt;");
  });

  it("numbers the Odyssey stamps in slide order and marks the last one final", () => {
    const html = renderWrapped(committed());
    expect(html).toContain("ODYSSEY SIGHTING NO. 2");
    expect(html).toContain("Odyssey sighting No.&nbsp;7 · final");
  });

  it("drops a stamp and renumbers when the Odyssey leaves a list", () => {
    const w = committed();
    w.rewatch.top = w.rewatch.top.map((f) => (f.slug === ODYSSEY_SLUG ? { ...f, slug: "other" } : f));
    const html = renderWrapped(w);
    expect(html).toContain("ODYSSEY SIGHTING NO. 1");
    expect(html).toContain("Odyssey sighting No.&nbsp;6 · final");
    expect(html).not.toContain("No.&nbsp;7");
  });

  it("drops the heat lead sentence when some day had no logs", () => {
    const w = committed();
    w.heat[0] = { ...w.heat[0]!, logs: 0, members: 0 };
    expect(renderWrapped(w)).not.toContain("logged a film on every single day");
  });
});
