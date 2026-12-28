import { readFileSync } from "node:fs";
import path from "node:path";

import { ODYSSEY_SLUG, type FilmRef, type Wrapped } from "../../../shared/wrapped";
import { escapeHtml as esc } from "../../embeds/renderMetaHtml";

const asset = (name: string) => path.join(__dirname, name);
const TEMPLATE = asset("template.html");
const REEL = asset("reel.svg");
const IMG = "https://image.tmdb.org/t/p/";
const STAR = "M12 1.6l3.1 6.9 7.5.8-5.6 5 1.6 7.4L12 18l-6.6 3.7 1.6-7.4-5.6-5 7.5-.8z";
const STAR_VALUES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** 2026 editorial copy: notes beside a busiest day, keyed by MM-DD. */
const DAY_NOTES: Record<string, string> = {
  "01-01": "New Year’s Day",
  "01-03": "First Saturday of the year",
  "02-14": "Valentine’s Day",
  "07-04": "Independence Day",
  "07-18": "Odyssey opening weekend",
  "10-31": "Halloween",
  "11-26": "Thanksgiving",
  "12-25": "Christmas Day",
};
/** 2026 editorial copy: a note on a day's top film, keyed by `date|slug`. */
const DAY_FILM_NOTES: Record<string, string> = {
  "2026-02-14|wuthering-heights-2026": "on its opening weekend",
};
// Fixed names so the committed page cannot change with the Node version's ICU data.
const LANGUAGE_NAMES: Record<string, string> = {
  ar: "Arabic", cs: "Czech", da: "Danish", de: "German", el: "Greek", es: "Spanish", fa: "Persian", fi: "Finnish",
  fr: "French", he: "Hebrew", hi: "Hindi", hu: "Hungarian", it: "Italian", ja: "Japanese", ko: "Korean", nl: "Dutch",
  no: "Norwegian", pl: "Polish", pt: "Portuguese", ro: "Romanian", ru: "Russian", sv: "Swedish", th: "Thai",
  tr: "Turkish", uk: "Ukrainian", zh: "Chinese",
};
/** 2026 editorial copy: calendar callouts as `[from MM-DD, to MM-DD, label]`; "|" starts a second line. */
const HEAT_NOTES: [string, string, string][] = [
  ["01-01", "01-01", "New Year’s Day"],
  ["02-14", "02-14", "Valentine’s Day"],
  ["07-17", "07-19", "Odyssey Premiere Weekend|ODYSSEY SIGHTING NO. @@HEAT_STAMP@@"],
  ["10-31", "10-31", "Halloween"],
  ["12-18", "12-20", "Dunesday Weekend"],
];
const THANKS_PAIRS: [string, string][] = [
  ["The Odyssey", "Verity"],
  ["Disclosure Day", "Spider-Man: Brand New Day"],
  ["Wicker", "Wildwood"],
  ["Maddie’s Secret", "You Can See Everything"],
];

const num = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const pct = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) : 0);
const starLabel = (v: number): string => (v === 0.5 ? "½" : String(v).replace(".5", "½"));

function utcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
const weekday = (iso: string): string => WEEKDAYS[(utcDate(iso).getUTCDay() + 6) % 7]!;
const monthDay = (iso: string, long = false): string => {
  const d = utcDate(iso);
  const month = MONTHS[d.getUTCMonth()]!;
  return `${long ? month : month.slice(0, 3)} ${d.getUTCDate()}`;
};

function image(src: string | null, size: string, w: number, h: number, cls: string): string {
  if (!src) return `<span class="${cls} noimg" aria-hidden="true"></span>`;
  return `<img class="${cls}" src="${IMG}${size}${esc(src)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">`;
}
const POSTER_SIZES: Record<string, [number, number]> = { w154: [154, 231], w185: [185, 278], w342: [342, 513], w500: [500, 750] };
const poster = (f: FilmRef, size: "w154" | "w185" | "w342" | "w500"): string => {
  const [w, h] = POSTER_SIZES[size]!;
  return image(f.poster, size, w, h, "poster");
};

/** Numbers the Odyssey sighting stamps in slide order; a list without the Odyssey gets none. */
class Stamps {
  count = 0;
  heat = 0;
  next(): string {
    this.count += 1;
    return `<span class="sight">Odyssey sighting No.&nbsp;${this.count}</span>`;
  }
  at(slug: string): string {
    return slug === ODYSSEY_SLUG ? this.next() : "";
  }
}

function hours(w: Wrapped): string {
  const { hours: h, members } = w.hours;
  return `<section class="hours" data-reveal>
  <h2 class="disp heading"><span class="kicker">Hours watched</span>The Hours</h2>
  <div class="split">
    <div class="disp figure-xl count" data-to="${h}"></div>
    <div class="after">
      <p class="sub">${num(Math.round(h / 24))} days of film, in a year that had 365. About ${num(Math.round(h / members))} hours per member.</p>
    </div>
  </div>
</section>`;
}

