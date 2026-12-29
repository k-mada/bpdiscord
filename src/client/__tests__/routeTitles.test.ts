import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NOT_FOUND_TITLE,
  SITE_NAME,
  documentTitleForPath,
  routePatternForPath,
  titleForPath,
} from "../components/routeTitles";

describe("titleForPath", () => {
  it.each([
    ["/", "Home"],
    ["/stats", "Stats"],
    ["/mfl", "Movie Fantasy League"],
    ["/mfl/scoring-reference", "Scoring reference"],
    ["/mfl/my-picks", "My MFL picks"],
    ["/compare", "Compare users"],
    ["/hater-rankings", "Hater Rankings"],
    ["/actor-graph", "Six Degrees"],
    ["/dashboard/refresh-films", "Refresh films"],
  ])("names the static route %s", (pathname, expected) => {
    expect(titleForPath(pathname)).toBe(expected);
  });

  // Four routes would otherwise share one indistinguishable title.
  it.each([
    ["/user/kevin", "kevin"],
    ["/film/anatomy-of-a-fall", "anatomy-of-a-fall"],
    ["/events/oscars-2027", "Event: oscars-2027"],
    ["/events/oscars-2027/my-picks", "My picks: oscars-2027"],
    ["/mfl/film/anora", "MFL score: anora"],
  ])("resolves the parameter in %s", (pathname, expected) => {
    expect(titleForPath(pathname)).toBe(expected);
  });

  // The one ordering constraint in the table: both patterns match exactly.
  it("prefers the literal segment over the dynamic one", () => {
    expect(titleForPath("/events/admin")).toBe("Events admin");
  });

  it.each(["/nope", "/events/a/b/c", "/user"])(
    "falls back for the unmatched %s",
    (pathname) => {
      expect(titleForPath(pathname)).toBe(NOT_FOUND_TITLE);
    },
  );

  it("does not treat a prefix as a match", () => {
    expect(titleForPath("/statistics")).toBe(NOT_FOUND_TITLE);
  });
});

describe("routePatternForPath", () => {
  it.each([
    ["/", "/"],
    ["/film/anatomy-of-a-fall", "/film/:filmSlug"],
    ["/user/kevin", "/user/:username"],
    ["/events/admin", "/events/admin"],
    ["/events/oscars-2027/my-picks", "/events/:slug/my-picks"],
  ])("groups %s under %s", (pathname, expected) => {
    expect(routePatternForPath(pathname)).toBe(expected);
  });

  // Speed Insights never loads on a null route, so unmatched paths share the catch-all.
  it("groups an unmatched path under the catch-all", () => {
    expect(routePatternForPath("/nope")).toBe("*");
  });

  const appSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../App.tsx"), "utf8");
  const appRoutePaths = [...appSource.matchAll(/\bpath="([^"]+)"/g)].flatMap(([, path]) =>
    path && path !== "*" ? [path] : [],
  );

  it("reads every route path in App.tsx as a string literal", () => {
    expect(appRoutePaths.length).toBeGreaterThan(20);
    expect(appSource).not.toMatch(/\bpath=(?!")/);
  });

  it.each(appRoutePaths)("has an entry for the App.tsx route %s", (path) => {
    expect(routePatternForPath(path)).toBe(path);
  });
});

describe("documentTitleForPath", () => {
  it("trails the site name so tabs stay readable", () => {
    expect(documentTitleForPath("/compare")).toBe(
      `Compare users — ${SITE_NAME}`,
    );
  });
});
