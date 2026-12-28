import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { assertWrapped, type Wrapped } from "../../shared/wrapped";
import { latestEditionYear } from "../wrapped/edition";
import { renderWrapped } from "../wrapped/page/render";

export const wrappedPaths = (year: number) => ({
  data: path.resolve(__dirname, `../../client/data/wrapped${year}.json`),
  page: path.resolve(__dirname, `../../client/public/wrapped-${year}/index.html`),
});

/** Renders the committed JSON into the static page; needs no database. */
export function writeWrappedPage(year: number): string {
  const { data, page } = wrappedPaths(year);
  const wrapped = JSON.parse(readFileSync(data, "utf8")) as Wrapped;
  assertWrapped(wrapped);
  writeFileSync(page, renderWrapped(wrapped));
  return page;
}

export function writeWrappedFiles(wrapped: Wrapped, json: string): string[] {
  const { data, page } = wrappedPaths(wrapped.year);
  const html = renderWrapped(wrapped);
  writeFileSync(data, json);
  writeFileSync(page, html);
  return [data, page];
}

if (require.main === module) {
  try {
    console.log(`Wrote ${writeWrappedPage(process.argv[2] ? Number(process.argv[2]) : latestEditionYear())}`);
  } catch (err) {
    console.error("Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
