---
description: How the Wrapped page is generated and rendered. Read before changing anything under src/server/wrapped or the Wrapped scripts, data file or page.
globs: src/server/wrapped/**,src/server/scripts/*Wrapped*,src/shared/wrapped.ts,src/client/data/wrapped*.json,src/client/public/wrapped-*/**
---

# Wrapped

`/wrapped-2026` reads a committed static file, not the API.

## Generate (`yarn wrapped:generate --year 2026`)

- Runs every metric (`src/server/wrapped/`) in one READ ONLY transaction against whatever `DATABASE_URL` points at.
- Fills director photos from TMDB: directors are not in `ag_actors`.
- Checks the shape (`assertWrapped`, `src/shared/wrapped.ts`) and records the thresholds it applied in the file's `rules`: `WRAPPED_RULES`, with the edition's `rules` merged over them.
- Writes `src/client/data/wrapped2026.json` with sorted keys, so a rerun on unchanged data gives an empty diff.
- Group numbers only: no member names or lbusernames in the file.
- Opening weekends take the US opening from `ag_films` (the earlier of the limited and wide date, else digital), never from `MFLFilms`.

## Render (`yarn wrapped:render` redoes only this step)

- React components rendered once to static HTML (`renderToStaticMarkup`); the browser gets no React. `src/server/wrapped/page/render.tsx` renders the shell and `page/slides.tsx` (shared pieces in `parts.tsx`, the reel art in `Reel.tsx`, the focusable month chart in `MonthColumns.tsx`), inlines `wrapped.css`, `wrapped.js` and `end.webp` from the same folder, and writes `src/client/public/wrapped-2026/index.html`.
- `renderWrapped` calls each slide body once, in page order, before the single render. That numbers the sighting stamps and collects the heatmap notes, and a stamp knows it is the last when it renders. So call `ctx.sightings` from a slide's own body, never from a child component. A list that no longer holds the sighting film loses its stamp and the rest renumber.
- Page copy that states a threshold reads it from `w.rules`, never a literal. The heatmap colour bins are the quintiles of members per day.
- Wrapped keeps its own palette in `wrapped.css`, separate from the site's `letterboxd-*` tokens.
- `wrapped.js` reads its data from the `#wrapped-data` JSON element, so it is plain JS that ESLint checks.
- Edit the components or renderer, never the output: `wrappedRender.test.ts` fails when the committed page and JSON disagree.

## Editions

- Every word of copy for one year (slide titles, day and heatmap notes, the thank-you films, the Odyssey sightings, the actor exclusion) is an edition, `src/server/wrapped/editions/<year>.tsx`, registered in `wrapped/edition.ts`. Markup in copy is JSX, so every string is escaped.
- The slides, parts and `page/kit.ts` stay year-neutral: a new year is a new edition, not a fork.
- The sighting stamps are hidden for now by the 2026 edition's `css`; empty it to show them.

## Routing

- A new year's route needs adding by hand in `vercel.json`, `WRAPPED_PATH` in `src/client/vite.config.js` and `embeds/wrappedEmbed.ts`.
- `vercel.json` routes `/wrapped-2026` to the file after the bot route, so Discord still gets the embed card.
- Vite serves `public/` files only by exact path, so a plugin in `src/client/vite.config.js` rewrites the same paths in dev and preview.
