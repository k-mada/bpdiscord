import { readFileSync } from "node:fs";
import path from "node:path";

import type { Wrapped } from "../../../shared/wrapped";
import { editionFor, type Edition } from "../edition";
import { fill, heatScale, scriptJson } from "./kit";
import { SLIDES, Sightings, type SlideContext } from "./slides";

const asset = (name: string) => path.join(__dirname, name);
const text = (name: string) => readFileSync(asset(name), "utf8").replace(/\n$/, "");

/** The full static page: the approved mockup template with every slide rendered from `w` and its year's edition. */
export function renderWrapped(w: Wrapped, edition: Edition = editionFor(w.year)): string {
  const ctx: SlideContext = { edition, sightings: new Sightings(edition.sighting), heatNotes: [] };
  const slides = ctx.sightings.markFinal(SLIDES.map((slide) => slide(w, ctx)).join("\n\n"));
  const template = readFileSync(asset("template.html"), "utf8").split("@@YEAR@@").join(String(w.year));
  return fill(template, {
    "<!--@css-->": text("wrapped.css"),
    "/*@edition-css*/": edition.css,
    "<!--@script-->": text("wrapped.js"),
    "@@END_IMAGE@@": `data:image/webp;base64,${readFileSync(asset("end.webp")).toString("base64")}`,
    "@@DATA@@": scriptJson({
      year: w.year,
      posters: w.intro.posters,
      days: w.heat.map((d) => [d.date.slice(5), d.logs, d.members]),
      heatNotes: ctx.heatNotes,
      heatScale: heatScale(w.heat.map((d) => d.members)),
    }),
    // Last: a title is never scanned for the slots after it. scriptJson escapes "<", so data cannot hold this one.
    "<!--@slides-->": slides,
  });
}
