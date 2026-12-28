(() => {
  const PHONE = matchMedia("(max-width: 719.98px)");
  const MOTION = matchMedia("(prefers-reduced-motion: no-preference)").matches;
  const nf = new Intl.NumberFormat("en-US");
  const DATA = JSON.parse(document.getElementById("wrapped-data").textContent);

  // Poster waterfalls: each falls fast once first on screen. A data-loop fall then cruises while visible;
  // the others ease to a stop and move only with scrolling. Columns wrap over their duplicated half.
  const POSTERS = DATA.posters;
  const SPEEDS = [70, 95, 80, 105, 75, 90, 85], FALL_MS = 4000, EASE_MS = 1600, BOOST = 1.6, SCROLL_K = 0.25;
  const falls = [...document.querySelectorAll(".fall")].map(el => ({ el, loop: el.hasAttribute("data-loop"), visible: false, running: false, cols: [], y: [], t0: null, sy0: 0, last: 0, done: !MOTION }));
  function buildFalls() {
    const n = PHONE.matches ? 4 : 7;
    const html = Array.from({ length: n }, (_, c) => {
      const imgs = POSTERS.filter((_, i) => i % n === c).map(p => `<img class="poster" src="https://image.tmdb.org/t/p/w185${p}" alt="" width="185" height="278" loading="lazy" decoding="async">`).join("");
      return `<div class="col">${imgs}${imgs}</div>`;
    }).join("");
    for (const f of falls) {
      f.el.style.setProperty("--n", n);
      f.el.innerHTML = html;
      f.cols = [...f.el.children];
      f.y = f.cols.map((_, c) => f.y[c] || 0);
      if (f.base) { f.base = f.y.slice(); f.sy0 = scrollY; }
      paintFall(f);
    }
  }
  function paintFall(f) {
    f.cols.forEach((col, c) => {
      const half = col.offsetHeight / 2 || 1;
      col.style.transform = `translateY(${((f.y[c] % half) + half) % half - half}px)`;
    });
  }
  // Pixels per second for column c: the old CSS drift (half the column per SPEEDS[c] seconds), boosted.
  const colSpeed = (f, c) => BOOST * (f.cols[c].offsetHeight / 2) / SPEEDS[c % SPEEDS.length];
  function tickFall(f, now) {
    const dt = Math.min(64, now - (f.last || now)) / 1000;
    f.last = now;
    const t = now - f.t0;
    const ease = t < FALL_MS ? 1 : Math.max(0, 1 - (t - FALL_MS) / EASE_MS) ** 2;
    const k = f.loop ? 1 / BOOST + (1 - 1 / BOOST) * ease : ease;
    f.cols.forEach((_, c) => { f.y[c] += colSpeed(f, c) * k * dt; });
    paintFall(f);
    if (f.loop ? f.visible : k > 0) return requestAnimationFrame(n => tickFall(f, n));
    f.running = false;
    f.last = 0;
    if (!f.loop) { f.done = true; f.sy0 = scrollY; f.base = f.y.slice(); }
  }
  buildFalls();
  PHONE.addEventListener("change", buildFalls);
  if (MOTION) {
    const fallIO = new IntersectionObserver(es => es.forEach(e => {
      const f = falls.find(x => x.el.parentElement === e.target);
      f.visible = e.isIntersecting;
      const start = f.t0 === null ? e.intersectionRatio >= 0.3 : f.loop && f.visible;
      if (start && !f.running) {
        f.t0 ??= performance.now();
        f.running = true;
        requestAnimationFrame(n => tickFall(f, n));
      }
    }), { threshold: [0, 0.3] });
    falls.forEach(f => fallIO.observe(f.el.parentElement));
    let queued = false;
    addEventListener("scroll", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        for (const f of falls) {
          if (!f.done || !f.base) continue;
          const r = f.el.parentElement.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) continue;
          const d = (scrollY - f.sy0) * SCROLL_K;
          f.y = f.base.map((b, c) => b + d * SPEEDS[0] / SPEEDS[c % SPEEDS.length]);
          paintFall(f);
        }
      });
    }, { passive: true });
  }

  // Progress bar fallback for browsers without CSS scroll timelines.
  if (!CSS.supports("animation-timeline: scroll()")) {
    const bar = document.querySelector(".progress"), root = document.documentElement;
    let max = 0, queued = false;
    const measure = () => { max = root.scrollHeight - root.clientHeight; paint(); };
    const paint = () => { queued = false; bar.style.transform = `scaleX(${max > 0 ? root.scrollTop / max : 0})`; };
    addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(paint); } }, { passive: true });
    addEventListener("resize", measure);
    addEventListener("load", measure);
    measure();
  }

  // Generated markup: count-up numbers and the review waffle.
  const fmt = (el, v) => el.dataset.dp ? v.toFixed(+el.dataset.dp) : nf.format(Math.round(v));
  document.querySelectorAll(".count").forEach(el => {
    const text = fmt(el, +el.dataset.to);
    el.innerHTML = `<span class="sr-only">${text}</span><span class="ghost" aria-hidden="true">${text}</span><span class="live" aria-hidden="true">${text}</span>`;
  });
  document.querySelectorAll(".waffle").forEach(w => {
    const on = +w.dataset.on;
    w.innerHTML = Array.from({ length: 100 }, (_, i) => `<i${i < on ? ` class="on" style="--i:${i}"` : ""}></i>`).join("");
  });

  // One count-up curve: a normalised exponential ease-out that lands exactly on 1.
  const DURATION = 1970, K = 11;
  const ease = t => (1 - 2 ** (-K * t)) / (1 - 2 ** -K);
  function countUp(els, done) {
    const targets = els.map(el => [el, el.querySelector(".live"), +el.dataset.to]);
    const start = performance.now();
    const tick = now => {
      const t = Math.min(1, (now - start) / DURATION);
      for (const [el, live, to] of targets) live.textContent = fmt(el, to * ease(t));
      if (t < 1) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  }

  // One reveal mechanism for every section: idle -> playing -> done, set as data-phase.
  if (MOTION) {
    const sections = [...document.querySelectorAll("[data-reveal]")];
    sections.forEach(sec => {
      sec.dataset.phase = "idle";
      sec.querySelectorAll(".count").forEach(el => el.querySelector(".live").textContent = fmt(el, 0));
    });
    // Fires when the section's top passes 60% of the screen, whatever the section's height.
    const io = new IntersectionObserver(entries => {
      for (const { target: sec, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        io.unobserve(sec);
        sec.dataset.phase = "playing";
        const counts = [...sec.querySelectorAll(".count")];
        const done = () => sec.dataset.phase = "done";
        if (counts.length) countUp(counts, done);
        else requestAnimationFrame(done);
      }
    }, { rootMargin: "0px 0px -40% 0px" });
    sections.forEach(sec => io.observe(sec));
  }

  // Heatmap
  const { year: YEAR, days: DAYS, heatNotes: NOTES, heatScale: SCALE } = DATA;
  const escText = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const lbl = (text, x) => text.split("|").map(escText).map((s, k) => k ? `<tspan class="sight-t" x="${x}" dy="12">${s}</tspan>` : s).join("");
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const sec = document.getElementById("heat"), svg = document.getElementById("hsvg"), tip = document.getElementById("htip");
  const utc = md => Date.UTC(YEAR, +md.slice(0, 2) - 1, +md.slice(3));
  const OFF = (new Date(utc("01-01")).getUTCDay() + 6) % 7; // rows run Monday to Sunday
  const slot = md => { const k = (utc(md) - utc("01-01")) / 864e5 + OFF; return { w: Math.floor(k / 7), d: k % 7 }; };
  const bin = members => SCALE.filter(([min]) => members >= min).pop()[2];
  const byDate = new Map(DAYS.map(([md, logs, members]) => [md, { md, logs, members, q: bin(members), ...slot(md) }]));
  const label = md => new Date(utc(md)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

  document.getElementById("legend").innerHTML = "Members who logged " +
    SCALE.map(([, t, q]) => `<span><i style="background:var(--q${q})"></i>${t}</span>`).join("");

  function drawHeat() {
    const vertical = PHONE.matches, weeks = 53;
    let W, H, cell, axisLabels = "", notes = "";
    if (!vertical) {
      const L = 34, T = 18, C = 12, S = 15;
      W = L + weeks * S; H = T + 7 * S + 44;
      cell = ({ w, d }) => [L + w * S, T + d * S, C, C];
      ["Mon", "", "Wed", "", "Fri", "", "Sun"].forEach((t, r) => t && (axisLabels += `<text class="axis" x="0" y="${T + r * S + 10}">${t}</text>`));
      MON.forEach((m, i) => axisLabels += `<text class="axis" x="${L + slot(`${String(i + 1).padStart(2, "0")}-01`).w * S}" y="11">${m}</text>`);
      NOTES.forEach(([a, b, text], k) => {
        const s = slot(a), e = slot(b), x = L + s.w * S, y0 = T + s.d * S, y1 = T + e.d * S + C, gx = x + C + 1.5, ly = T + 7 * S + 14 + (k % 2) * 14;
        const anchor = gx > W - 120 ? "end" : gx < 80 ? "start" : "middle";
        notes += `<g class="note" style="--w:${s.w}"><rect x="${x - 1.5}" y="${y0 - 1.5}" width="${C + 3}" height="${y1 - y0 + 3}" rx="3"></rect><path d="M${gx} ${y1 - 1} V${ly - 10}"></path><text x="${gx}" y="${ly}" text-anchor="${anchor}">${lbl(text, gx)}</text></g>`;
      });
    } else {
      // Phone: weeks run down the page, so the year reads top to bottom.
      const L = 30, T = 16, Sv = Math.max(7, Math.min(13, Math.floor(innerHeight * 0.62 / weeks))), Cv = Sv - 2;
      W = Math.min(innerWidth - 32, 420);
      const Sx = Math.max(Sv, Math.min(26, Math.floor((W - L - 170) / 7))), Cx = Sx - 2;
      H = T + weeks * Sv;
      cell = ({ w, d }) => [L + d * Sx, T + w * Sv, Cx, Cv];
      ["M", "T", "W", "T", "F", "S", "S"].forEach((t, c) => axisLabels += `<text class="axis" x="${L + c * Sx + Cx / 2}" y="10" text-anchor="middle">${t}</text>`);
      MON.forEach((m, i) => axisLabels += `<text class="axis" x="0" y="${T + slot(`${String(i + 1).padStart(2, "0")}-01`).w * Sv + Cv}">${m}</text>`);
      NOTES.forEach(([a, b, text]) => {
        const s = slot(a), e = slot(b), x0 = L + s.d * Sx, x1 = L + e.d * Sx + Cx, y = T + s.w * Sv, lx = L + 7 * Sx + 14;
        notes += `<g class="note" style="--w:${s.w}"><rect x="${x0 - 1.5}" y="${y - 1.5}" width="${x1 - x0 + 3}" height="${Cv + 3}" rx="2"></rect><path d="M${x1 + 1} ${y + Cv / 2} H${lx - 4}"></path><text x="${lx}" y="${y + Cv / 2 + 4}">${lbl(text, lx)}</text></g>`;
      });
    }
    let cells = "";
    for (const day of byDate.values()) {
      const [x, y, w, h] = cell(day);
      cells += `<rect class="c" data-md="${day.md}" style="--w:${day.w};--f:var(--q${day.q})" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"></rect>`;
    }
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.maxWidth = vertical ? `${W}px` : "";
    svg.innerHTML = axisLabels + cells + notes;
  }
  drawHeat();
  PHONE.addEventListener("change", () => { hideTip(); drawHeat(); });

  let active = null;
  const onKey = e => e.key === "Escape" && hideTip();
  function hideTip() {
    if (!active) return;
    active.classList.remove("hot"); active = null; tip.hidden = true;
    removeEventListener("scroll", hideTip); document.removeEventListener("keydown", onKey);
  }
  function showTip(c) {
    const b = c.getBoundingClientRect(), day = byDate.get(c.dataset.md);
    if (!active) { addEventListener("scroll", hideTip, { passive: true }); document.addEventListener("keydown", onKey); }
    active?.classList.remove("hot"); active = c; c.classList.add("hot");
    tip.textContent = `${label(day.md)} · ${day.members} members · ${day.logs} logs`; tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.min(Math.max(8, b.left + b.width / 2 - tw / 2), innerWidth - tw - 8)}px`;
    tip.style.top = `${b.top - th - 8 >= 8 ? b.top - th - 8 : b.bottom + 8}px`;
  }
  svg.addEventListener("pointerover", e => {
    const c = e.target.closest(".c");
    if (c && sec.dataset.phase !== "idle") showTip(c);
    else hideTip();
  });
  svg.addEventListener("pointerleave", e => e.pointerType === "mouse" && hideTip());
})();
