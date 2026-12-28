import { readFileSync } from "node:fs";
import path from "node:path";

import type { Wrapped } from "../../../shared/wrapped";
import type { Edition, SlideId } from "../edition";
import {
  LANGUAGE_NAMES, MONTHS, R_IN, R_OUT, STAR, STAR_VALUES, WEEKDAYS, daysInYear, dots, esc, fill, image, monthDay,
  num, pct, poster, starLabel, starRow, utcDate, wedge, weekday,
} from "./kit";

const REEL = path.join(__dirname, "reel.svg");

/** Numbers the sighting stamps in slide order; a list without the film gets none. */
export class Sightings {
  private count = 0;
  constructor(private readonly sighting: Edition["sighting"]) {}

  private next(): string | null {
    if (!this.sighting) return null;
    this.count += 1;
    return `${this.sighting.label} No.`;
  }
  stamp(): string {
    const label = this.next();
    return label === null ? "" : `<span class="sight">${label}&nbsp;${this.count}</span>`;
  }
  /** The sighting as a heatmap note's second line; null when the year has none. */
  noteLine(): string | null {
    const label = this.next();
    return label === null ? null : `${label.toUpperCase()} ${this.count}`;
  }
  at(slug: string): string {
    return slug === this.sighting?.slug ? this.stamp() : "";
  }
  /** Marks the last stamp on the page. */
  markFinal(html: string): string {
    return html.replace(`No.&nbsp;${this.count}</span>`, () => `No.&nbsp;${this.count} · final</span>`);
  }
}

export interface SlideContext {
  edition: Edition;
  sightings: Sightings;
  /** Heatmap callouts as `[from, to, label]`, filled by the heat slide for the page script. */
  heatNotes: [string, string, string][];
}

const title = (w: Wrapped, ctx: SlideContext, id: SlideId): string => {
  const t = ctx.edition.titles[id];
  return typeof t === "function" ? t(w) : t;
};

function hours(w: Wrapped, ctx: SlideContext): string {
  const { hours: h, members } = w.hours;
  return `<section class="hours" data-reveal>
  <h2 class="disp heading"><span class="kicker">Hours watched</span>${title(w, ctx, "hours")}</h2>
  <div class="split">
    <div class="disp figure-xl count" data-to="${h}"></div>
    <div class="after">
      <p class="sub">${num(Math.round(h / 24))} days of film, in a year that had ${daysInYear(w.year)}. About ${num(Math.round(h / members))} hours per member.</p>
    </div>
  </div>
</section>`;
}

