/* FIG 003.1-B: four whole races, one line per car, with the busiest 12 laps replayed on the circuit from real telemetry.
   Choosing a race writes --f1x (0 Monaco, 1 Hungaroring, 2 Spa, 3 Las Vegas) and the lines morph from one to the next. */
fetch("../world.json?v=2612251530").then((r) => r.json()).then(({ models: MODELS }) => {
  const sec = document.getElementById("f1");
  if (!sec) return;
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const STOPS = JSON.parse($("f1Stops").textContent);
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

  /* ---------- cars: every car of the race, from its real telemetry ----------
     MODELS[i].src (built by f1v2/tel/build_telemetry.py from FastF1 telemetry, mirrored by TracingInsights) holds,
     for the shaded stretch of laps, each car's progress around the lap at 1 Hz on the race clock (its real x/y
     projected onto the same reference lap the model is built from), its pit stops, and every on-track pass with the
     moment it happened. The model plays that clock at a speed where one lap takes about LAP_VIS seconds; the chart's
     playhead follows the leader; a pass flashes the passer orange with both drivers' codes, and pulses its dot on
     the chart when the lap-level count has the same pass. */
  const LAP_VIS = 4.5, FLASH_MS = 1500;
  const telData = [], telLoad = [];
  let carT0 = 0, carRaf = 0, clock0 = 0, lastClock = 0, flash = {};
  function loadTel(i) {
    if (!telLoad[i]) {
      telLoad[i] = fetch("../../" + MODELS[i].src).then((r) => r.json()).then((d) => {
        d.rate = d.t1 / (d.laps[1] - d.laps[0] + 1) / LAP_VIS;       /* race seconds per replay second */
        const n = d.cars[0].p.length;
        d.lead = new Float64Array(n);
        for (let k = 0; k < n; k += 1) {
          let best = -Infinity;
          for (const c of d.cars) if (c.p[k] !== null && c.p[k] / 1000 > best) best = c.p[k] / 1000;
          d.lead[k] = best;
        }
        telData[i] = d;
        if (i === modelI) runCars();
        return d;
      });
    }
    return telLoad[i];
  }
  function progAt(car, clk, hz) {
    const x = clk * hz, k = Math.floor(x), f = x - k, a = car.p[k], b = car.p[k + 1];
    if (a === null || a === undefined) return null;
    if (b === null || b === undefined) return f < 0.5 ? a / 1000 : null;
    return (a + (b - a) * f) / 1000;
  }
  function onModel(m, prog) {
    const n = m.pts.length, u = (((prog % 1) + 1) % 1) * n, k = Math.floor(u) % n, f = u - Math.floor(u);
    const a = m.pts[k], b = m.pts[(k + 1) % n], L = (s, t) => s + (t - s) * f;
    return [(L(a[0], b[0]) + L(a[2], b[2])) / 2, (L(a[1], b[1]) + L(a[3], b[3])) / 2 - L(a[4], b[4]) * rise];
  }
  /* the race clock at which the leader starts lap (stretch-relative) target */
  function clockAtLead(d, target) {
    let lo = 0, hi = d.lead.length - 1;
    while (lo < hi) { const md = (lo + hi) >> 1; if (d.lead[md] < target) lo = md + 1; else hi = md; }
    return lo / d.hz;
  }
  /* The chart's x is each car's own lap count, but cars are spread round the track (the midfield runs most of a lap
     behind the leader), so no single car's lap can drive the playhead. Instead the playhead is pinned to the passes:
     it sits on a pass's dot at the moment that pass happens on the map, and moves evenly in time between them. */
  function anchorsFor(d, c) {
    const ns = c.race.laps.map((l) => l.n), di = (code) => c.race.drivers.indexOf(code);
    const leadX = (clk) => {
      const lp = d.lead[Math.min(d.lead.length - 1, Math.round(clk * d.hz))], j = ns.indexOf(d.laps[0] + Math.floor(lp));
      return j - 1 + (lp % 1);
    };
    const pts = [[clockAtLead(d, 0), leadX(clockAtLead(d, 0))]];
    for (const ps of d.passes) {
      const g = di(ps.g), l = di(ps.l);
      let best = null;
      c.race.laps.forEach((lap, j) => {
        if (Math.abs(lap.n - ps.lap) > 1 || !lap.x.some(([a, b]) => a === g && b === l)) return;
        if (best === null || Math.abs(lap.n - ps.lap) < Math.abs(c.race.laps[best].n - ps.lap)) best = j;
      });
      if (best !== null) pts.push([ps.t, best - 0.5]);
    }
    pts.sort((u, v) => u[0] - v[0]);
    /* passes on the same chart lap share one dot column: sweep across that column (about a dot's width) as they happen */
    const byX = {};
    pts.slice(1).forEach((q) => { (byX[q[1]] = byX[q[1]] || []).push(q); });
    for (const grp of Object.values(byX)) {
      if (grp.length > 1) grp.forEach((q, k) => { q[1] += -0.2 + (0.4 * k) / (grp.length - 1); });
    }
    pts.push([d.t1, leadX(d.t1 - 1)]);
    const mono = [];                                         /* keep the playhead moving forward only */
    for (const q of pts) if (!mono.length || (q[0] > mono[mono.length - 1][0] && q[1] > mono[mono.length - 1][1])) mono.push(q);
    return mono;
  }
  function lerpAnch(A, v, from, to) {
    if (v <= A[0][from]) return A[0][to];
    for (let k = 1; k < A.length; k += 1) {
      if (v <= A[k][from]) {
        const f = (v - A[k - 1][from]) / (A[k][from] - A[k - 1][from]);
        return A[k - 1][to] + (A[k][to] - A[k - 1][to]) * f;
      }
    }
    return A[A.length - 1][to];
  }
  function playFrom(j, now) {
    const c = charts && charts[modelI], d = telData[modelI];
    if (!c || !d) return;
    if (!d.anch) d.anch = anchorsFor(d, c);
    clock0 = Math.max(0, Math.min(d.t1, lerpAnch(d.anch, j - 1, 1, 0)));
    carT0 = now; lastClock = clock0; flash = {};
  }
  function pulseFor(c, ps) {
    const di = (code) => c.race.drivers.indexOf(code), g = di(ps.g), l = di(ps.l);
    c.race.laps.forEach((lap, j) => {
      if (Math.abs(lap.n - ps.lap) > 1) return;
      lap.x.forEach(([a, b], k) => { if (a === g && b === l) pulseMark(c.lapMark[j] + k); });
    });
  }
  function frameCars(now) {
    const m = MODELS[modelI];
    if (!m) return;
    const key = rise === 0 ? modelI : rise >= 1 ? modelI + 0.5 : -1;   /* flat, risen, or mid-rise (always repaint) */
    if (key < 0 || snapFor !== key) { paintModel(cx, modelI, rise); snapFor = key; }
    cc.setTransform(1, 0, 0, 1, 0, 0);
    cc.clearRect(0, 0, cvCars.width, cvCars.height);
    const d = telData[modelI], c = charts && charts[modelI];
    if (!d) { loadTel(modelI); return; }
    const live = c && landed === modelI && !reduceMotion;
    let clk = reduceMotion ? d.t1 / 2 : live ? clock0 + ((now - carT0) / 1000) * d.rate : clockAtLead(d, 0);
    if (clk > d.t1) { clk = 0; clock0 = 0; carT0 = now; lastClock = 0; flash = {}; }
    if (live) {
      for (const ps of d.passes) {
        if (ps.t > lastClock && ps.t <= clk) { flash[ps.g] = { until: now + FLASH_MS, who: `${ps.g} ▸ ${ps.l}` }; pulseFor(c, ps); }
      }
    }
    lastClock = clk;
    cc.setTransform(fit.s, 0, 0, fit.s, fit.x, fit.y);
    let leadP = -Infinity, leadCar = null;
    const dots = [], tags = [];
    for (const car of d.cars) {
      const p = progAt(car, clk, d.hz);
      if (p === null) continue;
      if (p > leadP) { leadP = p; leadCar = car; }
      const pit = car.pit.some(([a, b]) => clk >= a && clk <= b);
      dots.push([car, p, pit]);
    }
    for (const [car, p, pit] of dots) {
      const [x, y] = onModel(m, p), lead = car === leadCar;
      const f = flash[car.code] && flash[car.code].until > now ? flash[car.code] : null;
      cc.beginPath(); cc.arc(x, y, lead ? 2.5 : 1.9, 0, Math.PI * 2);
      cc.fillStyle = pit ? paper : f ? accent : ink; cc.fill();
      cc.lineWidth = pit ? 0.8 : 0.7; cc.strokeStyle = pit ? ink : paper; cc.stroke();
      if (f) {
        const left = (f.until - now) / FLASH_MS;
        cc.beginPath(); cc.arc(x, y, 2.5 + (1 - left) * 6, 0, Math.PI * 2);
        cc.strokeStyle = accent; cc.lineWidth = 0.7; cc.globalAlpha = left; cc.stroke(); cc.globalAlpha = 1;
        tags.push([x, y, f.who, left]);
      }
    }
    /* chart playhead follows the leader through the race */
    let lapN = d.laps[0];
    if (leadCar && c) {
      lapN = d.laps[0] + Math.floor(leadP);
      if (!d.anch) d.anch = anchorsFor(d, c);
      if (live) setPlayhead(c, lerpAnch(d.anch, clk, 0, 1));
    }
    /* labels in screen pixels so text stays crisp and readable at any model size */
    cc.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fs = Math.max(10, Math.min(13, Math.round(cv.height / dpr * 0.06)));
    cc.font = `600 ${fs}px "IBM Plex Mono", monospace`;
    const boxes = [];
    for (const [x, y, who, left] of tags) {
      const sx = (x * fit.s + fit.x) / dpr, w = cc.measureText(who).width;
      const lx = Math.max(2, Math.min(cv.width / dpr - w - 6, sx - w / 2));   /* never off either side */
      let sy = Math.max(20 + fs + 2, (y * fit.s + fit.y) / dpr - 10);         /* never over the readout */
      const rowH = fs + 6;
      for (let pass = 0; pass <= boxes.length; pass += 1) {                     /* stack passes that land together */
        const hit = boxes.find(([bx, by, bw]) => lx < bx + bw + 8 && bx < lx + w + 8 && Math.abs(sy - by) < rowH - 0.5);
        if (!hit) break;
        sy = hit[1] + rowH;
      }
      boxes.push([lx, sy, w]);
      cc.globalAlpha = Math.min(1, left * 2.5);
      cc.fillStyle = paper; cc.fillRect(lx - 4, sy - fs, w + 8, fs + 5);
      cc.fillStyle = accent; cc.fillText(who, lx, sy);
      cc.globalAlpha = 1;
    }
    let kmh = 0;
    if (leadCar) {
      const a = progAt(leadCar, Math.max(0, clk - 0.5), d.hz), b = progAt(leadCar, clk + 0.5, d.hz);
      if (a !== null && b !== null) kmh = (b - a) * d.ref.length_m * 3.6;
    }
    cc.fillStyle = ink; cc.globalAlpha = 0.75;
    const label = `${m.race.toUpperCase()} · LAP ${lapN}${kmh > 0 ? ` · ${Math.round(kmh)} km/h` : ""}`;
    const maxW = cv.width / dpr - 8;
    cc.fillText(cc.measureText(label).width <= maxW ? label : `${m.race.toUpperCase()} · L${lapN}`, 4, fs + 2);
    cc.globalAlpha = 1;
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
    sizeCanvas();
    flash = {};
    snapFor = -1;
    rise = reduceMotion ? 1 : 0;   /* shown flat while the chart morphs; settle() raises it once the stop lands */
    riseFrom = 0;
    loadTel(i);
    if (i + 1 < MODELS.length) loadTel(i + 1);
    runCars();
  }
  function raiseModel(i) {
    if (i !== modelI || reduceMotion) return;
    if (!riseFrom) riseFrom = performance.now();
    loadTel(i).then(() => { if (modelI === i) { playFrom(charts[i].win[0], performance.now()); runCars(); } });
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
    if (wl.getComputedTextLength() > room) wl.textContent = "";   /* a phone has no room for it at all */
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
  else fetch("../laps.json?v=2612251530").then((r) => r.json()).then(ready).catch(() => sec.classList.add("f1-nodata"));

  new IntersectionObserver((es) => { visible = es.at(-1).isIntersecting; if (visible) { kick(); runCars(); } }).observe(sec);
  new MutationObserver(kick).observe(sec, { attributes: true, attributeFilter: ["style"] });
  /* the chart's box changes with the viewport and with the caption's height, so rebuild on any size change */
  new ResizeObserver(() => {
    const r = svg.getBoundingClientRect();
    if (W && Math.abs(r.width - W) < 1 && Math.abs(r.height - H) < 1) return;
    W = 0; landed = -1; captioned = -1; kick();
  }).observe(svg);

  const tabs = [...sec.querySelectorAll("[data-race]")];
  let from = 0, to = 0, t0 = 0, x = 0;
  const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  function slide(now) {
    const u = reduceMotion ? 1 : Math.min(1, (now - t0) / 1100);
    x = u >= 1 ? to : from + (to - from) * ease(u);
    sec.style.setProperty("--f1x", x.toFixed(4));
    if (u < 1) requestAnimationFrame(slide);
  }
  tabs.forEach((b, i) => b.addEventListener("click", () => {
    if (i === to) return;
    tabs.forEach((o) => o.classList.toggle("on", o === b)); tabs.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    from = x; to = i; t0 = performance.now(); requestAnimationFrame(slide);
  }));
});
