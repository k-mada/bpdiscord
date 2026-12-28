import type { Wrapped, WrappedRules } from "../../shared/wrapped";

import { edition2026 } from "./editions/2026";

export type SlideId =
  | "hours" | "ratings" | "rewatch" | "heat" | "when" | "days" | "opening" | "decades" | "genres" | "lang"
  | "solo" | "directors" | "actors" | "rate" | "divisive" | "lb" | "hater" | "foty" | "thanks";

/** A title as page HTML, or built from the year's data. */
export type Title = string | ((w: Wrapped) => string);

/** A heatmap callout from one MM-DD to another; "|" in the label starts a second line. */
export interface HeatNote {
  from: string;
  to: string;
  label: string;
  /** Appends the next sighting number as a second line. */
  sighting?: boolean;
}

/**
 * One year's editorial layer: every word on the page that is copy for that year, not data. Strings are
 * trusted page HTML except the thank-you film titles, which are escaped. The slides and the kit stay
 * the same from year to year.
 */
export interface Edition {
  year: number;
  /** Merged over `WRAPPED_RULES` by the generator, so the file records them. */
  rules: Partial<WrappedRules>;
  titles: Record<SlideId, Title>;
  /** Notes beside a busiest day, keyed by MM-DD. */
  dayNotes: Record<string, string>;
  /** A note on a busiest day's top film, keyed by `YYYY-MM-DD|slug`. */
  dayFilmNotes: Record<string, string>;
  heatNotes: HeatNote[];
  /** A running joke: every list that holds this film gets a numbered stamp. */
  sighting: { slug: string; label: string } | null;
  actorsNote: { html: string; sighting: boolean } | null;
  /** Extra page CSS for the year, inlined after the sighting styles. */
  css: string;
  /** The slides that rank only widely watched films, named in the solo slide's note. */
  rankedSlides: string;
  thanks: { pairs: [string, string][]; closing: (w: Wrapped) => string };
}

const EDITIONS = [edition2026];

export const findEdition = (year: number): Edition | undefined => EDITIONS.find((e) => e.year === year);

export const latestEditionYear = (): number => Math.max(...EDITIONS.map((e) => e.year));

export function editionFor(year: number): Edition {
  const edition = findEdition(year);
  if (!edition) throw new Error(`No Wrapped edition for ${year}; add one in src/server/wrapped/editions/`);
  return edition;
}
