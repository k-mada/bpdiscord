import type { ReactNode } from "react";

import type { Wrapped } from "../../../shared/wrapped";
import type { Edition, SlideId } from "../edition";
import {
  LANGUAGE_NAMES, MONTHS, R_IN, R_OUT, STAR, STAR_VALUES, WEEKDAYS, barWidth, daysInYear, monthDay, monthName, num, pct,
  starLabel, utcDate, wedge, weekday,
} from "./kit";
import { MonthColumns } from "./MonthColumns";
import { BigCount, Dots, Heading, Img, Poster, StarRow, vars } from "./parts";
import { Reel } from "./Reel";

/**
 * Numbers the sighting stamps in the order slide bodies call it; a list without the film gets none.
 * Call it from a slide's own body, never from a child component, which renders after every body has run.
 */
export class Sightings {
  private count = 0;
  private lastStamp = 0;
  constructor(private readonly sighting: Edition["sighting"]) {}

  isLastStamp(n: number): boolean {
    return n === this.lastStamp;
  }
  private next(): number | null {
    return this.sighting ? ++this.count : null;
  }
  stamp(): ReactNode {
    const n = this.next();
    if (n === null) return null;
    this.lastStamp = n;
    return <Stamp label={this.sighting!.label} n={n} of={this} />;
  }
  /** The sighting as a heatmap note's second line; null when the year has none. */
  noteLine(): string | null {
    const n = this.next();
    return n === null ? null : `${this.sighting!.label.toUpperCase()} NO. ${n}`;
  }
  at(slug: string): ReactNode {
    return slug === this.sighting?.slug ? this.stamp() : null;
  }
}

/** Renders after every slide body has run, so it knows whether it is the last stamp. */
function Stamp({ label, n, of }: { label: string; n: number; of: Sightings }) {
  return <span className="sight">{`${label} No.\u00a0${n}${of.isLastStamp(n) ? " · final" : ""}`}</span>;
}

export interface SlideContext {
  edition: Edition;
  sightings: Sightings;
  /** Heatmap callouts as `[from, to, label]`, filled by the heat slide for the page script. */
  heatNotes: [string, string, string][];
}

interface SlideProps {
  w: Wrapped;
  ctx: SlideContext;
}

const title = (w: Wrapped, ctx: SlideContext, id: SlideId): ReactNode => {
  const t = ctx.edition.titles[id];
  return typeof t === "function" ? t(w) : t;
};

function Hours({ w, ctx }: SlideProps) {
  const { hours: h, members } = w.hours;
  return (
    <section className="hours" data-reveal="">
      <Heading kicker="Hours watched">{title(w, ctx, "hours")}</Heading>
      <div className="split">
        <div className="disp figure-xl count" data-to={h} />
        <div className="after">
          <p className="sub">
            {num(Math.round(h / 24))} days of film, in a year that had {daysInYear(w.year)}. About {num(Math.round(h / members))} hours per member.
          </p>
        </div>
      </div>
    </section>
  );
}

function Ratings({ w, ctx }: SlideProps) {
  const r = w.ratings;
  const share = pct(r.reviews, r.logs);
  return (
    <section className="ratings" data-reveal="">
      <Heading>{title(w, ctx, "ratings")}</Heading>
      <div className="split">
        <div>
          <h3 className="kicker">Films Rated</h3>
          <div className="disp figure count" data-to={r.ratings} />
          <p className="sub after">Star ratings, one per member per film.</p>
        </div>
        <div>
          <h3 className="kicker">Reviews Written</h3>
          <div className="disp figure count" data-to={r.reviews} />
          <div className="waffle" role="img" aria-label={`${share} of every 100 logs had a review`} data-on={share} />
          <p className="sub after">
            {share} of every 100 logs came with a review. {r.reviewers} of {r.members} members wrote at least one.
          </p>
        </div>
      </div>
    </section>
  );
}

function Rewatch({ w, ctx }: SlideProps) {
  const r = w.rewatch;
  const items = r.top.map((f, k) => (
    <li key={f.slug} style={vars({ "--i": k })}>
      <Poster film={f} size="w342" />
      <span className="cap">
        <b className="rwt">{f.title}</b> <span>{num(f.rewatches)} rewatches</span> <span>by {f.members} members</span>
        {ctx.sightings.at(f.slug)}
      </span>
    </li>
  ));
  return (
    <section className="rewatch" data-reveal="">
      <div className="split">
        <div>
          <Heading kicker="Rewatches">{title(w, ctx, "rewatch")}</Heading>
          <div className="disp figure count" data-to={r.rewatches} />
          <div className="after">
            <p className="sub">1 in {Math.round(r.logs / r.rewatches)} logs was a film someone had already seen.</p>
          </div>
        </div>
        <div>
          <h3 className="label">Most rewatched</h3>
          <ol className="posters">{items}</ol>
        </div>
      </div>
    </section>
  );
}

