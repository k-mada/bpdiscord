import type { FilmRef } from "../../../shared/wrapped";
import { escapeHtml as esc } from "../../embeds/renderMetaHtml";

export { esc };

const IMG = "https://image.tmdb.org/t/p/";
export const STAR = "M12 1.6l3.1 6.9 7.5.8-5.6 5 1.6 7.4L12 18l-6.6 3.7 1.6-7.4-5.6-5 7.5-.8z";
export const STAR_VALUES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Fixed names so the committed page cannot change with the Node version's ICU data.
export const LANGUAGE_NAMES: Record<string, string> = {
  ar: "Arabic", cs: "Czech", da: "Danish", de: "German", el: "Greek", es: "Spanish", fa: "Persian", fi: "Finnish",
  fr: "French", he: "Hebrew", hi: "Hindi", hu: "Hungarian", it: "Italian", ja: "Japanese", ko: "Korean", nl: "Dutch",
  no: "Norwegian", pl: "Polish", pt: "Portuguese", ro: "Romanian", ru: "Russian", sv: "Swedish", th: "Thai",
  tr: "Turkish", uk: "Ukrainian", zh: "Chinese",
};

export const num = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const pct = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) : 0);
export const starLabel = (v: number): string => (v === 0.5 ? "½" : String(v).replace(".5", "½"));

export function utcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
export const weekday = (iso: string): string => WEEKDAYS[(utcDate(iso).getUTCDay() + 6) % 7]!;
export const daysInYear = (year: number): number => (new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29 ? 366 : 365);
export const monthDay = (iso: string, long = false): string => {
  const d = utcDate(iso);
  const month = MONTHS[d.getUTCMonth()]!;
  return `${long ? month : month.slice(0, 3)} ${d.getUTCDate()}`;
};

export function image(src: string | null, size: string, w: number, h: number, cls: string): string {
  if (!src) return `<span class="${cls} noimg" aria-hidden="true"></span>`;
  return `<img class="${cls}" src="${IMG}${size}${esc(src)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">`;
}
const POSTER_SIZES: Record<string, [number, number]> = { w154: [154, 231], w185: [185, 278], w342: [342, 513], w500: [500, 750] };
export const poster = (f: FilmRef, size: "w154" | "w185" | "w342" | "w500"): string => {
  const [w, h] = POSTER_SIZES[size]!;
  return image(f.poster, size, w, h, "poster");
};

const HEAT_COLOURS = 5;
type HeatStep = [min: number, label: string, colour: number];

/**
 * Heatmap colour steps cut at the quintiles of members per day. Days on a cut value go to the higher
 * step, so ties merge steps and can make them uneven; the busiest step always takes the top colour.
 */
export function heatScale(members: number[]): HeatStep[] {
  const sorted = [...members].sort((a, b) => a - b);
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.floor(q * sorted.length)]!);
  const bins = cuts.filter((c, i) => c > sorted[0]! && (i === 0 || c > cuts[i - 1]!));
  const mins = [0, ...bins];
  const first = HEAT_COLOURS - mins.length;
  const span = (lo: number, hi: number) => (lo === hi ? `${lo}` : `${lo}–${hi}`);
  return mins.map((min, i) => {
    const next = mins[i + 1];
    const label = next === undefined ? `${min}+` : i === 0 ? `≤${next - 1}` : span(min, next - 1);
    return [min, label, first + i];
  });
}

export const R_IN = 60;
export const R_OUT = 185;
const pt = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
export function wedge(a: number, b: number): string {
  const large = b - a > Math.PI ? 1 : 0;
  return `M${pt(R_IN, a)} L${pt(R_OUT, a)} A${R_OUT},${R_OUT} 0 ${large} 1 ${pt(R_OUT, b)} L${pt(R_IN, b)} A${R_IN},${R_IN} 0 ${large} 0 ${pt(R_IN, a)} Z`;
}

export function dots(ratings: number[], size: "lg" | "sm", low: number, high: number): string {
  const counts = STAR_VALUES.map((v) => ratings.filter((r) => r === v).length);
  let k = 0;
  const cols = STAR_VALUES.map((v, i) => {
    const n = counts[i]!;
    const mid = v > low && v < high ? ' class="mid"' : "";
    const html = Array.from({ length: n }, (_, j) => `<i${mid} style="--d:${k + j}"></i>`).join("");
    k += n;
    return `<span class="c">${html}</span>`;
  }).join("");
  const desc = STAR_VALUES.flatMap((v, i) => (counts[i] ? [`${counts[i]} at ${starLabel(v)}`] : [])).join(", ");
  return `<div class="dots ${size}" role="img" aria-label="Ratings: ${desc}">${cols}</div>`;
}

export function starRow(v: number, k: number): string {
  const svgs = Array.from({ length: 5 }, (_, s) => {
    const fill = v >= s + 1 ? `<path d="${STAR}"/>` : v > s ? `<path d="${STAR}" clip-path="url(#hhalf)"/>` : "";
    return `<svg viewBox="0 0 24 24"><path class="o" d="${STAR}"/>${fill}</svg>`;
  }).join("");
  return `<li style="--k:${k}"><span class="sr-only">${starLabel(v)} stars</span><span class="srow" aria-hidden="true">${svgs}</span></li>`;
}

/** Replaces each slot exactly once; a function replacer keeps `$` in titles literal. */
export function fill(template: string, slots: Record<string, string>): string {
  return Object.entries(slots).reduce((html, [slot, value]) => {
    if (html.split(slot).length !== 2) throw new Error(`template: slot ${slot} must appear exactly once`);
    return html.replace(slot, () => value);
  }, template);
}

// Inline <script> JSON: "<" escaped so a value can never close the script block.
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
