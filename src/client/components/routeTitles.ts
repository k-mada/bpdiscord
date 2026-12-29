import { matchPath } from "react-router-dom";

export const SITE_NAME = "The Big Picture Discord";

type RouteParams = Record<string, string | undefined>;
type RouteTitle = string | ((params: RouteParams) => string);

// matchPath is exact, so ordering only matters where a literal segment and a
// dynamic one both fit: /events/admin must precede /events/:slug.
const ROUTE_TITLES: Array<[string, RouteTitle]> = [
  ["/", "Home"],
  ["/stats", "Stats"],
  ["/mfl", "Movie Fantasy League"],
  ["/mfl-new", "Movie Fantasy League (new)"],
  ["/mfl-new/member/:playerId", "MFL member"],
  ["/mfl-new/film/:filmSlug", "MFL film"],
  ["/mfl-new/admin", "MFL admin"],
  ["/mfl/movies", "MFL movies"],
  ["/mfl/scoring-reference", "Scoring reference"],
  ["/mfl/admin", "Movie Fantasy League admin"],
  ["/mfl/my-picks", "My MFL picks"],
  ["/mfl/film/:filmSlug", ({ filmSlug }) => `MFL score: ${filmSlug ?? "film"}`],
  ["/mfl/roster/:rosterId", "MFL roster"],
  ["/compare", "Compare users"],
  ["/movie-swap", "Movie Swap"],
  ["/bpd-40-club", "The BPD 40 Club"],
  ["/hater-rankings", "Hater Rankings"],
  ["/oscars-2026", "Oscars 2026"],
  ["/events", "Events"],
  ["/events/admin", "Events admin"],
  ["/events/:slug/my-picks", ({ slug }) => `My picks: ${slug ?? "event"}`],
  ["/events/:slug", ({ slug }) => `Event: ${slug ?? "event"}`],
  ["/actor-graph", "Six Degrees"],
  ["/login", "Log in"],
  ["/signup", "Sign up"],
  ["/forgot-password", "Forgot password"],
  ["/reset-password", "Reset password"],
  ["/dashboard", "Dashboard"],
  ["/dashboard/refresh-films", "Refresh films"],
  ["/admin/users", "User admin"],
  ["/user/:username", ({ username }) => username ?? "User profile"],
  ["/film/:filmSlug", ({ filmSlug }) => filmSlug ?? "Film"],
  ["/fetcher", "Data Fetcher"],
];

export const NOT_FOUND_TITLE = "Page not found";

const matchRoute = (pathname: string) => {
  for (const [pattern, title] of ROUTE_TITLES) {
    const match = matchPath(pattern, pathname);
    if (match) return { pattern, title, params: match.params };
  }
  return null;
};

/** The route name on its own, for announcing. Never includes the site name. */
export const titleForPath = (pathname: string): string => {
  const route = matchRoute(pathname);
  if (!route) return NOT_FOUND_TITLE;
  return typeof route.title === "function" ? route.title(route.params) : route.title;
};

/**
 * The matched route pattern (`/film/:filmSlug`), so metrics group by page, not by URL.
 * Unmatched paths share App.tsx's catch-all, `*`.
 */
export const routePatternForPath = (pathname: string): string =>
  matchRoute(pathname)?.pattern ?? "*";

/** What document.title becomes. The site name trails so tabs stay readable. */
export const documentTitleForPath = (pathname: string): string =>
  `${titleForPath(pathname)} — ${SITE_NAME}`;
