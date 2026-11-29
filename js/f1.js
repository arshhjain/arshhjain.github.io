/* DWG 003: one real race per stop, drawn as a lap chart. main.js owns the detent and writes --f1x
   (0 Monaco, 1 Hungaroring, 2 Spa, 3 Las Vegas, 4 ranking). Between stops the lines morph from one race into the
   next, so Monaco's near-parallel parade twists into the Las Vegas braid. Once a stop settles, its on-track passes
   (V2 rule, from f1/laps.json) pop in left to right and the tally counts them up. */
(() => {
  const sec = document.getElementById("f1");
  if (!sec) return;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const STOPS = JSON.parse($("f1Stops").textContent);
  const MODELS = JSON.parse($("f1Models").textContent);
  const lines = [...sec.querySelectorAll(".f1-line")];
  const svg = $("f1Chart"), num = $("f1Num"), raceEl = $("f1Race"), avgEl = $("f1Avg");
  const WIN = 12;
  const LAST = 3, SAMPLES = 140, SLOTS = 20, DRAW_MS = 1500, MARK_MS = 1400;
  const PAD = { l: 34, r: 44, t: 8, b: 24 };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  let charts = null, W = 0, H = 0;
  let visible = false, raf = 0, lineOn = -1, ended = null;
  let drawStart = -1, landed = -1, landedAt = 0;
  let paths = [], labels = [], marksG = null, scG = null, winG = null, headG = null, headTxt = null, hl = null, hot = -1, marks = [], clipRect = null, axis = {};

  /* ---------- data: each race becomes 20 sampled position lines, slot 0 = winner ---------- */
  function prepare(race) {
    const nLaps = race.laps.length, nd = race.drivers.length;
    const pos = Array.from({ length: nd }, () => new Float32Array(nLaps).fill(NaN));
    race.laps.forEach((lap, j) => lap.o.forEach((d, r) => { pos[d][j] = r; }));
    const lastLap = pos.map((p) => { let j = nLaps - 1; while (j > 0 && isNaN(p[j])) j -= 1; return j; });
    const order = [...Array(nd).keys()].sort((a, b) => lastLap[b] - lastLap[a] || pos[a][lastLap[a]] - pos[b][lastLap[b]]);
    const slots = order.slice(0, SLOTS).map((d) => {
      const p = pos[d], end = lastLap[d];
      let first = 0; while (first < end && isNaN(p[first])) first += 1;
      const s = new Float32Array(SAMPLES + 1);
      for (let i = 0; i <= SAMPLES; i += 1) {
        const at = Math.min(end, Math.max(first, (i / SAMPLES) * (nLaps - 1)));
        const j = Math.floor(at), f = at - j;
        const a = isNaN(p[j]) ? p[end] : p[j], b = j + 1 <= end && !isNaN(p[j + 1]) ? p[j + 1] : a;
        s[i] = a + (b - a) * f;
      }
      return { code: race.drivers[d], s, end: end / (nLaps - 1), finished: end >= nLaps - 4 };
    });
    while (slots.length < SLOTS) slots.push({ code: "", s: new Float32Array(SAMPLES + 1).fill(SLOTS - 1), end: 0, finished: false });
    const passes = [];
    const lapMark = new Array(nLaps).fill(0);
    race.laps.forEach((lap, j) => {
      lapMark[j] = passes.length;
      lap.x.forEach(([g]) => passes.push({ u: (j - 0.5) / (nLaps - 1), r: (pos[g][j - 1] + pos[g][j]) / 2 }));
    });
    /* the busiest WIN-lap stretch after the opening laps (ties: nearer mid-race) is what the model replays */
    const per = race.laps.map((l) => l.x.length);
    let win = [1, Math.min(nLaps - 1, WIN)], best = -1;
    for (let a0 = 5; a0 + WIN <= nLaps; a0 += 1) {
      let sum = 0;
      for (let k = 0; k < WIN; k += 1) sum += per[a0 + k];
      const score = sum * 1000 - Math.abs(a0 + WIN / 2 - nLaps / 2);
      if (score > best) { best = score; win = [a0, a0 + WIN - 1]; }
    }
    /* neutralised laps (SC, VSC, red flag) as spans; lap j covers the stretch from index j-1 to j */
    const sc = [];
    race.laps.forEach((lap, j) => {
      if (!lap.s || !j) return;
      const u0 = (j - 1) / (nLaps - 1), u1 = j / (nLaps - 1), last = sc[sc.length - 1];
      if (last && Math.abs(last[1] - u0) < 1e-9) last[1] = u1; else sc.push([u0, u1]);
    });
    return { race, slots, passes, sc, lapMark, win, laps: race.laps[nLaps - 1].n };
  }

  /* ---------- geometry ---------- */
  const X = (u) => PAD.l + u * (W - PAD.l - PAD.r);
  const Y = (r) => PAD.t + (r / (SLOTS - 1)) * (H - PAD.t - PAD.b);

  function build() {
    const box = svg.getBoundingClientRect();
    W = Math.max(200, Math.round(box.width)); H = Math.max(120, Math.round(box.height));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const defs = el("defs", {}, svg);
    const clip = el("clipPath", { id: "f1Clip" }, defs);
    clipRect = el("rect", { x: 0, y: -10, width: 0, height: H + 20 }, clip);

    const grid = el("g", { class: "f1-grid" }, svg);
    for (const p of [1, 5, 10, 15, 20]) {
      el("line", { x1: PAD.l, x2: W - PAD.r, y1: Y(p - 1), y2: Y(p - 1) }, grid);
      el("text", { class: "f1-ax", x: PAD.l - 8, y: Y(p - 1) + 3.5, "text-anchor": "end" }, grid).textContent = "P" + p;
    }
    for (let q = 0; q <= 4; q += 1) el("line", { class: "v", x1: X(q / 4), x2: X(q / 4), y1: PAD.t - 4, y2: H - PAD.b + 4 }, grid);
    el("text", { class: "f1-ax", x: PAD.l, y: H - 6 }, grid).textContent = "LAP 1";
    axis.end = el("text", { class: "f1-ax", x: W - PAD.r, y: H - 6, "text-anchor": "end" }, grid);

    winG = el("g", { class: "f1-win" }, svg);
    scG = el("g", { class: "f1-sc" }, svg);
    const g = el("g", { "clip-path": "url(#f1Clip)" }, svg);
    /* hovering never reorders the lines (moving the hovered element swallows its pointerleave); an orange copy is drawn on top instead */
    paths = Array.from({ length: SLOTS }, (_, i) => {
      const p = el("path", { class: "f1-ln" + (i === 0 ? " win" : "") }, g);
      p.addEventListener("pointerenter", () => setHot(i));
      p.addEventListener("pointerleave", () => { if (hot === i) setHot(-1); });
      return p;
    });
    hl = el("path", { class: "f1-hl" }, g);
    svg.onpointerleave = () => setHot(-1);
    hot = -1;
    marksG = el("g", { class: "f1-marks" }, svg);
    const lg = el("g", { class: "f1-codes" }, svg);
    labels = Array.from({ length: SLOTS }, () => el("text", { class: "f1-code", x: W - PAD.r + 6 }, lg));
    headG = el("g", { class: "f1-head" }, svg);
    el("line", { y1: PAD.t - 6, y2: H - PAD.b + 4 }, headG);
    headTxt = el("text", { y: PAD.t - 9, "text-anchor": "middle" }, headG);
    /* drag anywhere on the chart to move the playhead; the model replays from that lap */
    const toLap = (ev) => {
      const r = svg.getBoundingClientRect(), u = ((ev.clientX - r.left) * (W / r.width) - PAD.l) / (W - PAD.l - PAD.r);
      return Math.round(Math.max(0, Math.min(1, u)) * (charts[landed].race.laps.length - 1) + 0.5);
    };
    let dragging = false;
    svg.onpointerdown = (ev) => {
      if (landed < 0 || landed !== modelI || reduceMotion) return;
      dragging = true; svg.setPointerCapture(ev.pointerId); playFrom(toLap(ev), performance.now()); runCars();
    };
    svg.onpointermove = (ev) => { if (dragging) { playFrom(toLap(ev), performance.now()); runCars(); } };
    svg.onpointerup = svg.onpointercancel = () => { dragging = false; };
  }

  function setHot(i) {
    if (hot >= 0) labels[hot].classList.remove("hot");
    hot = i;
    hl.classList.toggle("on", i >= 0);
    if (i >= 0) { labels[i].classList.add("hot"); hl.setAttribute("d", paths[i].getAttribute("d")); }
  }

  /* ---------- circuit model on a canvas: real heights (×3), raised from flat when a stop lands ----------
     Each point carries its left/right road edge at ground level (iso-projected, viewBox 252×150 units) and its full
     lift. Segments are painted back to front by ground depth: two walls down to a base slab, then the road. Main
     braking zones (from the lap sim) are drawn orange on the road. The model canvas is repainted only while it
     rises; the cars live on a transparent canvas stacked on top, so steady state redraws six dots a frame. */
  const BASE = 3.5, RISE_MS = 1500, VB_W = 252, VB_H = 150;
  const cv = $("f1Model"), cx = cv.getContext("2d");
  const cvCars = $("f1Cars"), cc = cvCars.getContext("2d");
  const fit = { s: 1, x: 0, y: 0 };
  let modelI = -1, riseFrom = 0, rise = 0, snapFor = -1, dpr = 1, ink = "#111", paper = "#fff", accent = "#f40", mid = "#888";
  const order = MODELS.map((m) => {
    const n = m.pts.length;
    return [...Array(n).keys()].sort((a, b) => {
      const da = m.pts[a][1] + m.pts[a][3] + m.pts[(a + 1) % n][1] + m.pts[(a + 1) % n][3];
      const db = m.pts[b][1] + m.pts[b][3] + m.pts[(b + 1) % n][1] + m.pts[(b + 1) % n][3];
      return da - db;
    });
  });
  const bounds = MODELS.map((m) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of m.pts) {
      x0 = Math.min(x0, q[0], q[2]); x1 = Math.max(x1, q[0] + 4, q[2] + 4);
      y0 = Math.min(y0, q[1] - q[4], q[3] - q[4]); y1 = Math.max(y1, q[1] + BASE + 7, q[3] + BASE + 7);
    }
    return [x0, y0, x1, y1];
  });
  /* zone membership per segment: ±ZONE_W points around each braking-zone centre */
  const ZONE_W = 7;
  const zoneSeg = MODELS.map((m) => {
    const n = m.pts.length, z = new Uint8Array(n);
    m.zones.forEach((c) => { for (let k = -ZONE_W; k <= ZONE_W; k += 1) z[(c + k + n) % n] = 1; });
    return z;
  });
  function sizeCanvas() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = cvCars.width = w; cv.height = cvCars.height = h; snapFor = -1; }
    /* the model keeps its proportions and is centred in whatever box the layout gives it */
    /* each track is fitted to its own outline (walls, full lift and shadow included), centred below a strip
       reserved for the lap/speed readout, so narrow layouts like Monaco fill the space as well as wide ones */
    const top = 20 * dpr, pad = 6 * dpr, bb = bounds[Math.max(0, modelI)];
    fit.s = Math.min((w - 2 * pad) / (bb[2] - bb[0]), (h - top - pad) / (bb[3] - bb[1]));
    fit.x = (w - (bb[2] - bb[0]) * fit.s) / 2 - bb[0] * fit.s;
    fit.y = top + (h - top - pad - (bb[3] - bb[1]) * fit.s) / 2 - bb[1] * fit.s;
    const cs = getComputedStyle(sec);
    ink = cs.getPropertyValue("--ink").trim() || ink; paper = cs.getPropertyValue("--paper").trim() || paper;
    accent = cs.getPropertyValue("--accent").trim() || accent;
    mid = `color-mix(in srgb, ${ink} 42%, ${paper})`;
  }
  /* while rising (0 < r < 1) every other segment is painted and seams aren't stroked: half the work, and the
     difference doesn't show in motion; the final frame is painted at full detail */
  function paintModel(g, i, r) {
    const m = MODELS[i], p = m.pts, n = p.length, zs = zoneSeg[i];
    const draft = r > 0 && r < 1, step = draft ? 2 : 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(fit.s, 0, 0, fit.s, fit.x, fit.y);
    g.lineJoin = "round";
    g.globalAlpha = 0.07; g.fillStyle = ink; g.beginPath();
    for (let j = 0; j < n; j += 1) {
      const a = p[j], b = p[(j + 1) % n];
      g.moveTo(a[0] + 4, a[1] + BASE + 7); g.lineTo(b[0] + 4, b[1] + BASE + 7); g.lineTo(b[2] + 4, b[3] + BASE + 7); g.lineTo(a[2] + 4, a[3] + BASE + 7);
    }
    g.fill(); g.globalAlpha = 1;
    g.lineWidth = 0.5;
    for (const j of order[i]) {
      if (draft && j % 2) continue;
      const a = p[j], b = p[(j + step) % n], ha = a[4] * r, hb = b[4] * r;
      g.fillStyle = g.strokeStyle = mid;
      for (const [x0, y0, x1, y1] of [[a[0], a[1], b[0], b[1]], [a[2], a[3], b[2], b[3]]]) {
        g.beginPath(); g.moveTo(x0, y0 - ha); g.lineTo(x1, y1 - hb); g.lineTo(x1, y1 + BASE); g.lineTo(x0, y0 + BASE); g.closePath(); g.fill(); if (!draft) g.stroke();
      }
      g.fillStyle = g.strokeStyle = zs[j] ? accent : paper;
      g.beginPath(); g.moveTo(a[0], a[1] - ha); g.lineTo(b[0], b[1] - hb); g.lineTo(b[2], b[3] - hb); g.lineTo(a[2], a[3] - ha); g.closePath(); g.fill(); if (!draft) g.stroke();
    }
  }

  /* ---------- cars: the busiest stretch of the real race, replayed on the model ----------
     MODELS[i].t / .v are a lap simulation on the real geometry and gradients (cornering grip with downforce,
     power-limited acceleration, braking): cumulative lap time and km/h per point. Each race lap plays as one lap of
     the model in LAP_VIS seconds, starting at the stretch of the race with the most passes (charts[i].win), with a
     playhead on the chart showing where we are. Every real pass of a lap (its orange dot in the chart) is replayed
     there: the follower of a pair in the pack takes the car ahead in one of the main braking zones, labelled with the
     two real drivers, and the dot on the chart pulses. The pack is six generic cars at fixed time gaps, so it
     compresses under braking and stretches on the straights; the playhead can be dragged to replay any lap. */
  const LAP_VIS = 4.5, SLOTS_S = [0, 0.7, 1.5, 2.1, 3.0, 3.8], NC = SLOTS_S.length, FLASH_MS = 1500;
  let carT0 = 0, carRaf = 0, lastTau = 0, play = 8, passS = 3, playJ0 = 1, lastJ = -1, wrapAt = 0;
  let off = [], passes = [], pending = [], flash = [];
  function carPos(m, tau, lift) {
    const t = m.t, n = t.length;
    tau = ((tau % m.lap) + m.lap) % m.lap;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const md = (lo + hi + 1) >> 1; if (t[md] <= tau) lo = md; else hi = md - 1; }
    const j = (lo + 1) % n, span = (j ? t[j] : m.lap) - t[lo], f = span > 0 ? (tau - t[lo]) / span : 0;
    const a = m.pts[lo], b = m.pts[j];
    const L = (u, v) => u + (v - u) * f;
    const lx = L(a[0], b[0]), ly = L(a[1], b[1]), rx = L(a[2], b[2]), ry = L(a[3], b[3]), h = L(a[4], b[4]) * rise;
    return [(lx + rx) / 2 + (lx - rx) / 2 * lift, (ly + ry) / 2 + (ly - ry) / 2 * lift - h, L(m.v[lo], m.v[j])];
  }
  /* start (or restart) playback at race lap index j */
  function playFrom(j, now) {
    const c = charts && charts[modelI];
    if (!c) return;
    const nL = c.race.laps.length;
    playJ0 = Math.max(1, Math.min(nL - 1, j));
    wrapAt = playJ0 <= c.win[1] ? c.win[1] : nL - 1;     /* inside the stretch: loop it; dragged past it: run to the flag */
    carT0 = now; lastTau = 0; lastJ = -1;
    off = SLOTS_S.slice(); passes = []; pending = []; flash = new Array(NC).fill(null);
  }
  function lapNow(m, tau) { return playJ0 + Math.floor(tau / m.lap); }
  function queueLap(c, m, j) {
    const xs = c.race.laps[j].x, Z = Math.max(1, m.zones.length);
    xs.forEach(([g, l], k) => pending.push({ zone: m.zones[k % Z], pair: Math.floor(k / Z) % (NC - 1),
      who: `${c.race.drivers[g]} ▸ ${c.race.drivers[l]}`, mark: c.lapMark[j] + k, born: j }));
  }
  function stepPasses(c, m, tau, now) {
    const byOff = [...Array(NC).keys()].sort((a, b) => off[a] - off[b]);
    pending = pending.filter((ev) => {
      if (lapNow(m, tau) - ev.born > 1) return false;                         /* missed its window: drop it */
      const ahead = byOff[ev.pair], c2 = byOff[ev.pair + 1];
      if (passes.some((p) => p.a === ahead || p.b === ahead || p.a === c2 || p.b === c2)) return true;
      const tz = m.t[ev.zone] - passS / 2;
      const k0 = Math.floor((lastTau - off[c2] - tz) / m.lap), k1 = Math.floor((tau - off[c2] - tz) / m.lap);
      if (k0 === k1) return true;                                                /* hasn't reached this zone yet */
      passes.push({ a: ahead, b: c2, from: tau, oa: off[ahead], ob: off[c2], who: ev.who, mark: ev.mark });
      return false;
    });
    passes = passes.filter((p) => {
      const u = Math.min(1, (tau - p.from) / passS), e = u * u * (3 - 2 * u);
      off[p.a] = p.oa + (p.ob - p.oa) * e;
      off[p.b] = p.ob + (p.oa - p.ob) * e;
      p.side = Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.9;
      if (u > 0.5 && !p.flashed) { p.flashed = true; flash[p.b] = { until: now + FLASH_MS, who: p.who }; pulseMark(p.mark); }
      return u < 1;
    });
  }
  function frameCars(now) {
    const m = MODELS[modelI];
    if (!m) return;
    const key = rise === 0 ? modelI : rise >= 1 ? modelI + 0.5 : -1;   /* flat, risen, or mid-rise (always repaint) */
    if (key < 0 || snapFor !== key) { paintModel(cx, modelI, rise); snapFor = key; }
    cc.setTransform(1, 0, 0, 1, 0, 0);
    cc.clearRect(0, 0, cvCars.width, cvCars.height);
    const c = charts && charts[modelI], live = c && landed === modelI && !reduceMotion;
    let tau = live ? ((now - carT0) / 1000) * play : 0;
    let j = lapNow(m, tau);
    if (live && j > wrapAt) { playFrom(c.win[0], now); tau = 0; j = playJ0; }
    if (live) {
      if (j !== lastJ) { for (let q = Math.max(playJ0, lastJ + 1); q <= j; q += 1) queueLap(c, m, q); lastJ = j; }
      stepPasses(c, m, tau, now);
      setPlayhead(c, j - 1 + (tau % m.lap) / m.lap);
    }
    lastTau = tau;
    cc.setTransform(fit.s, 0, 0, fit.s, fit.x, fit.y);
    const lead = off.indexOf(Math.min(...off));
    const drawn = [...Array(NC).keys()].sort((a, b) => off[b] - off[a]);
    let leadV = 0;
    const tags = [];
    for (const k of drawn) {
      const ps = passes.find((p) => p.b === k);
      const [x, y, v] = carPos(m, tau - off[k], ps ? ps.side : 0);
      if (k === lead) leadV = v;
      const f = flash[k] && flash[k].until > now ? flash[k] : null;
      cc.beginPath(); cc.arc(x, y, k === lead ? 2.6 : 2.1, 0, Math.PI * 2);
      cc.fillStyle = f ? accent : ink; cc.fill();
      cc.lineWidth = 0.9; cc.strokeStyle = paper; cc.stroke();
      if (f) {
        const left = (f.until - now) / FLASH_MS;
        cc.beginPath(); cc.arc(x, y, 2.6 + (1 - left) * 6, 0, Math.PI * 2);
        cc.strokeStyle = accent; cc.lineWidth = 0.7; cc.globalAlpha = left; cc.stroke(); cc.globalAlpha = 1;
        tags.push([x, y, f.who, left]);
      }
    }
    /* labels in screen pixels so text stays crisp and readable at any model size */
    cc.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fs = Math.max(10, Math.min(13, Math.round(cv.height / dpr * 0.06)));
    cc.font = `600 ${fs}px "IBM Plex Mono", monospace`;
    for (const [x, y, who, left] of tags) {
      const sx = (x * fit.s + fit.x) / dpr, sy = Math.max(20 + fs + 2, (y * fit.s + fit.y) / dpr - 10);   /* never over the readout */
      const w = cc.measureText(who).width;
      cc.globalAlpha = Math.min(1, left * 2.5);
      const lx = Math.max(2, Math.min(cv.width / dpr - w - 6, sx - w / 2));   /* and never off either side */
      cc.fillStyle = paper; cc.fillRect(lx - 4, sy - fs, w + 8, fs + 5);
      cc.fillStyle = accent; cc.fillText(who, lx, sy);
      cc.globalAlpha = 1;
    }
    cc.fillStyle = ink; cc.globalAlpha = 0.75;
    const lapTxt = live ? `LAP ${c.race.laps[Math.min(j, c.race.laps.length - 1)].n} · ` : "";
    cc.fillText(`${lapTxt}${Math.round(leadV)} km/h`, 4, fs + 2); cc.globalAlpha = 1;
  }
  function carLoop(now) {
    carRaf = 0;
    if (riseFrom && !reduceMotion) rise = Math.min(1, 1 - Math.pow(1 - Math.min(1, (now - riseFrom) / RISE_MS), 3));
    else if (!reduceMotion) rise = 0;
    frameCars(now);
    if (visible && !ended && !reduceMotion) carRaf = requestAnimationFrame(carLoop);
  }
  const runCars = () => { if (!carRaf) carRaf = requestAnimationFrame(carLoop); };
  function showModel(i) {
    if (i === modelI) return;
    modelI = i;
    const m = MODELS[i];
    play = m.lap / LAP_VIS;
    passS = Math.max(2.2, Math.min(10, 0.7 * play));
    sizeCanvas();
    off = SLOTS_S.slice(); passes = []; pending = []; flash = new Array(NC).fill(null);
    snapFor = -1;
    rise = reduceMotion ? 1 : 0;   /* shown flat while the chart morphs; settle() raises it once the stop lands */
    riseFrom = 0;
    runCars();
  }
  function raiseModel(i) {
    if (i !== modelI || reduceMotion) return;
    if (!riseFrom) riseFrom = performance.now();
    playFrom(charts[i].win[0], performance.now());
    runCars();
  }
  new ResizeObserver(() => { if (modelI >= 0) { sizeCanvas(); snapFor = -1; runCars(); } }).observe(cv);

  /* marks, labels and the tally belong to one settled race */
  function settle(i) {
    const c = charts[i];
    marksG.replaceChildren();
    scG.replaceChildren();
    for (const [u0, u1] of c.sc) el("rect", { x: X(u0), y: PAD.t - 4, width: Math.max(1, X(u1) - X(u0)), height: H - PAD.t - PAD.b + 8 }, scG);
    marks = c.passes.map((p) => ({ u: p.u, e: el("circle", { class: "f1-pass", cx: X(p.u), cy: Y(p.r), r: 4 }, marksG) }));
    winG.replaceChildren();
    const n1 = c.race.laps.length - 1, wx0 = X((c.win[0] - 1) / n1), wx1 = X(c.win[1] / n1);
    el("rect", { x: wx0, y: PAD.t - 4, width: wx1 - wx0, height: H - PAD.t - PAD.b + 8 }, winG);
    /* the label shortens to fit before the "LAP n" axis label at the right end */
    const span = `L${c.race.laps[c.win[0]].n}–${c.race.laps[c.win[1]].n}`;
    const wl = el("text", { x: wx0 + 4, y: H - PAD.b + 16 }, winG);
    const room = W - PAD.r - 52 - (wx0 + 4);
    for (const t of [`BUSIEST STRETCH · ${span} · DRAG TO REPLAY ANY LAP`, `BUSIEST STRETCH · ${span}`, span]) {
      wl.textContent = t;
      if (wl.getComputedTextLength() <= room) break;
    }
    const roomy = Y(1) - Y(0) >= 9.5;   /* below ~10px per row the driver codes would print over each other */
    c.slots.forEach((s, k) => {
      labels[k].textContent = s.finished && roomy ? s.code : "";
      labels[k].setAttribute("y", Y(s.s[SAMPLES]) + 3.5);
    });
    caption(i);
    raiseModel(i);
  }
  function setPlayhead(c, lapF) {
    const n1 = c.race.laps.length - 1, x = X(Math.max(0, Math.min(1, lapF / n1)));
    headG.setAttribute("transform", `translate(${x.toFixed(1)} 0)`);
    headTxt.textContent = `L${c.race.laps[Math.max(1, Math.min(n1, Math.floor(lapF) + 1))].n}`;
  }
  function pulseMark(idx) {
    const mk = marks[idx];
    if (!mk) return;
    mk.e.classList.remove("play"); void mk.e.getBBox(); mk.e.classList.add("play");
  }
  let captioned = -1;
  function caption(i) {
    if (i === captioned) return;
    captioned = i;
    const c = charts[i], s = STOPS[i];
    sec.querySelectorAll(".f1-bg").forEach((g) => g.classList.toggle("on", +g.dataset.stop === i));
    showModel(i);
    raceEl.textContent = `${c.race.circuit} ${c.race.year}`;
    avgEl.innerHTML = `${s.avg.toFixed(1)} a race on average · ${s.rank} of 28 · <b>${s.verdict}</b>`;
    axis.end.textContent = `LAP ${c.laps}`;
  }

  function pathFor(a, b, k, m) {
    const sa = charts[a].slots[k], sb = charts[b].slots[k];
    const last = Math.round((m < 0.5 ? sa.end : sb.end) * SAMPLES);
    let d = "";
    for (let i = 0; i <= last; i += 1) {
      const r = sa.s[i] + (sb.s[i] - sa.s[i]) * m;
      d += `${i ? "L" : "M"}${X(i / SAMPLES).toFixed(1)} ${Y(r).toFixed(1)}`;
    }
    return d;
  }

  /* ---------- loop ---------- */
  function frame(now) {
    raf = 0;
    const raw = parseFloat(sec.style.getPropertyValue("--f1x")) || 0;
    const x = Math.min(raw, LAST);
    const a = Math.floor(x), b = Math.min(LAST, a + 1), m = x - a;
    const near = Math.round(x);
    const still = Math.abs(x - near) < 0.004;
    let again = false;

    if (charts) {
      if (!W) build();
      if (drawStart < 0 && visible) drawStart = reduceMotion ? now - DRAW_MS : now;
      const reveal = drawStart < 0 ? 0 : Math.min(1, (now - drawStart) / DRAW_MS);
      clipRect.setAttribute("width", (W * (1 - Math.pow(1 - reveal, 3))).toFixed(1));
      if (reveal < 1) again = true;

      for (let k = 0; k < SLOTS; k += 1) paths[k].setAttribute("d", pathFor(a, b, k, m));
      if (hot >= 0) hl.setAttribute("d", paths[hot].getAttribute("d"));

      if (still) {
        if (landed !== near) { landed = near; landedAt = now; settle(near); }
        const since = reduceMotion ? Infinity : now - Math.max(landedAt, drawStart + DRAW_MS * 0.7);
        let n = 0;
        for (const mk of marks) {
          const on = since > mk.u * MARK_MS;
          if (on) n += 1;
          mk.e.classList.toggle("on", on);
        }
        num.textContent = n;
        if (n < marks.length) again = true;
        svg.classList.add("settled");
      } else {
        if (landed !== -1) { landed = -1; svg.classList.remove("settled"); marks.forEach((mk) => mk.e.classList.remove("on")); }
        num.textContent = Math.round(charts[a].passes.length + (charts[b].passes.length - charts[a].passes.length) * m);
        caption(m < 0.5 ? a : b);
      }
    }

    if (near !== lineOn) { lines.forEach((l, i) => l.classList.toggle("on", i === near)); lineOn = near; }
    const end = raw > LAST + 0.5;
    if (end !== ended) { sec.classList.toggle("f1-end", end); ended = end; if (!end) runCars(); }
    if (again && visible) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  const ready = (data) => {
    charts = STOPS.map((s) => prepare(data.find((r) => r.circuit === s.name)));
    kick();
  };
  if (window.F1_LAPS) ready(window.F1_LAPS);
  else fetch("f1/laps.json?v=2611290100").then((r) => r.json()).then(ready).catch(() => sec.classList.add("f1-nodata"));

  new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) { kick(); runCars(); } }).observe(sec);
  new MutationObserver(kick).observe(sec, { attributes: true, attributeFilter: ["style"] });
  /* the chart's box changes with the viewport and with the caption's height, so rebuild on any size change */
  new ResizeObserver(() => {
    const r = svg.getBoundingClientRect();
    if (W && Math.abs(r.width - W) < 1 && Math.abs(r.height - H) < 1) return;
    W = 0; landed = -1; captioned = -1; kick();
  }).observe(svg);
})();