function ratings(w: Wrapped): string {
  const r = w.ratings;
  const share = pct(r.reviews, r.logs);
  return `<section class="ratings" data-reveal>
  <h2 class="disp heading">Rate Expectations</h2>
  <div class="split">
    <div>
      <h3 class="kicker">Films Rated</h3>
      <div class="disp figure count" data-to="${r.ratings}"></div>
      <p class="sub after">Star ratings, one per member per film.</p>
    </div>
    <div>
      <h3 class="kicker">Reviews Written</h3>
      <div class="disp figure count" data-to="${r.reviews}"></div>
      <div class="waffle" role="img" aria-label="${share} of every 100 logs had a review" data-on="${share}"></div>
      <p class="sub after">${share} of every 100 logs came with a review. ${r.reviewers} of ${r.members} members wrote at least one.</p>
    </div>
  </div>
</section>`;
}

function rewatch(w: Wrapped, stamps: Stamps): string {
  const r = w.rewatch;
  const items = r.top
    .map(
      (f, k) =>
        `<li style="--i:${k}">${poster(f, "w342")}<span class="cap"><b class="rwt">${esc(f.title)}</b> <span>${num(f.rewatches)} rewatches</span> <span>by ${f.members} members</span>${stamps.at(f.slug)}</span></li>`,
    )
    .join("");
  return `<section class="rewatch" data-reveal>
  <div class="split">
    <div>
      <h2 class="disp heading"><span class="kicker">Rewatches</span>Live, Watch, Repeat</h2>
      <div class="disp figure count" data-to="${r.rewatches}"></div>
      <div class="after">
        <p class="sub">1 in ${Math.round(r.logs / r.rewatches)} logs was a film someone had already seen.</p>
      </div>
    </div>
    <div>
      <h3 class="label">Most rewatched</h3>
      <ol class="posters">${items}</ol>
    </div>
  </div>
</section>`;
}

function heat(w: Wrapped, stamps: Stamps): string {
  stamps.next();
  stamps.heat = stamps.count;
  const min = Math.min(...w.heat.map((d) => d.members));
  const top = w.heat.reduce((a, b) => (b.members > a.members ? b : a));
  const lead = min > 0 ? `At least ${min} of us logged a film on every single day. ` : "";
  return `<section class="heat" id="heat" data-reveal>
  <div>
    <h2 class="disp heading"><span class="kicker">Every day of ${w.year}</span>You Can Watch Everything</h2>
    <p class="sub">${lead}Each square is one day; brighter means more members logged that day.</p>
  </div>
  <svg id="hsvg" role="img" aria-label="Calendar heatmap of members who logged a film each day of ${w.year}. Busiest: ${weekday(top.date)}, ${monthDay(top.date, true)}, ${top.members} members."></svg>
  <div class="legend" id="legend" aria-hidden="true"></div>
</section>
<div class="tip" id="htip" role="tooltip" hidden></div>`;
}

const HEAT_COLOURS = 5;
type HeatStep = [min: number, label: string, colour: number];