function Heat({ w, ctx }: SlideProps) {
  for (const { from, to, label, sighting } of ctx.edition.heatNotes) {
    const line = sighting ? ctx.sightings.noteLine() : null;
    ctx.heatNotes.push([from, to, line === null ? label : `${label}|${line}`]);
  }
  const min = Math.min(...w.heat.map((d) => d.members));
  const top = w.heat.reduce((a, b) => (b.members > a.members ? b : a));
  const lead = min > 0 ? `At least ${min} of us logged a film on every single day. ` : "";
  return (
    <>
      <section className="heat" id="heat" data-reveal="">
        <div>
          <Heading kicker={`Every day of ${w.year}`}>{title(w, ctx, "heat")}</Heading>
          <p className="sub">{lead}Each square is one day; brighter means more members logged that day.</p>
        </div>
        <svg
          id="hsvg"
          role="img"
          aria-label={`Calendar heatmap of members who logged a film each day of ${w.year}. Busiest: ${weekday(top.date)}, ${monthDay(top.date, true)}, ${top.members} members.`}
        />
        <div className="legend" id="legend" aria-hidden="true" />
      </section>
      <div className="tip" id="htip" role="tooltip" hidden />
    </>
  );
}

function When({ w, ctx }: SlideProps) {
  const { months, weekdays } = w.when;
  const through = utcDate(w.dataThrough);
  const daysIn = (m: number) =>
    m === through.getUTCMonth() ? through.getUTCDate() : new Date(Date.UTC(w.year, m + 1, 0)).getUTCDate();
  const maxM = Math.max(...months);
  const topM = months.indexOf(maxM);
  const partial = through.getUTCMonth() < 11 || through.getUTCDate() < 31;
  const maxD = Math.max(...weekdays);
  const minD = Math.min(...weekdays);
  const topD = weekdays.indexOf(maxD);
  return (
    <section className="months when" data-reveal="">
      <Heading kicker="Months and weekdays">{title(w, ctx, "when")}</Heading>
      <div className="wgrid">
        <div className="wpanel">
          <h3 className="kicker">Busiest month</h3>
          <div className="fit">
            <div className="disp figure-word gold">{MONTHS[topM]}</div>
          </div>
          <p className="sub">
            <span className="count" data-to={maxM} /> logs, about {Math.round(maxM / daysIn(topM))} a day.
          </p>
          <MonthColumns months={months} top={topM} />
          {partial && (
            <p className="foot">
              {MONTHS[through.getUTCMonth()]} counts logs through {monthDay(w.dataThrough, true)}.
            </p>
          )}
        </div>
        <div className="wpanel">
          <h3 className="kicker">Busiest day of the week</h3>
          <div className="fit">
            <div className="disp figure-word gold">{WEEKDAYS[topD]}</div>
          </div>
          <p className="sub">
            <span className="count" data-to={maxD} /> logs, {pct(maxD - minD, minD)}% more than {WEEKDAYS[weekdays.indexOf(minD)]}, the quietest day.
          </p>
          <ol className="rows" aria-label="Logs per day of the week">
            {weekdays.map((v, i) => (
              <li key={WEEKDAYS[i]} className={i === topD ? "top" : undefined} style={vars({ "--i": i, "--w": barWidth(v, maxD) })}>
                <span className="d">{WEEKDAYS[i]!.slice(0, 3)}</span>
                <span className="b" />
                <span className="v">{num(v)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Sheet({ iso, long }: { iso: string; long: boolean }) {
  return (
    <span className={long ? "page" : "leaf"} aria-hidden="true">
      <span className="mo">{monthName(iso, long)}</span>
      <span className="disp dd">{utcDate(iso).getUTCDate()}</span>
      {long && <span className="wk">{weekday(iso)}</span>}
    </span>
  );
}

function Days({ w, ctx }: SlideProps) {
  const [hero, ...rest] = w.days;
  if (!hero) throw new Error("days: empty");
  const extra = (iso: string) => ctx.edition.dayNotes[iso.slice(5)];
  const heroNote = hero.film && ctx.edition.dayFilmNotes[`${hero.date}|${hero.film.slug}`];
  const heroFilm = hero.film && (
    <div className="pf hero-film">
      <Poster film={hero.film} size="w154" />
      <span>
        <b>{hero.film.title}</b>
        <br />
        {hero.film.logs} of the day’s logs{heroNote ? `, ${heroNote}` : ""}
        {ctx.sightings.at(hero.film.slug)}
      </span>
    </div>
  );
  const others = rest.map((d, i) => {
    const note = extra(d.date);
    return (
      <li key={d.date} style={vars({ "--i": i })}>
        <Sheet iso={d.date} long={false} />
        <span className="info">
          <span className="rank">{i + 2}</span>
          <b className="wd">
            <span className="sr-only">{monthDay(d.date, true)}, </span>
            {weekday(d.date)}
            {note ? ` · ${note}` : ""}
          </b>
          <span className="stat">
            {d.members} members · {d.logs} logs
          </span>
        </span>
        {d.film && (
          <span className="pf">
            <Poster film={d.film} size="w154" />
            <span>
              {d.film.title}
              <br />
              {d.film.logs} logs{ctx.sightings.at(d.film.slug)}
            </span>
          </span>
        )}
      </li>
    );
  });
  const heroExtra = extra(hero.date);
  return (
    <section className="days" data-reveal="">
      <Heading kicker="Busiest days">{title(w, ctx, "days")}</Heading>
      <div className="cal">
        <div className="hero">
          <div className="pad">
            <span className="sr-only">
              {weekday(hero.date)}, {monthDay(hero.date, true)}
            </span>
            <Sheet iso={hero.date} long />
          </div>
          <div className="nums">
            <span className="rank">1</span>
            {heroExtra && <p className="disp occasion">{heroExtra}</p>}
            <p>
              <BigCount to={hero.members}>members logged a film, the most of any day</BigCount>
            </p>
            <p>
              <BigCount to={hero.logs}>logs</BigCount>
            </p>
            {heroFilm}
          </div>
        </div>
        <ol className="others" aria-label="Next busiest days">{others}</ol>
      </div>
      <p className="foot">A film shows only where one film led the day with at least {w.rules.dayFilmMinLogs} logs.</p>
    </section>
  );
}

function Opening({ w, ctx }: SlideProps) {
  const max = w.opening[0]!.logs;
  return (
    <section className="opening" data-reveal="">
      <div>
        <Heading kicker="Biggest opening weekends">{title(w, ctx, "opening")}</Heading>
        <p className="sub">Logs per film, Thursday previews included</p>
      </div>
      <ol className="openings" aria-label="Most logs on a film’s opening weekend, Thursday previews included">
        {w.opening.map((f, i) => (
          <li key={f.slug} className={i === 0 ? "top" : undefined} style={vars({ "--i": i, "--w": barWidth(f.logs, max) })}>
            <span className="sr-only">
              {f.title}, opened {monthDay(f.releaseDate, true)}: {f.logs} logs.
            </span>
            <span className="rank" aria-hidden="true">{i + 1}</span>
            <Poster film={f} size="w154" />
            <span className="info" aria-hidden="true">
              <b>{f.title}</b>
              <span>
                Opened {weekday(f.releaseDate).slice(0, 3)}, {monthDay(f.releaseDate)}
                {ctx.sightings.at(f.slug)}
              </span>
            </span>
            <span className="bar" aria-hidden="true" />
            <span className="v" aria-hidden="true">{f.logs}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Desktop labels pool the "Before" bucket and the next decades into one label. */
const DESK_POOLED = 5;

function Decades({ w, ctx }: SlideProps) {
  const d = w.decades;
  const current = Math.floor(w.year / 10) * 10;
  const first = w.rules.firstDecade;
  const byDecade = new Map(d.logs.map((x) => [x.decade, x.logs]));
  const total = d.logs.reduce((n, x) => n + x.logs, 0);
  const buckets = [{ label: `Before ${first}`, logs: d.logs.filter((x) => x.decade < first).reduce((n, x) => n + x.logs, 0) }];
  for (let dec = first; dec <= current; dec += 10) buckets.push({ label: `${dec}s`, logs: byDecade.get(dec) ?? 0 });
  const aria = buckets.map((b) => `${b.label}: ${num(b.logs)} logs`).join("; ");
  const pooled = Math.min(DESK_POOLED, buckets.length - 1);
  const early = buckets.slice(0, pooled).reduce((n, b) => n + b.logs, 0);
  const nowLogs = buckets.at(-1)!.logs;
  return (
    <section className="decades" data-reveal="">
      <Heading kicker="Decades">{title(w, ctx, "decades")}</Heading>
      <div className="dec-head">
        <div className="disp figure">
          <span className="count" data-to={pct(nowLogs, total)} />%
        </div>
        <p className="sub">
          of logs were films from the {current}s. The rest reached back across {d.logs.length - 1} decades, to {d.oldestYear}.
        </p>
      </div>
      <div className="strip" style={vars({ "--cols": buckets.map((b) => `minmax(0, ${b.logs}fr)`).join(" ") })}>
        <div className="segs" role="img" aria-label={`Logs by release decade. ${aria}.`}>
          {buckets.map((b, i) => (
            <i key={b.label} style={vars({ "--i": i })} className={i === buckets.length - 1 ? "now" : undefined} />
          ))}
        </div>
        <div className="labs desk" aria-hidden="true">
          <span style={{ gridColumn: `1 / ${pooled + 1}` }}>
            <b>Before {first + (pooled - 1) * 10}</b>
            {pct(early, total)}%
          </span>
          {buckets.slice(pooled).map((b) => (
            <span key={b.label}>
              <b>{b.label}</b>
              {pct(b.logs, total)}%
            </span>
          ))}
        </div>
        <div className="labs phone" aria-hidden="true">
          <span style={{ gridColumn: `1 / ${buckets.length}` }}>
            <b>Before {current}</b>
            {pct(total - nowLogs, total)}%
          </span>
          <span>
            <b>{current}s</b>
            {pct(nowLogs, total)}%
          </span>
        </div>
      </div>
      <div>
        <h3 className="label">Most logged film of each decade</h3>
        <ol className="decposters" style={vars({ "--n": d.top.length })}>
          {d.top.map((f, i) => (
            <li key={f.decade} style={vars({ "--i": i })}>
              <Poster film={f} size="w154" />
              <span className="dec">{f.decade}s</span>
              <span className="ttl">{f.title}</span>
              {ctx.sightings.at(f.slug)}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function GenreSide({ label, side }: { label: string; side: Wrapped["genres"]["highest"] }) {
  return (
    <p>
      <span className="label">{label}</span>
      <span className="disp gbig">{side.genre}</span>
      <span>
        {side.avg.toFixed(2)} average from {num(side.logs)} logs
      </span>
    </p>
  );
}

const GENRE_SHORT: Record<string, string> = { "Science Fiction": "Sci-fi" };

function GenreLabel({ genre }: { genre: string }) {
  const short = GENRE_SHORT[genre];
  if (!short) return genre;
  return (
    <>
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{genre}</span>
    </>
  );
}

function Genres({ w, ctx }: SlideProps) {
  const g = w.genres;
  const max = g.top[0]!.logs;
  return (
    <section className="genres" data-reveal="">
      <div className="gwrap">
        <div className="ghead">
          <Heading kicker="Top genres">{title(w, ctx, "genres")}</Heading>
          <p className="sub">Share of logs. A film can count in more than one genre. Each poster is the genre’s highest rated film.</p>
        </div>
        <ol className="glist" aria-label={`Top ${g.top.length} genres by share of logs`}>
          {g.top.map((x, i) => (
            <li key={x.genre} style={vars({ "--i": i, "--s": (x.logs / max).toFixed(3), "--n": (GENRE_SHORT[x.genre] ?? x.genre).length })}>
              {x.film ? <Poster film={x.film} size="w154" className="poster gposter" /> : <span className="gposter" />}
              <span className="gmeter">
                <span className="gbar">
                  <span className="disp gname">
                    <GenreLabel genre={x.genre} />
                  </span>
                </span>
                <span className="gpct">{pct(x.logs, g.logs)}%</span>
              </span>
              <span className="sr-only">
                , {num(x.logs)} logs.{x.film ? ` Highest rated: ${x.film.title}.` : ""}
              </span>
            </li>
          ))}
        </ol>
        <div className="gside">
          <GenreSide label="Highest rated genre" side={g.highest} />
          <GenreSide label="Lowest rated genre" side={g.lowest} />
          <p className="foot">
            Genres with at least {num(w.rules.genres.minGenreLogs)} logs. Films with at least {w.rules.genres.minFilmRatings} ratings; each film shows under one genre only.
          </p>
        </div>
      </div>
    </section>
  );
}

function Lang({ w, ctx }: SlideProps) {
  const l = w.lang;
  const nameOf = (code: string) => (!code ? "Unknown" : LANGUAGE_NAMES[code] ?? new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code);
  const slices: { name: string; short?: string; logs: number; film: (typeof l.top)[number]["film"]; note: string }[] = l.top.map((x) => ({
    name: nameOf(x.code),
    logs: x.logs,
    film: x.film,
    note: "",
  }));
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
  const arcs = slices.map((s) => {
    const b = a + (s.logs / total) * 2 * Math.PI;
    const arc = { s, a, b, m: (a + b) / 2 };
    a = b;
    return arc;
  });
  const wins = arcs.map(({ s, a, b }) => <path key={s.name} d={wedge(a, b)} />);
  const labels = arcs.map(({ s, m }) => {
    const deg = ((m * 180) / Math.PI + 360) % 360;
    const rot = deg > 90 && deg < 270 ? deg + 180 : deg;
    const share = pct(s.logs, total);
    const rr = (R_IN + R_OUT) / 2;
    const at = `translate(${(rr * Math.cos(m)).toFixed(1)} ${(rr * Math.sin(m)).toFixed(1)}) rotate(${rot.toFixed(1)})`;
    return share >= 15 ? (
      <text key={s.name} transform={at} textAnchor="middle">
        <tspan className="nm" x="0" dy="-4">{s.short ?? s.name}</tspan>
        <tspan x="0" dy="22">{share}%</tspan>
      </text>
    ) : (
      <text key={s.name} transform={at} textAnchor="middle" dy="6">
        <tspan className="nm">{s.short ?? s.name}</tspan> {share}%
      </text>
    );
  });
  const desc = slices.map((s) => `${s.name} ${pct(s.logs, total)}%`).join("; ");
  return (
    <section className="lang lang-reel" data-reveal="">
      <Heading kicker="Non-English films">{title(w, ctx, "lang")}</Heading>
      <div className="split">
        <div className="piebox">
          <Reel desc={desc} wins={wins} labels={labels} />
        </div>
        <div>
          <p className="sub">
            <span className="disp lbig">
              <span className="count" data-to={l.logs} /> logs
            </span>
            {pct(l.logs, l.allLogs)}% of everything we logged: {num(l.films)} films in {l.languages} languages.
          </p>
          <ol className="langs" aria-label="Non-English logs by language">
            {slices.map((s, i) => (
              <li key={s.name} style={vars({ "--i": i })}>
                <span className="disp lname">{s.name}</span>
                <span className="lnum">{num(s.logs)} logs</span>
                <span className="ltop">
                  Most logged: {s.film.title} ({s.film.logs}){s.note}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Solo({ w, ctx }: SlideProps) {
  const s = w.solo;
  const k = w.rules.rankedMinMembers;
  const some = s.films - s.solo - s.wide;
  const groups = [
    { cls: "g1", label: "Logged by one member", n: s.solo },
    { cls: "g2", label: `By 2 to ${k - 1} members`, n: some },
    { cls: "g3", label: `By ${k} or more members`, n: s.wide },
  ];
  return (
    <section className="solo" data-reveal="">
      <Heading>{title(w, ctx, "solo")}</Heading>
      <div className="swrap">
        <div className="smain">
          <p className="sbig">
            <BigCount to={s.solo}>
              films only one of us logged. That is {pct(s.solo, s.films)}% of the {num(s.films)} different films we watched this year.
            </BigCount>
          </p>
          <p className="sall">
            <b>
              {s.membersWithSolo} of {s.members}
            </b>{" "}
            members logged at least one film nobody else did. The typical member had {num(Math.round(s.medianSolo))}.
          </p>
        </div>
        <div className="sdist">
          <p className="skick">Every film we logged, by how many of us logged it</p>
          <div className="sbar" role="img" aria-label={`${num(s.solo)} films logged by one member, ${num(some)} by 2 to ${k - 1}, ${num(s.wide)} by ${k} or more`}>
            {groups.map((g) => (
              <i key={g.cls} className={g.cls} style={vars({ "--w": (g.n / s.films).toFixed(4) })} />
            ))}
          </div>
          <ul className="slegend">
            {groups.map((g) => (
              <li key={g.cls}>
                <span className={`sw ${g.cls}`} aria-hidden="true" />
                <span className="lt">{g.label}</span>
                <span className="lv">
                  {num(g.n)} <span className="lp">({pct(g.n, s.films)}%)</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="snote">
            {ctx.edition.rankedSlides} only rank films from that last {pct(s.wide, s.films)}%.
          </p>
        </div>
      </div>
    </section>
  );
}

function DirectorMeta({ d }: { d: Wrapped["directors"][number] }) {
  return (
    <>
      <span>
        {d.films} films · {d.members} members
      </span>
      {d.avg !== null && (
        <>
          {" "}
          <span>· {d.avg.toFixed(2)} avg</span>
        </>
      )}
    </>
  );
}

function Directors({ w, ctx }: SlideProps) {
  const [hero, ...rest] = w.directors;
  if (!hero) throw new Error("directors: empty");
  return (
    <section className="directors" data-reveal="">
      <Heading kicker="Most-watched directors">{title(w, ctx, "directors")}</Heading>
      <div className="dwrap">
        <div className="dhero">
          <Img src={hero.face} size="h632" className="face" />
          <div className="dtext">
            <span className="rank">1</span>
            <p className="disp dname">{hero.names.join(" & ")}</p>
            <p className="dlogs">
              <BigCount to={hero.logs}>logs</BigCount>
            </p>
            <p className="meta">
              <DirectorMeta d={hero} />
            </p>
            <div className="pf dfilm">
              <Poster film={hero.topFilm} size="w154" />
              <span>
                <b>{hero.topFilm.title}</b>
                <br />
                Most logged film, {hero.topFilm.logs} logs
              </span>
            </div>
          </div>
        </div>
        <ol className="dlist" aria-label={`Directors ranked 2 to ${w.directors.length}`}>
          {rest.map((d, i) => (
            <li key={i} style={vars({ "--i": i, "--w": (d.logs / hero.logs).toFixed(4) })}>
              <span className="rank">{i + 2}</span>
              <Img src={d.face} size="w185" className="face" />
              <span className="who">
                <b className="disp dn">{d.names.join(" & ")}</b>
                <span className="meta">
                  <DirectorMeta d={d} />
                </span>
              </span>
              <span className="bar" aria-hidden="true">
                <i />
              </span>
              <span className="v">{d.logs}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Actors({ w, ctx }: SlideProps) {
  const note = w.rules.actorExcludedSlugs.length ? ctx.edition.actorsNote : null;
  const tied = (rank: number) => w.actors.filter((a) => a.rank === rank).length > 1;
  return (
    <section className="actors" data-reveal="">
      <div className="ahead">
        <Heading kicker="Most-watched actors">{title(w, ctx, "actors")}</Heading>
        {note && (
          <p className="sub">
            {note.text}
            {note.sighting && ctx.sightings.stamp()}
          </p>
        )}
      </div>
      <ol className="cast">
        {w.actors.map((a, i) => (
          <li key={i} style={vars({ "--i": i })}>
            <Img src={a.face} size="h632" className="face" />
            <span className="rank">
              {a.rank}
              {tied(a.rank) && (
                <>
                  {" "}
                  <span className="tie">tie</span>
                </>
              )}
            </span>
            <b className="disp an">{a.name}</b>
            <span className="alogs">
              <span className="disp count" data-to={a.logs} /> logs
            </span>
            <span className="tf">
              Top film: <b>{a.topFilm.title}</b> <span className="tl">({a.topFilm.logs})</span>
            </span>
            <span className="meta">
              <span>{a.films} films ·</span> <span>{a.members} members</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Rate({ w, ctx }: SlideProps) {
  const r = w.rate;
  const whole = Math.floor(r.stars);
  const label = starLabel(r.stars);
  return (
    <section className="rate" data-reveal="">
      <Heading>{title(w, ctx, "rate")}</Heading>
      <div className="rwrap">
        <div className="rmain">
          <p className="stars" role="img" aria-label={`${label} stars`}>
            {Array.from({ length: Math.ceil(r.stars) }, (_, k) => (
              <svg key={k} className="star" style={vars({ "--k": k })} viewBox="0 0 24 24" aria-hidden="true">
                <path d={STAR} clipPath={k >= whole ? "url(#hhalf)" : undefined} />
              </svg>
            ))}
          </p>
          <p className="rlead">
            <BigCount to={r.count}>
              {label}-star ratings, {((r.count / r.ratings) * 100).toFixed(1)}% of all {num(r.ratings)}. They went to {num(r.films)} different films.
            </BigCount>
          </p>
        </div>
        <div className="pf rfilm">
          <Poster film={r.topFilm} size="w342" />
          <span>
            <span className="kick">Most {label}-star ratings</span>
            <b className="disp">{r.topFilm.title}</b>
            {r.topFilm.count} of its {r.topFilm.ratings} ratings
          </span>
        </div>
      </div>
    </section>
  );
}

function StarAxis() {
  return (
    <div className="axis" aria-hidden="true">
      {STAR_VALUES.map((v) => (
        <span key={v}>{starLabel(v)}</span>
      ))}
    </div>
  );
}

function Camps({ ratings, low, high }: { ratings: number[]; low: number; high: number }) {
  return (
    <>
      <span>{ratings.length} members ·</span>{" "}
      <span>
        {ratings.filter((r) => r <= low).length} at ≤{low}★
      </span>{" "}
      <span>
        · {ratings.filter((r) => r >= high).length} at ≥{high}★
      </span>
    </>
  );
}

function Divisive({ w, ctx }: SlideProps) {
  const [hero, ...rest] = w.divisive;
  if (!hero) throw new Error("divisive: empty");
  const { minRaters, low, high } = w.rules.divisive;
  return (
    <section className="divisive" data-reveal="">
      <div className="dvhead">
        <Heading kicker="Most divisive">{title(w, ctx, "divisive")}</Heading>
        <p className="sub">
          {w.year} releases rated by {minRaters} or more members, ranked by how evenly they split into two camps: {low} star{low === 1 ? "" : "s"} or
          less, and {high} or more. One dot is one member; hollow dots are the members in between.
        </p>
      </div>
      <div className="dvwrap">
        <div className="dvhero">
          <Poster film={hero} size="w342" />
          <div className="dvtext">
            <span className="rank">1</span>
            <p className="disp dvtitle">{hero.title}</p>
            <p className="meta">
              <Camps ratings={hero.ratings} low={low} high={high} />
            </p>
            <Dots ratings={hero.ratings} size="lg" low={low} high={high} />
            <StarAxis />
          </div>
        </div>
        <div className="dvlist">
          <ol aria-label={`Ranks 2 to ${w.divisive.length}`}>
            {rest.map((f, i) => (
              <li key={f.slug} style={vars({ "--i": i })}>
                <span className="rank">{i + 2}</span>
                <Poster film={f} size="w154" />
                <span className="dt">
                  <b className="disp">{f.title}</b>
                  <span className="meta">
                    <Camps ratings={f.ratings} low={low} high={high} />
                  </span>
                </span>
                <Dots ratings={f.ratings} size="sm" low={low} high={high} />
              </li>
            ))}
          </ol>
          <div className="axrow" aria-hidden="true">
            <span />
            <span />
            <span />
            <StarAxis />
          </div>
        </div>
      </div>
    </section>
  );
}

function Lb({ w, ctx }: SlideProps) {
  const l = w.lb;
  const values = [...l.more, ...l.less].flatMap((f) => [f.ours, f.letterboxd]);
  const lo = Math.floor(Math.min(...values) * 2) / 2;
  const hi = Math.ceil(Math.max(...values) * 2) / 2;
  const pos = (v: number) => (v - lo) / (hi - lo);
  const row = (f: (typeof l.more)[number], i: number) => {
    const gap = f.ours - f.letterboxd;
    return (
      <li key={f.slug} style={vars({ "--a": pos(f.letterboxd).toFixed(4), "--b": pos(f.ours).toFixed(4), "--i": i + 1 })} className={gap > 0 ? "up" : "down"}>
        <Poster film={f} size="w154" />
        <span className="lt">
          <b className="disp">{f.title}</b>
          <span className="meta">{f.members} members</span>
        </span>
        <span className="track" role="img" aria-label={`Us ${f.ours.toFixed(2)}, Letterboxd ${f.letterboxd.toFixed(2)}`}>
          <i className="ln" />
          <i className="lbd" />
          <i className="usd" />
        </span>
        <span className="gap">
          {gap > 0 ? "+" : "−"}
          {Math.abs(gap).toFixed(2)}
        </span>
      </li>
    );
  };
  const ticks = Array.from({ length: Math.round((hi - lo) / 0.5) + 1 }, (_, k) => lo + k * 0.5);
  return (
    <section className="lbvs lbnew" data-reveal="">
      <div className="lbhead">
        <p className="kick">{w.year} releases</p>
        <Heading>{title(w, ctx, "lb")}</Heading>
      </div>
      <div className="lbwrap">
        <div className="lbmain">
          <p className="lblead">
            <span className="disp big">
              <span className="count" data-to={l.below} /> of {l.films}
            </span>
            <span>films rated by {w.rules.lbMinRaters} or more members got a lower average from us than on Letterboxd.</span>
          </p>
          <p className="lbkey">
            <span>
              <i className="usd" />
              Us
            </span>
            <span>
              <i className="lbd" />
              Letterboxd
            </span>
          </p>
        </div>
        <div className="lblist">
          <h3 className="lbsub">We liked it more</h3>
          <ol>{l.more.map(row)}</ol>
          <h3 className="lbsub">We liked it less</h3>
          <ol>{l.less.map((f, i) => row(f, i + l.more.length))}</ol>
          <div className="lbaxis" aria-hidden="true">
            <span />
            <span />
            <span className="tk">
              {ticks.map((t) => (
                <span key={t} style={vars({ "--p": pos(t).toFixed(4) })}>
                  {t}
                </span>
              ))}
            </span>
            <span />
          </div>
        </div>
      </div>
    </section>
  );
}

function Hater({ w, ctx }: SlideProps) {
  const [hero, ...rest] = w.hater;
  if (!hero) throw new Error("hater: empty");
  const top = Math.max(...hero.ratings);
  return (
    <section className="hater" data-reveal="">
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
        <clipPath id="hhalf" clipPathUnits="userSpaceOnUse">
          <rect width="12" height="24" />
        </clipPath>
      </svg>
      <div className="hhead">
        <Heading>{title(w, ctx, "hater")}</Heading>
        <p className="sub">
          {w.year} releases, low ratings weighted by how many members watched it. Minimum {w.rules.rankedMinMembers} members.
        </p>
      </div>
      <div className="hwrap">
        <div className="hhero">
          <Poster film={hero} size="w342" />
          <div className="htext">
            <p className="disp htitle">{hero.title}</p>
            <p className="hbig">
              <span className="disp big">{hero.avg.toFixed(2)}</span>
              <span>
                average. {hero.members} members watched it and {hero.ratings.length} rated it. Nobody went above {starLabel(top)} stars.
              </span>
            </p>
          </div>
          <ol className="hstars" aria-label={`Every member rating of ${hero.title}`}>
            {[...hero.ratings]
              .sort((a, b) => b - a)
              .map((v, k) => (
                <StarRow key={k} value={v} k={k} />
              ))}
          </ol>
        </div>
        <div className="hlist">
          <h3 className="hsub">Also hated</h3>
          <ol aria-label={`Ranks 2 to ${w.hater.length}`}>
            {rest.map((f, i) => (
              <li key={f.slug}>
                <span className="rank">{i + 2}</span>
                <Poster film={f} size="w154" />
                <span className="ht">
                  <b className="disp">{f.title}</b>
                  <span className="meta">{f.members} members watched</span>
                </span>
                <span className="havg">
                  <b className="disp">{f.avg.toFixed(2)}</b> avg
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Foty({ w, ctx }: SlideProps) {
  const [winner, ...rest] = w.foty;
  if (!winner) throw new Error("foty: empty");
  // Built in rank order so the stamps number in rank order, then reversed for the countdown.
  const run = rest
    .map((f, i) => (
      <li key={f.slug} style={vars({ "--c": rest.length - i })}>
        <span className="rank">{i + 2}</span>
        <Poster film={f} size="w185" />
        <span className="ft">
          <b className="disp">{f.title}</b>
          <span className="meta">
            <span>{f.avg.toFixed(2)} avg ·</span> <span>{f.members} members</span>
            {ctx.sightings.at(f.slug)}
          </span>
        </span>
      </li>
    ))
    .reverse();
  const high = winner.ratings.filter((r) => r >= 4.5).length;
  return (
    <section className="foty" data-reveal="">
      <div className="fhead">
        <Heading>{title(w, ctx, "foty")}</Heading>
        <p className="sub">
          {w.year} releases, high ratings weighted by how many members watched. Minimum {w.rules.rankedMinMembers} members.
        </p>
      </div>
      <div className="fwrap">
        <ol className="frun" reversed aria-label={`Ranks ${w.foty.length} to 2`}>
          {run}
        </ol>
        <div className="fwin">
          <Poster film={winner} size="w500" />
          <div className="fwt">
            <span className="disp tag">No. 1</span>
            <p className="disp winner">{winner.title}</p>
            <p className="fbig">
              <span className="disp big">
                <span className="count" data-to={winner.avg.toFixed(2)} data-dp="2" />
              </span>
              <span>
                average. {winner.members} members watched it, {winner.ratings.length} rated it, and {high} gave it 4½ or 5 stars.
              </span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Thanks({ w, ctx }: SlideProps) {
  const { pairs, closing } = ctx.edition.thanks;
  return (
    <section className="outro thanks" data-reveal="">
      <div className="fall" aria-hidden="true" />
      <div className="tscrim" />
      <h2 className="disp ttitle">{title(w, ctx, "thanks")}</h2>
      <div className="trems">
        <p className="trem" style={vars({ "--k": 0 })}>
          {pairs.map(([a, b], i) => (
            <span key={i} className="tl">
              {i === 0 ? "From " : ""}
              <cite>{a}</cite> to <cite>{b}</cite>
              {i < pairs.length - 1 ? "," : ""}
            </span>
          ))}
        </p>
        <p className="trem" style={vars({ "--k": 1 })}>
          {closing(w)}
        </p>
      </div>
    </section>
  );
}

export const SLIDES = [Hours, Ratings, Rewatch, Heat, When, Days, Opening, Decades, Genres, Lang, Solo, Directors, Actors, Rate, Divisive, Lb, Hater, Foty, Thanks];
