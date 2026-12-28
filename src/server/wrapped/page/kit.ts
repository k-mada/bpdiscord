export const IMG = "https://image.tmdb.org/t/p/";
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
export const monthName = (iso: string, long = false): string => {
  const month = MONTHS[utcDate(iso).getUTCMonth()]!;
  return long ? month : month.slice(0, 3);
};
export const monthDay = (iso: string, long = false): string => `${monthName(iso, long)} ${utcDate(iso).getUTCDate()}`;
/** A bar's length as a CSS percentage of the longest bar. */
export const barWidth = (value: number, max: number): string => `${((value / max) * 100).toFixed(1)}%`;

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

// Inline <script> JSON: "<" escaped so a value can never close the script block.
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