/**
 * Heatmap colour steps cut at the quintiles of members per day, so each colour covers about a fifth of
 * the year. Ties merge steps; the busiest step always takes the top colour.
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

function when(w: Wrapped): string {
  const { months, weekdays } = w.when;
  const through = utcDate(w.dataThrough);
  const daysIn = (m: number) =>
    m === through.getUTCMonth() ? through.getUTCDate() : new Date(Date.UTC(w.year, m + 1, 0)).getUTCDate();
  const maxM = Math.max(...months);
  const topM = months.indexOf(maxM);
  const cols = months
    .map((v, i) => {
      const name = MONTHS[i]!;
      return `<li${i === topM ? ' class="top"' : ""} style="--i:${i};--h:${((v / maxM) * 100).toFixed(1)}%" tabindex="0"><span class="sr-only">${name}: ${num(v)} logs</span><span class="area"><span class="v" aria-hidden="true">${num(v)}</span><span class="b"></span></span><span class="m" aria-hidden="true" data-s="${name[0]}">${name.slice(0, 3)}</span></li>`;
    })
    .join("");
  const partial = through.getUTCMonth() < 11 || through.getUTCDate() < 31;
  const maxD = Math.max(...weekdays);
  const minD = Math.min(...weekdays);
  const topD = weekdays.indexOf(maxD);
  const rows = weekdays
    .map(
      (v, i) =>
        `<li${i === topD ? ' class="top"' : ""} style="--i:${i};--w:${((v / maxD) * 100).toFixed(1)}%"><span class="d">${WEEKDAYS[i]!.slice(0, 3)}</span><span class="b"></span><span class="v">${num(v)}</span></li>`,
    )
    .join("");
  return `<section class="months when" data-reveal>
  <h2 class="disp heading"><span class="kicker">Months and weekdays</span>Saturday Night Fever</h2>
  <div class="wgrid">
    <div class="wpanel">
      <h3 class="kicker">Busiest month</h3>
      <div class="fit"><div class="disp figure-word gold">${MONTHS[topM]}</div></div>
      <p class="sub"><span class="count" data-to="${maxM}"></span> logs, about ${Math.round(maxM / daysIn(topM))} a day.</p>
      <ol class="cols" aria-label="Logs per month">${cols}</ol>
      ${partial ? `<p class="foot">${MONTHS[through.getUTCMonth()]} counts logs through ${monthDay(w.dataThrough, true)}.</p>` : ""}
    </div>
    <div class="wpanel">
      <h3 class="kicker">Busiest day of the week</h3>
      <div class="fit"><div class="disp figure-word gold">${WEEKDAYS[topD]}</div></div>
      <p class="sub"><span class="count" data-to="${maxD}"></span> logs, ${pct(maxD - minD, minD)}% more than ${WEEKDAYS[weekdays.indexOf(minD)]}, the quietest day.</p>
      <ol class="rows" aria-label="Logs per day of the week">${rows}</ol>
    </div>
  </div>
</section>`;
}

function days(w: Wrapped, stamps: Stamps): string {
  const [hero, ...rest] = w.days;
  if (!hero) throw new Error("days: empty");
  const sheet = (iso: string, long: boolean) => {
    const d = utcDate(iso);
    const month = MONTHS[d.getUTCMonth()]!;
    return `<span class="${long ? "page" : "leaf"}" aria-hidden="true"><span class="mo">${long ? month : month.slice(0, 3)}</span><span class="disp dd">${d.getUTCDate()}</span>${long ? `<span class="wk">${weekday(iso)}</span>` : ""}</span>`;
  };
  const extra = (iso: string) => DAY_NOTES[iso.slice(5)];
  const heroNote = hero.film && DAY_FILM_NOTES[`${hero.date}|${hero.film.slug}`];
  const heroFilm = hero.film
    ? `<div class="pf hero-film">${poster(hero.film, "w154")}<span><b>${esc(hero.film.title)}</b><br>${hero.film.logs} of the day’s logs${heroNote ? `, ${heroNote}` : ""}${stamps.at(hero.film.slug)}</span></div>`
    : "";
  const others = rest
    .map((d, i) => {
      const note = extra(d.date);
      const film = d.film
        ? `<span class="pf">${poster(d.film, "w154")}<span>${esc(d.film.title)}<br>${d.film.logs} logs${stamps.at(d.film.slug)}</span></span>`
        : "";
      return `<li style="--i:${i}">${sheet(d.date, false)}<span class="info"><span class="rank">${i + 2}</span><b class="wd"><span class="sr-only">${monthDay(d.date, true)}, </span>${weekday(d.date)}${note ? ` · ${note}` : ""}</b><span class="stat">${d.members} members · ${d.logs} logs</span></span>${film}</li>`;
    })
    .join("");
  const heroExtra = extra(hero.date);
  return `<section class="days" data-reveal>
  <h2 class="disp heading"><span class="kicker">Busiest days</span>One of Them Days</h2>
  <div class="cal">
    <div class="hero">
      <div class="pad"><span class="sr-only">${weekday(hero.date)}, ${monthDay(hero.date, true)}</span>${sheet(hero.date, true)}</div>
      <div class="nums">
        <span class="rank">1</span>
        ${heroExtra ? `<p class="disp occasion">${heroExtra}</p>` : ""}
        <p><span class="disp big count" data-to="${hero.members}"></span><span>members logged a film, the most of any day</span></p>
        <p><span class="disp big count" data-to="${hero.logs}"></span><span>logs</span></p>
        ${heroFilm}
      </div>
    </div>
    <ol class="others" aria-label="Next busiest days">${others}</ol>
  </div>
  <p class="foot">A film shows only where one film led the day with at least ${w.rules.dayFilmMinLogs} logs.</p>
</section>`;
}

function opening(w: Wrapped, stamps: Stamps): string {
  const max = w.opening[0]!.logs;
  const items = w.opening
    .map((f, i) => {
      const day = weekday(f.releaseDate).slice(0, 3);
      return `<li${i === 0 ? ' class="top"' : ""} style="--i:${i};--w:${((f.logs / max) * 100).toFixed(1)}%"><span class="sr-only">${esc(f.title)}, opened ${monthDay(f.releaseDate, true)}: ${f.logs} logs.</span><span class="rank" aria-hidden="true">${i + 1}</span>${poster(f, "w154")}<span class="info" aria-hidden="true"><b>${esc(f.title)}</b><span>Opened ${day}, ${monthDay(f.releaseDate)}${stamps.at(f.slug)}</span></span><span class="bar" aria-hidden="true"></span><span class="v" aria-hidden="true">${f.logs}</span></li>`;
    })
    .join("");
  return `<section class="opening" data-reveal>
  <div>
    <h2 class="disp heading"><span class="kicker">Biggest opening weekends</span>The Debut</h2>
    <p class="sub">Logs per film, Thursday previews included</p>
  </div>
  <ol class="openings" aria-label="Most logs on a film’s opening weekend, Thursday previews included">${items}</ol>
</section>`;
}

/** Desktop labels pool the "Before" bucket and the next decades into one label. */
const DESK_POOLED = 5;

