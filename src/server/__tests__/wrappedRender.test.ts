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

  it("escapes film titles", () => {
    const w = committed();
    w.foty[0]!.title = `Tom & Jerry <script>`;
    expect(renderWrapped(w)).toContain("Tom &amp; Jerry &lt;script&gt;");
  });

  it("refuses to number a sighting stamp when the Odyssey is not in that list", () => {
    const w = committed();
    w.rewatch.top = w.rewatch.top.map((f) => (f.slug === ODYSSEY_SLUG ? { ...f, slug: "other" } : f));
    expect(() => renderWrapped(w)).toThrow(/rewatch\.top: the Odyssey sighting stamp/);
  });

  it("drops the heat lead sentence when some day had no logs", () => {
    const w = committed();
    w.heat[0] = { ...w.heat[0]!, logs: 0, members: 0 };
    expect(renderWrapped(w)).not.toContain("logged a film on every single day");
  });
});
