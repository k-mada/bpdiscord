import { readFileSync } from "node:fs";
import path from "node:path";
import { Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Wrapped } from "../../../shared/wrapped";
import { editionFor, type Edition } from "../edition";
import { heatScale, scriptJson } from "./kit";
import { SLIDES, Sightings, type SlideContext } from "./slides";

const asset = (name: string) => path.join(__dirname, name);
const text = (name: string) => readFileSync(asset(name), "utf8").replace(/\n$/, "");

const FONTS =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@12..96,75..100,400..800&family=Anybody:wdth,wght@50..150,400..900&family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400&family=Be+Vietnam+Pro:wght@500;600&display=swap";

interface PageProps {
  w: Wrapped;
  slides: ReactNode;
  css: string;
  data: string;
}

function WrappedPage({ w, slides, css, data }: PageProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>{`The Big Picture Discord Wrapped ${w.year}`}</title>
        <link rel="icon" href="/favicon.ico" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href={FONTS} rel="stylesheet" />
        <style dangerouslySetInnerHTML={{ __html: css }} />
      </head>
      <body>
        <nav className="site" aria-label="Site">
          <a href="/">
            <b>The Big Picture Discord</b>
          </a>
          <span>
            <a href="/stats">Stats</a>
          </span>
          <span>
            <a href="/compare">Compare</a>
          </span>
          <span>
            <a href="/mfl">MFL</a>
          </span>
          <span>
            <a href="/events">Events</a>
          </span>
        </nav>
        <div className="progress" aria-hidden="true" />
        <section className="intro" id="wrapped-start">
          <div className="fall" data-loop="" aria-hidden="true" />
          <div className="scrim" />
          <div className="title">
            <h1 className="disp">
              The Big Picture Discord Wrapped <span className="gold">{w.year}</span>
            </h1>
            <p className="quip">Our year in film</p>
          </div>
        </section>
        {slides}
        <section className="outro end" data-reveal="">
          <div className="endframe">
            <img className="endimg" src={`data:image/webp;base64,${readFileSync(asset("end.webp")).toString("base64")}`} alt="" decoding="async" />
            <p className="disp endline">See you at the movies!</p>
          </div>
          <a className="endtop" href="#wrapped-start">
            Back to the beginning <span aria-hidden="true">↑</span>
          </a>
        </section>
        <script type="application/json" id="wrapped-data" dangerouslySetInnerHTML={{ __html: data }} />
        <script dangerouslySetInnerHTML={{ __html: text("wrapped.js") }} />
      </body>
    </html>
  );
}

/** The full static page: every slide rendered from `w` and its year's edition. */
export function renderWrapped(w: Wrapped, edition: Edition = editionFor(w.year)): string {
  const ctx: SlideContext = { edition, sightings: new Sightings(edition.sighting), heatNotes: [] };
  // Slide bodies run here, in page order, so the stamps are numbered and the heat notes collected before the render.
  const slides = SLIDES.map((slide, i) => <Fragment key={i}>{slide({ w, ctx })}</Fragment>);
  const data = scriptJson({
    year: w.year,
    posters: w.intro.posters,
    days: w.heat.map((d) => [d.date.slice(5), d.logs, d.members]),
    heatNotes: ctx.heatNotes,
    heatScale: heatScale(w.heat.map((d) => d.members)),
  });
  const css = text("wrapped.css").split("/*@edition-css*/");
  if (css.length !== 2) throw new Error("wrapped.css: /*@edition-css*/ must appear exactly once");
  const page = <WrappedPage w={w} slides={slides} css={css.join(edition.css)} data={data} />;
  return `<!doctype html>\n${renderToStaticMarkup(page)}\n`;
}