function decades(w: Wrapped, stamps: Stamps): string {
  const d = w.decades;
  const current = Math.floor(w.year / 10) * 10;
  const first = w.rules.firstDecade;
  const byDecade = new Map(d.logs.map((x) => [x.decade, x.logs]));
  const total = d.logs.reduce((n, x) => n + x.logs, 0);
  const buckets = [{ label: `Before ${first}`, logs: d.logs.filter((x) => x.decade < first).reduce((n, x) => n + x.logs, 0) }];
  for (let dec = first; dec <= current; dec += 10) buckets.push({ label: `${dec}s`, logs: byDecade.get(dec) ?? 0 });
  const cols = buckets.map((b) => `minmax(0, ${b.logs}fr)`).join(" ");
  const segs = buckets.map((_, i) => `<i style="--i:${i}"${i === buckets.length - 1 ? ' class="now"' : ""}></i>`).join("");
  const aria = buckets.map((b) => `${b.label}: ${num(b.logs)} logs`).join("; ");
  const early = buckets.slice(0, DESK_POOLED).reduce((n, b) => n + b.logs, 0);
  const desk = [`<span style="grid-column: 1 / ${DESK_POOLED + 1}"><b>Before ${first + (DESK_POOLED - 1) * 10}</b>${pct(early, total)}%</span>`]
    .concat(buckets.slice(DESK_POOLED).map((b) => `<span><b>${b.label}</b>${pct(b.logs, total)}%</span>`))
    .join("");
  const nowLogs = buckets.at(-1)!.logs;
  const phone = `<span style="grid-column: 1 / ${buckets.length}"><b>Before ${current}</b>${pct(total - nowLogs, total)}%</span><span><b>${current}s</b>${pct(nowLogs, total)}%</span>`;
  const posters = d.top
    .map(
      (f, i) =>
        `<li style="--i:${i}">${poster(f, "w154")}<span class="dec">${f.decade}s</span><span class="ttl">${esc(f.title)}</span>${stamps.at(f.slug)}</li>`,
    )
    .join("");
  return `<section class="decades" data-reveal>
  <h2 class="disp heading"><span class="kicker">Decades</span>Once Upon a Time&hellip; in Hollywood</h2>
  <div class="dec-head">
    <div class="disp figure"><span class="count" data-to="${pct(nowLogs, total)}"></span>%</div>
    <p class="sub">of logs were films from the ${current}s. The rest reached back across ${d.logs.length - 1} decades, to ${d.oldestYear}.</p>
  </div>
  <div class="strip" style="--cols: ${cols}">
    <div class="segs" role="img" aria-label="Logs by release decade. ${aria}.">${segs}</div>
    <div class="labs desk" aria-hidden="true">${desk}</div>
    <div class="labs phone" aria-hidden="true">${phone}</div>
  </div>
  <div>
    <h3 class="label">Most logged film of each decade</h3>
    <ol class="decposters">${posters}</ol>
  </div>
</section>`;
}

function genres(w: Wrapped): string {
  const g = w.genres;
  const max = g.top[0]!.logs;
  const items = g.top
    .map(
      (x, i) =>
        `<li style="--i:${i};--s:${(x.logs / max).toFixed(3)}">${x.film ? image(x.film.poster, "w154", 154, 231, "poster gposter") : ""}<span class="disp gname">${esc(x.genre)}</span><span class="gpct">${pct(x.logs, g.logs)}%</span><span class="sr-only">, ${num(x.logs)} logs.${x.film ? ` Highest rated: ${esc(x.film.title)}.` : ""}</span></li>`,
    )
    .join("");
  const side = (label: string, s: Wrapped["genres"]["highest"]) =>
    `<p><span class="label">${label}</span><span class="disp gbig">${esc(s.genre)}</span><span>${s.avg.toFixed(2)} average from ${num(s.logs)} logs</span></p>`;
  return `<section class="genres" data-reveal>
  <div class="gwrap">
    <div class="ghead">
      <h2 class="disp heading"><span class="kicker">Top genres</span>Everything Everywhere All at Once</h2>
      <p class="sub">Share of logs. A film can count in more than one genre. Each poster is the genre’s highest rated film.</p>
    </div>
    <ol class="glist" aria-label="Top ${g.top.length} genres by share of logs">${items}</ol>
    <div class="gside">
      ${side("Highest rated genre", g.highest)}
      ${side("Lowest rated genre", g.lowest)}
      <p class="foot">Genres with at least ${num(w.rules.genres.minGenreLogs)} logs. Films with at least ${w.rules.genres.minFilmRatings} ratings; each film shows under one genre only.</p>
    </div>
  </div>
</section>`;
}

