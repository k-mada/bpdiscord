import type { Edition } from "../edition";
import { num } from "../page/kit";

export const ODYSSEY_SLUG = "the-odyssey-2026";

export const edition2026: Edition = {
  year: 2026,
  rules: { actorExcludedSlugs: [ODYSSEY_SLUG] },
  titles: {
    hours: "The Hours",
    ratings: "Rate Expectations",
    rewatch: "Live, Watch, Repeat",
    heat: "You Can Watch Everything",
    when: "Saturday Night Fever",
    days: "One of Them Days",
    opening: "The Debut",
    decades: "Once Upon a Time… in Hollywood",
    genres: "Everything Everywhere All at Once",
    lang: (w) => `Around the World in ${num(w.lang.films)} Films`,
    solo: "Solo: A Big Picture Story",
    directors: "Absolute Cinema",
    actors: "The Usual Suspects",
    rate: "Rating of the Year",
    divisive: "Rater vs. Rater",
    lb: "The People vs. Letterboxd",
    hater: (
      <>
        Film of the Year <span className="hdiv">(Hater Division)</span>
      </>
    ),
    foty: "Film of the Year",
    thanks: "Thank you for being a part of the Big Picture Discord server this year!",
  },
  dayNotes: {
    "01-01": "New Year’s Day",
    "01-03": "First Saturday of the year",
    "02-14": "Valentine’s Day",
    "07-04": "Independence Day",
    "07-18": "Odyssey opening weekend",
    "10-31": "Halloween",
    "11-26": "Thanksgiving",
    "12-25": "Christmas Day",
  },
  dayFilmNotes: {
    "2026-02-14|wuthering-heights-2026": "on its opening weekend",
  },
  heatNotes: [
    { from: "01-01", to: "01-01", label: "New Year’s Day" },
    { from: "02-14", to: "02-14", label: "Valentine’s Day" },
    { from: "07-17", to: "07-19", label: "Odyssey Premiere Weekend", sighting: true },
    { from: "10-31", to: "10-31", label: "Halloween" },
    { from: "12-18", to: "12-20", label: "Dunesday Weekend" },
  ],
  sighting: { slug: ODYSSEY_SLUG, label: "Odyssey sighting" },
  actorsNote: { text: "Not counting The Odyssey, which would have put its whole cast in the top six.", sighting: true },
  // The stamps are hidden for now; drop this rule to show them.
  css: ".sight, #hsvg .sight-t { display: none; }",
  rankedSlides: "Film of the Year, the Hater Division, Rater vs. Rater and The People vs. Letterboxd",
  thanks: {
    pairs: [
      ["The Odyssey", "Verity"],
      ["Disclosure Day", "Spider-Man: Brand New Day"],
      ["Wicker", "Wildwood"],
      ["Maddie’s Secret", "You Can See Everything"],
    ],
    closing: (w) =>
      `We laughed, we cried, we hated, we loved. Our ${num(w.hours.hours)} hours were not watched in vain because the real logs were the friends we made along the way.`,
  },
};