function ratings(w: Wrapped, ctx: SlideContext): string {
  const r = w.ratings;
  const share = pct(r.reviews, r.logs);
  return `<section class="ratings" data-reveal>
  <h2 class="disp heading">${title(w, ctx, "ratings")}</h2>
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

function rewatch(w: Wrapped, ctx: SlideContext): string {
  const r = w.rewatch;
  const items = r.top
    .map(
      (f, k) =>
        `<li style="--i:${k}">${poster(f, "w342")}<span class="cap"><b class="rwt">${esc(f.title)}</b> <span>${num(f.rewatches)} rewatches</span> <span>by ${f.members} members</span>${ctx.sightings.at(f.slug)}</span></li>`,
    )
    .join("");
  return `<section class="rewatch" data-reveal>
  <div class="split">
    <div>
      <h2 class="disp heading"><span class="kicker">Rewatches</span>${title(w, ctx, "rewatch")}</h2>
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

function heat(w: Wrapped, ctx: SlideContext): string {
  for (const { from, to, label, sighting } of ctx.edition.heatNotes) {
    const line = sighting ? ctx.sightings.noteLine() : null;
    ctx.heatNotes.push([from, to, line === null ? label : `${label}|${line}`]);
  }
  const min = Math.min(...w.heat.map((d) => d.members));
  const top = w.heat.reduce((a, b) => (b.members > a.members ? b : a));
  const lead = min > 0 ? `At least ${min} of us logged a film on every single day. ` : "";
  return `<section class="heat" id="heat" data-reveal>
  <div>
    <h2 class="disp heading"><span class="kicker">Every day of ${w.year}</span>${title(w, ctx, "heat")}</h2>
    <p class="sub">${lead}Each square is one day; brighter means more members logged that day.</p>
  </div>
  <svg id="hsvg" role="img" aria-label="Calendar heatmap of members who logged a film each day of ${w.year}. Busiest: ${weekday(top.date)}, ${monthDay(top.date, true)}, ${top.members} members."></svg>
  <div class="legend" id="legend" aria-hidden="true"></div>
</section>
<div class="tip" id="htip" role="tooltip" hidden></div>`;
}

function when(w: Wrapped, ctx: SlideContext): string {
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
  <h2 class="disp heading"><span class="kicker">Months and weekdays</span>${title(w, ctx, "when")}</h2>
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

function days(w: Wrapped, ctx: SlideContext): string {
  const [hero, ...rest] = w.days;
  if (!hero) throw new Error("days: empty");
  const sheet = (iso: string, long: boolean) => {
    const d = utcDate(iso);
    const month = MONTHS[d.getUTCMonth()]!;
    return `<span class="${long ? "page" : "leaf"}" aria-hidden="true"><span class="mo">${long ? month : month.slice(0, 3)}</span><span class="disp dd">${d.getUTCDate()}</span>${long ? `<span class="wk">${weekday(iso)}</span>` : ""}</span>`;
  };
  const extra = (iso: string) => ctx.edition.dayNotes[iso.slice(5)];
  const heroNote = hero.film && ctx.edition.dayFilmNotes[`${hero.date}|${hero.film.slug}`];
  const heroFilm = hero.film
    ? `<div class="pf hero-film">${poster(hero.film, "w154")}<span><b>${esc(hero.film.title)}</b><br>${hero.film.logs} of the day’s logs${heroNote ? `, ${heroNote}` : ""}${ctx.sightings.at(hero.film.slug)}</span></div>`
    : "";
  const others = rest
    .map((d, i) => {
      const note = extra(d.date);
      const film = d.film
        ? `<span class="pf">${poster(d.film, "w154")}<span>${esc(d.film.title)}<br>${d.film.logs} logs${ctx.sightings.at(d.film.slug)}</span></span>`
        : "";
      return `<li style="--i:${i}">${sheet(d.date, false)}<span class="info"><span class="rank">${i + 2}</span><b class="wd"><span class="sr-only">${monthDay(d.date, true)}, </span>${weekday(d.date)}${note ? ` · ${note}` : ""}</b><span class="stat">${d.members} members · ${d.logs} logs</span></span>${film}</li>`;
    })
    .join("");
  const heroExtra = extra(hero.date);
  return `<section class="days" data-reveal>
  <h2 class="disp heading"><span class="kicker">Busiest days</span>${title(w, ctx, "days")}</h2>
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

function opening(w: Wrapped, ctx: SlideContext): string {
  const max = w.opening[0]!.logs;
  const items = w.opening
    .map((f, i) => {
      const day = weekday(f.releaseDate).slice(0, 3);
      return `<li${i === 0 ? ' class="top"' : ""} style="--i:${i};--w:${((f.logs / max) * 100).toFixed(1)}%"><span class="sr-only">${esc(f.title)}, opened ${monthDay(f.releaseDate, true)}: ${f.logs} logs.</span><span class="rank" aria-hidden="true">${i + 1}</span>${poster(f, "w154")}<span class="info" aria-hidden="true"><b>${esc(f.title)}</b><span>Opened ${day}, ${monthDay(f.releaseDate)}${ctx.sightings.at(f.slug)}</span></span><span class="bar" aria-hidden="true"></span><span class="v" aria-hidden="true">${f.logs}</span></li>`;
    })
    .join("");
  return `<section class="opening" data-reveal>
  <div>
    <h2 class="disp heading"><span class="kicker">Biggest opening weekends</span>${title(w, ctx, "opening")}</h2>
    <p class="sub">Logs per film, Thursday previews included</p>
  </div>
  <ol class="openings" aria-label="Most logs on a film’s opening weekend, Thursday previews included">${items}</ol>
</section>`;
}

/** Desktop labels pool the "Before" bucket and the next decades into one label. */
const DESK_POOLED = 5;

function decades(w: Wrapped, ctx: SlideContext): string {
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
  const pooled = Math.min(DESK_POOLED, buckets.length - 1);
  const early = buckets.slice(0, pooled).reduce((n, b) => n + b.logs, 0);
  const desk = [`<span style="grid-column: 1 / ${pooled + 1}"><b>Before ${first + (pooled - 1) * 10}</b>${pct(early, total)}%</span>`]
    .concat(buckets.slice(pooled).map((b) => `<span><b>${b.label}</b>${pct(b.logs, total)}%</span>`))
    .join("");
  const nowLogs = buckets.at(-1)!.logs;
  const phone = `<span style="grid-column: 1 / ${buckets.length}"><b>Before ${current}</b>${pct(total - nowLogs, total)}%</span><span><b>${current}s</b>${pct(nowLogs, total)}%</span>`;
  const posters = d.top
    .map(
      (f, i) =>
        `<li style="--i:${i}">${poster(f, "w154")}<span class="dec">${f.decade}s</span><span class="ttl">${esc(f.title)}</span>${ctx.sightings.at(f.slug)}</li>`,
    )
    .join("");
  return `<section class="decades" data-reveal>
  <h2 class="disp heading"><span class="kicker">Decades</span>${title(w, ctx, "decades")}</h2>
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
    <ol class="decposters" style="--n:${d.top.length}">${posters}</ol>
  </div>
</section>`;
}

function genres(w: Wrapped, ctx: SlideContext): string {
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
      <h2 class="disp heading"><span class="kicker">Top genres</span>${title(w, ctx, "genres")}</h2>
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

function lang(w: Wrapped, ctx: SlideContext): string {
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
  <h2 class="disp heading"><span class="kicker">Non-English films</span>${title(w, ctx, "lang")}</h2>
  <div class="split">
    <div class="piebox">${reel}</div>
    <div>
      <p class="sub"><span class="disp lbig"><span class="count" data-to="${l.logs}"></span> logs</span>${pct(l.logs, l.allLogs)}% of everything we logged: ${num(l.films)} films in ${l.languages} languages.</p>
      <ol class="langs" aria-label="Non-English logs by language">${items}</ol>
    </div>
  </div>
</section>`;
}

function solo(w: Wrapped, ctx: SlideContext): string {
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
  <h2 class="disp heading">${title(w, ctx, "solo")}</h2>
  <div class="swrap">
    <div class="smain">
      <p class="sbig"><span class="disp big count" data-to="${s.solo}"></span><span>films only one of us logged. That is ${pct(s.solo, s.films)}% of the ${num(s.films)} different films we watched this year.</span></p>
      <p class="sall"><b>${s.membersWithSolo} of ${s.members}</b> members logged at least one film nobody else did. The typical member had ${num(Math.round(s.medianSolo))}.</p>
    </div>
    <div class="sdist">
      <p class="skick">Every film we logged, by how many of us logged it</p>
      <div class="sbar" role="img" aria-label="${num(s.solo)} films logged by one member, ${num(some)} by 2 to ${k - 1}, ${num(s.wide)} by ${k} or more">${bar}</div>
      <ul class="slegend">${legend}</ul>
      <p class="snote">${ctx.edition.rankedSlides} only rank films from that last ${pct(s.wide, s.films)}%.</p>
    </div>
  </div>
</section>`;
}

function directors(w: Wrapped, ctx: SlideContext): string {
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
  <h2 class="disp heading"><span class="kicker">Most-watched directors</span>${title(w, ctx, "directors")}</h2>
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

function actors(w: Wrapped, ctx: SlideContext): string {
  const note = w.rules.actorExcludedSlugs.length ? ctx.edition.actorsNote : null;
  const tied = (rank: number) => w.actors.filter((a) => a.rank === rank).length > 1;
  const cast = w.actors
    .map(
      (a, i) =>
        `<li style="--i:${i}">${image(a.face, "h632", 421, 632, "face")}<span class="rank">${a.rank}${tied(a.rank) ? ' <span class="tie">tie</span>' : ""}</span><b class="disp an">${esc(a.name)}</b><span class="alogs"><span class="disp count" data-to="${a.logs}"></span> logs</span><span class="tf">Top film: <b>${esc(a.topFilm.title)}</b> <span class="tl">(${a.topFilm.logs})</span></span><span class="meta"><span>${a.films} films ·</span> <span>${a.members} members</span></span></li>`,
    )
    .join("");
  return `<section class="actors" data-reveal>
  <div class="ahead">
    <h2 class="disp heading"><span class="kicker">Most-watched actors</span>${title(w, ctx, "actors")}</h2>
    ${note ? `<p class="sub">${note.html}${note.sighting ? ctx.sightings.stamp() : ""}</p>` : ""}
  </div>
  <ol class="cast">${cast}</ol>
</section>`;
}

function rate(w: Wrapped, ctx: SlideContext): string {
  const r = w.rate;
  const whole = Math.floor(r.stars);
  const stars = Array.from(
    { length: Math.ceil(r.stars) },
    (_, k) =>
      `<svg class="star" style="--k:${k}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"${k >= whole ? ' clip-path="url(#hhalf)"' : ""}/></svg>`,
  ).join("");
  const label = starLabel(r.stars);
  return `<section class="rate" data-reveal>
  <h2 class="disp heading">${title(w, ctx, "rate")}</h2>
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

function divisive(w: Wrapped, ctx: SlideContext): string {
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
    <h2 class="disp heading"><span class="kicker">Most divisive</span>${title(w, ctx, "divisive")}</h2>
    <p class="sub">${w.year} releases rated by ${minRaters} or more members, ranked by how evenly they split into two camps: ${low} star${low === 1 ? "" : "s"} or less, and ${high} or more. One dot is one member; hollow dots are the members in between.</p>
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

function lb(w: Wrapped, ctx: SlideContext): string {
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
    <h2 class="disp heading">${title(w, ctx, "lb")}</h2>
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

function hater(w: Wrapped, ctx: SlideContext): string {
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
    <h2 class="disp heading">${title(w, ctx, "hater")}</h2>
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

function foty(w: Wrapped, ctx: SlideContext): string {
  const [winner, ...rest] = w.foty;
  if (!winner) throw new Error("foty: empty");
  const run = rest
    .map(
      (f, i) =>
        `<li style="--c:${rest.length - i}"><span class="rank">${i + 2}</span>${poster(f, "w185")}<span class="ft"><b class="disp">${esc(f.title)}</b><span class="meta"><span>${f.avg.toFixed(2)} avg ·</span> <span>${f.members} members</span>${ctx.sightings.at(f.slug)}</span></span></li>`,
    )
    .reverse()
    .join("");
  const high = winner.ratings.filter((r) => r >= 4.5).length;
  return `<section class="foty" data-reveal>
  <div class="fhead">
    <h2 class="disp heading">${title(w, ctx, "foty")}</h2>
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

function thanks(w: Wrapped, ctx: SlideContext): string {
  const { pairs, closing } = ctx.edition.thanks;
  const lines = pairs.map(
    ([a, b], i) =>
      `<span class="tl">${i === 0 ? "From " : ""}<cite>${esc(a)}</cite> to <cite>${esc(b)}</cite>${i < pairs.length - 1 ? "," : ""}</span>`,
  ).join("");
  return `<section class="outro thanks" data-reveal>
  <div class="fall" aria-hidden="true"></div>
  <div class="tscrim"></div>
  <h2 class="disp ttitle">${title(w, ctx, "thanks")}</h2>
  <div class="trems"><p class="trem" style="--k:0">${lines}</p><p class="trem" style="--k:1">${closing(w)}</p></div>
</section>`;
}

export const SLIDES: ((w: Wrapped, ctx: SlideContext) => string)[] = [hours, ratings, rewatch, heat, when, days, opening, decades, genres, lang, solo, directors, actors, rate, divisive, lb, hater, foty, thanks];