const R_IN = 60;
const R_OUT = 185;
const pt = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`;
function wedge(a: number, b: number): string {
  const large = b - a > Math.PI ? 1 : 0;
  return `M${pt(R_IN, a)} L${pt(R_OUT, a)} A${R_OUT},${R_OUT} 0 ${large} 1 ${pt(R_OUT, b)} L${pt(R_IN, b)} A${R_IN},${R_IN} 0 ${large} 0 ${pt(R_IN, a)} Z`;
}

function lang(w: Wrapped): string {
  const l = w.lang;
  const nameOf = (code: string) => !code ? "Unknown" : LANGUAGE_NAMES[code] ?? new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  const slices = l.top.map((x) => ({ name: nameOf(x.code), short: nameOf(x.code), logs: x.logs, film: x.film, note: "" }));
  if (l.other.languages > 0 && l.other.film) {
    slices.push({
      name: `${l.other.languages} other language${l.other.languages === 1 ? "" : "s"}`,
      short: "Other",
      logs: l.other.logs,
      film: l.other.film,
      note: `, in ${nameOf(l.other.film.code)}`,
    });
  }
  const total = slices.reduce((n, s) => n + s.logs, 0);
  let a = -Math.PI / 2;
  const wins: string[] = [];
  const labels: string[] = [];
  for (const s of slices) {
    const b = a + (s.logs / total) * 2 * Math.PI;
    const m = (a + b) / 2;
    const deg = ((m * 180) / Math.PI + 360) % 360;
    const rot = deg > 90 && deg < 270 ? deg + 180 : deg;
    const share = pct(s.logs, total);
    const rr = (R_IN + R_OUT) / 2;
    const at = `translate(${(rr * Math.cos(m)).toFixed(1)} ${(rr * Math.sin(m)).toFixed(1)}) rotate(${rot.toFixed(1)})`;
    wins.push(`<path d="${wedge(a, b)}"/>`);
    labels.push(
      share >= 15
        ? `<text transform="${at}" text-anchor="middle"><tspan class="nm" x="0" dy="-4">${esc(s.short)}</tspan><tspan x="0" dy="22">${share}%</tspan></text>`
        : `<text transform="${at}" text-anchor="middle" dy="6"><tspan class="nm">${esc(s.short)}</tspan> ${share}%</text>`,
    );
    a = b;
  }
  const desc = slices.map((s) => `${s.name} ${pct(s.logs, total)}%`).join("; ");
  const reel = fill(readFileSync(REEL, "utf8").trim().split("{{wins}}").join(wins.join("")), {
    "{{labels}}": labels.join(""),
    "{{desc}}": esc(desc),
  });
  const items = slices
    .map(
      (s, i) =>
        `<li style="--i:${i}"><span class="disp lname">${esc(s.name)}</span><span class="lnum">${num(s.logs)} logs</span><span class="ltop">Most logged: ${esc(s.film.title)} (${s.film.logs})${s.note}</span></li>`,
    )
    .join("");
  return `<section class="lang lang-reel" data-reveal>
  <h2 class="disp heading"><span class="kicker">Non-English films</span>Around the World in ${num(l.films)} Films</h2>
  <div class="split">
    <div class="piebox">${reel}</div>
    <div>
      <p class="sub"><span class="disp lbig"><span class="count" data-to="${l.logs}"></span> logs</span>${pct(l.logs, l.allLogs)}% of everything we logged: ${num(l.films)} films in ${l.languages} languages.</p>
      <ol class="langs" aria-label="Non-English logs by language">${items}</ol>
    </div>
  </div>
</section>`;
}

function solo(w: Wrapped): string {
  const s = w.solo;
  const k = w.rules.rankedMinMembers;
  const some = s.films - s.solo - s.wide;
  const groups = [
    { cls: "g1", label: "Logged by one member", n: s.solo },
    { cls: "g2", label: `By 2 to ${k - 1} members`, n: some },
    { cls: "g3", label: `By ${k} or more members`, n: s.wide },
  ];
  const bar = groups.map((g) => `<i class="${g.cls}" style="--w:${(g.n / s.films).toFixed(4)}"></i>`).join("");
  const legend = groups
    .map(
      (g) =>
        `<li><span class="sw ${g.cls}" aria-hidden="true"></span><span class="lt">${g.label}</span><span class="lv">${num(g.n)} <span class="lp">(${pct(g.n, s.films)}%)</span></span></li>`,
    )
    .join("");
  return `<section class="solo" data-reveal>
  <h2 class="disp heading">Solo: A Big Picture Story</h2>
  <div class="swrap">
    <div class="smain">
      <p class="sbig"><span class="disp big count" data-to="${s.solo}"></span><span>films only one of us logged. That is ${pct(s.solo, s.films)}% of the ${num(s.films)} different films we watched this year.</span></p>
      <p class="sall"><b>${s.membersWithSolo} of ${s.members}</b> members logged at least one film nobody else did. The typical member had ${num(Math.round(s.medianSolo))}.</p>
    </div>
    <div class="sdist">
      <p class="skick">Every film we logged, by how many of us logged it</p>
      <div class="sbar" role="img" aria-label="${num(s.solo)} films logged by one member, ${num(some)} by 2 to ${k - 1}, ${num(s.wide)} by ${k} or more">${bar}</div>
      <ul class="slegend">${legend}</ul>
      <p class="snote">Film of the Year, the Hater Division, Rater vs. Rater and The People vs. Letterboxd only rank films from that last ${pct(s.wide, s.films)}%.</p>
    </div>
  </div>
</section>`;
}

function directors(w: Wrapped): string {
  const [hero, ...rest] = w.directors;
  if (!hero) throw new Error("directors: empty");
  const meta = (d: Wrapped["directors"][number]) =>
    `<span>${d.films} films · ${d.members} members</span>${d.avg === null ? "" : ` <span>· ${d.avg.toFixed(2)} avg</span>`}`;
  const list = rest
    .map(
      (d, i) =>
        `<li style="--i:${i};--w:${(d.logs / hero.logs).toFixed(4)}"><span class="rank">${i + 2}</span>${image(d.face, "w185", 185, 278, "face")}<span class="who"><b class="disp dn">${esc(d.names.join(" & "))}</b><span class="meta">${meta(d)}</span></span><span class="bar" aria-hidden="true"><i></i></span><span class="v">${d.logs}</span></li>`,
    )
    .join("");
  return `<section class="directors" data-reveal>
  <h2 class="disp heading"><span class="kicker">Most-watched directors</span>Absolute Cinema</h2>
  <div class="dwrap">
    <div class="dhero">
      ${image(hero.face, "h632", 421, 632, "face")}
      <div class="dtext">
        <span class="rank">1</span>
        <p class="disp dname">${esc(hero.names.join(" & "))}</p>
        <p class="dlogs"><span class="disp big count" data-to="${hero.logs}"></span><span>logs</span></p>
        <p class="meta">${meta(hero)}</p>
        <div class="pf dfilm">${poster(hero.topFilm, "w154")}<span><b>${esc(hero.topFilm.title)}</b><br>Most logged film, ${hero.topFilm.logs} logs</span></div>
      </div>
    </div>
    <ol class="dlist" aria-label="Directors ranked 2 to ${w.directors.length}">${list}</ol>
  </div>
</section>`;
}

function actors(w: Wrapped, stamps: Stamps): string {
  const tied = (rank: number) => w.actors.filter((a) => a.rank === rank).length > 1;
  const cast = w.actors
    .map(
      (a, i) =>
        `<li style="--i:${i}">${image(a.face, "h632", 421, 632, "face")}<span class="rank">${a.rank}${tied(a.rank) ? ' <span class="tie">tie</span>' : ""}</span><b class="disp an">${esc(a.name)}</b><span class="alogs"><span class="disp count" data-to="${a.logs}"></span> logs</span><span class="tf">Top film: <b>${esc(a.topFilm.title)}</b> <span class="tl">(${a.topFilm.logs})</span></span><span class="meta"><span>${a.films} films ·</span> <span>${a.members} members</span></span></li>`,
    )
    .join("");
  return `<section class="actors" data-reveal>
  <div class="ahead">
    <h2 class="disp heading"><span class="kicker">Most-watched actors</span>The Usual Suspects</h2>
    <p class="sub">Not counting The Odyssey, which would have put its whole cast in the top six.${stamps.next()}</p>
  </div>
  <ol class="cast">${cast}</ol>
</section>`;
}

function rate(w: Wrapped): string {
  const r = w.rate;
  const whole = Math.floor(r.stars);
  const stars = Array.from(
    { length: Math.ceil(r.stars) },
    (_, k) =>
      `<svg class="star" style="--k:${k}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"${k >= whole ? ' clip-path="url(#hhalf)"' : ""}/></svg>`,
  ).join("");
  const label = starLabel(r.stars);
  return `<section class="rate" data-reveal>
  <h2 class="disp heading">Rating of the Year</h2>
  <div class="rwrap">
    <div class="rmain">
      <p class="stars" role="img" aria-label="${label} stars">${stars}</p>
      <p class="rlead"><span class="disp big count" data-to="${r.count}"></span><span>${label}-star ratings, ${((r.count / r.ratings) * 100).toFixed(1)}% of all ${num(r.ratings)}. They went to ${num(r.films)} different films.</span></p>
    </div>
    <div class="pf rfilm">${poster(r.topFilm, "w342")}
      <span><span class="kick">Most ${label}-star ratings</span><b class="disp">${esc(r.topFilm.title)}</b>${r.topFilm.count} of its ${r.topFilm.ratings} ratings</span></div>
  </div>
</section>`;
}

function dots(ratings: number[], size: "lg" | "sm", low: number, high: number): string {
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

function divisive(w: Wrapped): string {
  const [hero, ...rest] = w.divisive;
  if (!hero) throw new Error("divisive: empty");
  const { minRaters, low, high } = w.rules.divisive;
  const axis = `<div class="axis" aria-hidden="true">${STAR_VALUES.map((v) => `<span>${starLabel(v)}</span>`).join("")}</div>`;
  const camps = (rs: number[]) =>
    `<span>${rs.filter((r) => r <= low).length} at ≤${low}★</span> <span>· ${rs.filter((r) => r >= high).length} at ≥${high}★</span>`;
  const rows = rest
    .map(
      (f, i) =>
        `<li style="--i:${i}"><span class="rank">${i + 2}</span>${poster(f, "w154")}<span class="dt"><b class="disp">${esc(f.title)}</b><span class="meta"><span>${f.ratings.length} members ·</span> ${camps(f.ratings)}</span></span>${dots(f.ratings, "sm", low, high)}</li>`,
    )
    .join("");
  return `<section class="divisive" data-reveal>
  <div class="dvhead">
    <h2 class="disp heading"><span class="kicker">Most divisive</span>Rater vs. Rater</h2>
    <p class="sub">${w.year} releases rated by ${minRaters} or more members, ranked by how evenly they split into two camps: ${low} stars or less, and ${high} or more. One dot is one member; hollow dots are the members in between.</p>
  </div>
  <div class="dvwrap">
    <div class="dvhero">
      ${poster(hero, "w342")}
      <div class="dvtext">
        <span class="rank">1</span>
        <p class="disp dvtitle">${esc(hero.title)}</p>
        <p class="meta"><span>${hero.ratings.length} members ·</span> ${camps(hero.ratings)}</p>
        ${dots(hero.ratings, "lg", low, high)}
        ${axis}
      </div>
    </div>
    <div class="dvlist">
      <ol aria-label="Ranks 2 to ${w.divisive.length}">${rows}</ol>
      <div class="axrow" aria-hidden="true"><span></span><span></span><span></span>${axis}</div>
    </div>
  </div>
</section>`;
}

function lb(w: Wrapped): string {
  const l = w.lb;
  const films = [...l.more, ...l.less];
  const values = films.flatMap((f) => [f.ours, f.letterboxd]);
  const lo = Math.floor(Math.min(...values) * 2) / 2;
  const hi = Math.ceil(Math.max(...values) * 2) / 2;
  const pos = (v: number) => (v - lo) / (hi - lo);
  const row = (f: (typeof films)[number], i: number) => {
    const gap = f.ours - f.letterboxd;
    return `<li style="--a:${pos(f.letterboxd).toFixed(4)};--b:${pos(f.ours).toFixed(4)};--i:${i + 1}" class="${gap > 0 ? "up" : "down"}">${poster(f, "w154")}<span class="lt"><b class="disp">${esc(f.title)}</b><span class="meta">${f.members} members</span></span><span class="track" role="img" aria-label="Us ${f.ours.toFixed(2)}, Letterboxd ${f.letterboxd.toFixed(2)}"><i class="ln"></i><i class="lbd"></i><i class="usd"></i></span><span class="gap">${gap > 0 ? "+" : "−"}${Math.abs(gap).toFixed(2)}</span></li>`;
  };
  const ticks = Array.from({ length: Math.round((hi - lo) / 0.5) + 1 }, (_, k) => lo + k * 0.5)
    .map((t) => `<span style="--p:${pos(t).toFixed(4)}">${t}</span>`)
    .join("");
  return `<section class="lbvs lbnew" data-reveal>
  <div class="lbhead">
    <p class="kick">${w.year} releases</p>
    <h2 class="disp heading">The People vs. Letterboxd</h2>
  </div>
  <div class="lbwrap">
    <div class="lbmain">
      <p class="lblead"><span class="disp big"><span class="count" data-to="${l.below}"></span> of ${l.films}</span>
        <span>films rated by ${w.rules.lbMinRaters} or more members got a lower average from us than on Letterboxd.</span></p>
      <p class="lbkey"><span><i class="usd"></i>Us</span><span><i class="lbd"></i>Letterboxd</span></p>
    </div>
    <div class="lblist">
      <h3 class="lbsub">We liked it more</h3>
      <ol>${l.more.map(row).join("")}</ol>
      <h3 class="lbsub">We liked it less</h3>
      <ol>${l.less.map((f, i) => row(f, i + l.more.length)).join("")}</ol>
      <div class="lbaxis" aria-hidden="true"><span></span><span></span><span class="tk">${ticks}</span><span></span></div>
    </div>
  </div>
</section>`;
}

function starRow(v: number, k: number): string {
  const svgs = Array.from({ length: 5 }, (_, s) => {
    const fill = v >= s + 1 ? `<path d="${STAR}"/>` : v > s ? `<path d="${STAR}" clip-path="url(#hhalf)"/>` : "";
    return `<svg viewBox="0 0 24 24"><path class="o" d="${STAR}"/>${fill}</svg>`;
  }).join("");
  return `<li style="--k:${k}"><span class="sr-only">${starLabel(v)} stars</span><span class="srow" aria-hidden="true">${svgs}</span></li>`;
}

function hater(w: Wrapped): string {
  const [hero, ...rest] = w.hater;
  if (!hero) throw new Error("hater: empty");
  const top = Math.max(...hero.ratings);
  const rows = [...hero.ratings].sort((a, b) => b - a).map(starRow).join("");
  const runners = rest
    .map(
      (f, i) =>
        `<li><span class="rank">${i + 2}</span>${poster(f, "w154")}<span class="ht"><b class="disp">${esc(f.title)}</b><span class="meta">${f.members} members watched</span></span><span class="havg"><b class="disp">${f.avg.toFixed(2)}</b> avg</span></li>`,
    )
    .join("");
  return `<section class="hater" data-reveal>
  <svg width="0" height="0" aria-hidden="true" style="position:absolute"><clipPath id="hhalf" clipPathUnits="userSpaceOnUse"><rect width="12" height="24"/></clipPath></svg>
  <div class="hhead">
    <h2 class="disp heading">Film of the Year <span class="hdiv">(Hater Division)</span></h2>
    <p class="sub">${w.year} releases, low ratings weighted by how many members watched it. Minimum ${w.rules.rankedMinMembers} members.</p>
  </div>
  <div class="hwrap">
    <div class="hhero">
      ${poster(hero, "w342")}
      <div class="htext">
        <p class="disp htitle">${esc(hero.title)}</p>
        <p class="hbig"><span class="disp big">${hero.avg.toFixed(2)}</span><span>average. ${hero.members} members watched it and ${hero.ratings.length} rated it. Nobody went above ${starLabel(top)} stars.</span></p>
      </div>
      <ol class="hstars" aria-label="Every member rating of ${esc(hero.title)}">${rows}</ol>
    </div>
    <div class="hlist">
      <h3 class="hsub">Also hated</h3>
      <ol aria-label="Ranks 2 to ${w.hater.length}">${runners}</ol>
    </div>
  </div>
</section>`;
}

function foty(w: Wrapped, stamps: Stamps): string {
  const [winner, ...rest] = w.foty;
  if (!winner) throw new Error("foty: empty");
  const run = rest
    .map(
      (f, i) =>
        `<li style="--c:${rest.length - i}"><span class="rank">${i + 2}</span>${poster(f, "w185")}<span class="ft"><b class="disp">${esc(f.title)}</b><span class="meta"><span>${f.avg.toFixed(2)} avg ·</span> <span>${f.members} members</span>${stamps.at(f.slug)}</span></span></li>`,
    )
    .reverse()
    .join("");
  const high = winner.ratings.filter((r) => r >= 4.5).length;
  return `<section class="foty" data-reveal>
  <div class="fhead">
    <h2 class="disp heading">Film of the Year</h2>
    <p class="sub">${w.year} releases, high ratings weighted by how many members watched. Minimum ${w.rules.rankedMinMembers} members.</p>
  </div>
  <div class="fwrap">
    <ol class="frun" reversed aria-label="Ranks ${w.foty.length} to 2">${run}</ol>
    <div class="fwin">
      ${poster(winner, "w500")}
      <div class="fwt">
        <span class="disp tag">No. 1</span>
        <p class="disp winner">${esc(winner.title)}</p>
        <p class="fbig"><span class="disp big"><span class="count" data-to="${winner.avg.toFixed(2)}" data-dp="2"></span></span><span>average. ${winner.members} members watched it, ${winner.ratings.length} rated it, and ${high} gave it 4½ or 5 stars.</span></p>
      </div>
    </div>
  </div>
</section>`;
}

function thanks(w: Wrapped): string {
  const lines = THANKS_PAIRS.map(
    ([a, b], i) =>
      `<span class="tl">${i === 0 ? "From " : ""}<cite>${esc(a)}</cite> to <cite>${esc(b)}</cite>${i < THANKS_PAIRS.length - 1 ? "," : ""}</span>`,
  ).join("");
  return `<section class="outro thanks" data-reveal>
  <div class="fall" aria-hidden="true"></div>
  <div class="tscrim"></div>
  <h2 class="disp ttitle">Thank you for being a part of the Big Picture Discord server this year!</h2>
  <div class="trems"><p class="trem" style="--k:0">${lines}</p><p class="trem" style="--k:1">We laughed, we cried, we hated, we loved. Our ${num(w.hours.hours)} hours were not watched in vain because the real logs were the friends we made along the way.</p></div>
</section>`;
}

const SLIDES: ((w: Wrapped, stamps: Stamps) => string)[] = [hours, ratings, rewatch, heat, when, days, opening, decades, genres, lang, solo, directors, actors, rate, divisive, lb, hater, foty, thanks];

/** The full static page: the v159 mockup template with every data slide rendered from `w`. */
/** The template, notes and stamps are 2026 copy; another year needs its own. */
export const WRAPPED_PAGE_YEAR = 2026;

/** Replaces each slot exactly once; a function replacer keeps `$` in titles literal. */
function fill(template: string, slots: Record<string, string>): string {
  return Object.entries(slots).reduce((html, [slot, value]) => {
    if (html.split(slot).length !== 2) throw new Error(`template: slot ${slot} must appear exactly once`);
    return html.replace(slot, () => value);
  }, template);
}

// Inline <script> JSON: "<" escaped so a value can never close the script block.
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export function renderWrapped(w: Wrapped): string {
  if (w.year !== WRAPPED_PAGE_YEAR) throw new Error(`renderWrapped: the template is for ${WRAPPED_PAGE_YEAR}, got ${w.year}`);
  const stamps = new Stamps();
  const finalStamp = (html: string) =>
    html.replace(`No.&nbsp;${stamps.count}</span>`, () => `No.&nbsp;${stamps.count} · final</span>`);
  const slides = finalStamp(SLIDES.map((slide) => slide(w, stamps)).join("\n\n"));
  const text = (name: string) => readFileSync(asset(name), "utf8").replace(/\n$/, "");
  const page = fill(readFileSync(TEMPLATE, "utf8"), {
    "<!--@css-->": text("wrapped.css"),
    "<!--@script-->": text("wrapped.js"),
    "@@END_IMAGE@@": `data:image/webp;base64,${readFileSync(asset("end.webp")).toString("base64")}`,
  });
  return fill(page, {
    "<!--@slides-->": slides,
    "@@DATA@@": scriptJson({
      year: w.year,
      posters: w.intro.posters,
      days: w.heat.map((d) => [d.date.slice(5), d.logs, d.members]),
      heatNotes: HEAT_NOTES.map(([from, to, text]) => [from, to, text.replace("@@HEAT_STAMP@@", String(stamps.heat))]),
      heatScale: heatScale(w.heat.map((d) => d.members)),
    }),
  });
}
