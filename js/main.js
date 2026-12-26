/* transport glyphs as inline SVG: the Unicode media symbols render as emoji tiles on iOS */
const ICON_PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M7.5 5.3v13.4a.8.8 0 0 0 1.22.68l10.4-6.7a.8.8 0 0 0 0-1.36L8.72 4.62A.8.8 0 0 0 7.5 5.3z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* a reload keeps the visitor where they were: the browser restores the scroll position, and there is no gate to re-arm */

  /* ================= content lists ================= */

  /* Shuffled in the Rave Mode section. cover is optional: its palette drives the LEDs. */
  const PLAYLIST = [
    { src: "assets/audio/seven-nation-army-8s.mp3", title: "Seven Nation Army", artist: "The White Stripes", cover: "assets/audio/seven-nation-army.jpg", drop: 0.64, hue: 10, sat: 0.4 },
    { src: "assets/audio/father-stretch-my-hands-8s.mp3", title: "Father Stretch My Hands Pt. 1", artist: "Kanye West", cover: "assets/audio/father-stretch-my-hands.jpg", drop: 2.15, hue: 19, sat: 0.49 },
    { src: "assets/audio/flower-in-a-hurricane-8s.mp3", title: "Flower In A Hurricane", artist: "Justice ft. Tame Impala, SZA, King Gizzard & the Lizard Wizard", cover: "assets/audio/flower-in-a-hurricane.jpg", drop: 1.07, hue: 339, sat: 0.27 },
    { src: "assets/audio/stolen-dance-8s.mp3", title: "Stolen Dance", artist: "Milky Chance", cover: "assets/audio/stolen-dance.jpg", drop: 1.26, hue: 149, sat: 0.47 },
    { src: "assets/audio/willow-8s.mp3", title: "willow", artist: "Taylor Swift", cover: "assets/audio/willow.jpg", drop: 1.59, hue: 21, sat: 0.09 }
  ];


  /* ================= media ================= */
  function wireMedia(fig) {
    const el = fig.querySelector("video, img");
    if (!el) return;
    const ok = () => fig.classList.add("has-media");
    if (el.tagName === "VIDEO") {
      el.addEventListener("loadeddata", ok, { once: true });
      if (el.readyState >= 2) ok();
    } else if (el.complete && el.naturalWidth) ok();
    else el.addEventListener("load", ok, { once: true });
  }

  document.querySelectorAll("[data-media]").forEach(wireMedia);

  const vidObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) e.target.play().catch(() => {}); else e.target.pause(); });
  }, { threshold: 0.25 });
  document.querySelectorAll("video").forEach((v) => vidObs.observe(v));

  /* ================= reveal ================= */
  document.querySelectorAll(".t-row:not(.t-head)").forEach((r, i) => r.style.setProperty("--d", i));
  const revealObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("in");
      revealObs.unobserve(e.target);
    });
  }, { threshold: 0.18 });
  document.querySelectorAll("[data-reveal]").forEach((el) => revealObs.observe(el));

  /* ================= pinned scenes ================= */
  const pins = [...document.querySelectorAll(".pin")];

  /* hero: scrolling works from the first frame. The stack comes apart with the scroll; clicking the stack
     toggles it too. Nothing blocks the page and nothing starts sound. */
  const hero = document.getElementById("hero");
  const explodeBtn = document.getElementById("explodeBtn");
  const root = document.documentElement;
  let scrollAnim = null;
  const heroSpan = () => !hero ? 0 : hero.offsetHeight - window.innerHeight;
  /* opts.dur: glide length in ms; opts.inOut: ease in AND out (a camera move), instead of a fast start */
  function scrollToY(y, opts = {}) {
    cancelAnimationFrame(scrollAnim);
    const from = window.scrollY, t0 = performance.now(), dur = reduceMotion ? 1 : (opts.dur || 1100);
    const ease = opts.inOut ? (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2) : (u) => 1 - Math.pow(1 - u, 4);
    const step = (now) => {
      const u = clamp((now - t0) / dur, 0, 1), e = ease(u);
      window.scrollTo({ top: from + (y - from) * e, behavior: "instant" });
      if (u < 1) scrollAnim = requestAnimationFrame(step); else if (opts.then) opts.then();
    };
    scrollAnim = requestAnimationFrame(step);
  }
  const stopScrollAnim = () => cancelAnimationFrame(scrollAnim);

  window.__scrollToY = scrollToY;
  window.__stopScroll = stopScrollAnim;
  window.addEventListener("wheel", stopScrollAnim, { passive: true });
  window.addEventListener("touchstart", stopScrollAnim, { passive: true });
  function toggleHero(force) {
    if (force === true && heroX >= 0.5) return;
    scrollToY((force === undefined ? heroX < 0.5 : force) ? heroSpan() : 0, { inOut: true });
  }
  /* arrival: while the landing sheet is untouched (top of the page, stack not taken apart), Resume and Email sit in the
     hero under the intro; the first scroll or explode hands them to the top bar. Desktop layout only (CSS). */
  /* email links: a mailto click does nothing on machines with no mail app set up (common on Windows and in Chrome),
     so every click also copies the address and shows a note with a Gmail fallback. The mailto still fires for
     people who do have a mail app. */
  const mailToast = document.createElement("div");
  mailToast.className = "mail-toast";
  mailToast.setAttribute("role", "status");
  document.body.appendChild(mailToast);
  let mailToastT = 0;
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="mailto:"]');
    if (!a) return;
    const addr = a.getAttribute("href").slice(7).split("?")[0];
    const show = (copied) => {
      mailToast.innerHTML = `<span>${copied ? "Copied" : "Email"} <b>${addr}</b></span>` +
        `<a href="https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(addr)}" target="_blank" rel="noopener">Open in Gmail ↗</a>`;
      mailToast.classList.add("show");
      clearTimeout(mailToastT);
      mailToastT = setTimeout(() => mailToast.classList.remove("show"), 5000);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(addr).then(() => show(true), () => show(false));
    else show(false);
  });

  const barNav = document.getElementById("siteNav");
  const barBtns = [...document.querySelectorAll(".topbar > .cv-btn, .topbar > .mail-btn")];
  if (hero) {
  const setArrival = () => {
    const x = parseFloat(hero.style.getPropertyValue("--x")) || 0;
    const on = window.scrollY < 8 && x < 0.04;
    if (on === root.classList.contains("arrival")) return;
    /* FLIP the nav: measure, swap, measure, then play the shift with a spring (overshoot past, settle back) */
    const before = barNav.getBoundingClientRect().left;
    root.classList.toggle("arrival", on);
    const dx = before - barNav.getBoundingClientRect().left;
    if (reduceMotion || Math.abs(dx) < 1) return;
    const over = -Math.sign(dx) * Math.min(10, Math.abs(dx) * 0.08);
    barNav.animate([
      { transform: `translateX(${dx}px)` },
      { transform: `translateX(${over}px)`, offset: 0.55 },
      { transform: `translateX(${-over * 0.35}px)`, offset: 0.8 },
      { transform: "none" }
    ], { duration: 640, easing: "cubic-bezier(.3, .7, .4, 1)" });
    if (!on) barBtns.forEach((b, i) => b.animate([
      { transform: "translateX(36px)", opacity: 0 },
      { transform: `translateX(${over}px)`, opacity: 1, offset: 0.55 },
      { transform: `translateX(${-over * 0.35}px)`, offset: 0.8 },
      { transform: "none", opacity: 1 }
    ], { duration: 640, delay: 40 * i, easing: "cubic-bezier(.3, .7, .4, 1)", fill: "backwards" }));
  };
  new MutationObserver(setArrival).observe(hero, { attributes: true, attributeFilter: ["style"] });
  window.addEventListener("scroll", setArrival, { passive: true });
  setArrival();
  explodeBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleHero(); });
  explodeBtn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); toggleHero(); } });
  hero.addEventListener("click", (e) => { if (!e.target.closest("a, button")) toggleHero(true); });
  }

  const rave = document.getElementById("rave");

  /* hero: the stack comes apart under the scroll (js/chapters.js), 0 together, 1 apart */
  let heroX = 0;
  if (hero) window.__chapters.on(hero, (q) => {
    heroX = q; hero.style.setProperty("--x", q.toFixed(4)); explodeBtn.setAttribute("aria-pressed", String(q > 0.5));
  });

  /* ---------- wayfinding: current sheet in the top bar, progress through it, matching nav item ---------- */
  const sheetEls = [...document.querySelectorAll("[data-sheet]")];
  const sheetNow = document.getElementById("sheetNow");
  const sheetProg = document.getElementById("sheetProg");
  const navLinks = [...document.querySelectorAll("#siteNav a[data-for]")];
  let lastSheet = null;
  function updateSheet() {
    const vh = window.innerHeight, mid = vh * 0.5;
    let cur = sheetEls[0];
    for (const el of sheetEls) if (el.getBoundingClientRect().top <= mid) cur = el;
    const r = cur.getBoundingClientRect();
    const span = Math.max(1, r.height - vh);
    const prog = cur.classList.contains("sheet-foot") ? 1 : r.height > vh ? clamp(-r.top / span, 0, 1) : clamp((mid - r.top) / Math.max(1, r.height), 0, 1);
    sheetProg.style.transform = `scaleX(${prog.toFixed(4)})`;
    if (cur === lastSheet) return;
    lastSheet = cur;
    sheetNow.textContent = cur.dataset.sheet;
    for (const a of navLinks) {
      if (a.dataset.for.split(" ").includes(cur.id)) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  }

  /* ---------- small-screen menu ---------- */
  const menuBtn = document.getElementById("menuBtn");
  const siteNav = document.getElementById("siteNav");
  const setMenu = (open) => { menuBtn.setAttribute("aria-expanded", String(open)); document.body.classList.toggle("menu-open", open); };
  menuBtn.addEventListener("click", () => setMenu(menuBtn.getAttribute("aria-expanded") !== "true"));
  siteNav.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

  let lastDk = -1;
  function updatePins() {
    updateSheet();
    const vh = window.innerHeight;
    for (const s of pins) {
      const r = s.getBoundingClientRect();
      const span = r.height - vh;
      const v = (span > 0 ? clamp(-r.top / span, 0, 1) : 0).toFixed(4);
      /* only write when it changed: an identical write still costs a style pass on the whole pinned subtree */
      if (s._p !== v) { s._p = v; s.style.setProperty("--p", v); }
    }
    /* Rave Mode has its own page now, dark from edge to edge (--dk is set on its <html>) */
    lastDk = rave ? 1 : 0;
  }

  if (!rave) {
    let key0 = "", idle = 0;
    const loop = () => {
      const key = window.scrollY + "|" + window.innerHeight + "|" + window.innerWidth;
      if (key !== key0 || ++idle > 30) { key0 = key; idle = 0; updatePins(); }
      requestAnimationFrame(loop);
    };
    updatePins();
    requestAnimationFrame(loop);
    return;
  }

  /* ================= Rave Mode engine (browser port of main.py) =================
     The desktop engine runs one step per 256-sample chunk (~187 Hz); this runs once per
     animation frame, so every per-step coefficient is rescaled by STEPS. */
  const CFG = {
    n: 197,
    segments: [[0, 73], [73, 107], [107, 163], [163, 197]],
    sensitivity: 0.485, bassIntensity: 0.199, trebleIntensity: 0.835, trebleSens: 1.607,
    responsiveness: 0.035, noiseGate: 0.008, bassWidth: 117.1, trebleWidth: 98.5, trebleZone: 12,
    attackGamma: 1.38, decayGamma: 0.8, brightness: 0.06, saturation: 1, temporalSmoothing: 0.15
  };
  const STEPS = 187.5 / 60;
  const per = (a) => 1 - Math.pow(1 - clamp(a, 0, 1), STEPS);
  /* WebAudio reports Blackman-windowed magnitudes divided by N; main.py uses raw numpy rfft magnitudes
     (Hann-windowed 1024-sample buffer for bass, an unwindowed 256-sample chunk for treble).
     These factors put both back on main.py's scale so its tuning constants keep their meaning. */
  const BASS_N = 1024, TREB_N = 256;
  const KB = (BASS_N / 4) / 0.21, KT = (TREB_N / 2) / 0.21;

  function rgb2hsv([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return [h, mx ? d / mx : 0, mx];
  }
  function hsv2rgb([h, s, v]) {
    const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
    return [r * 255, g * 255, b * 255];
  }
  function boostSaturation(rgb, factor) {
    let [h, s, v] = rgb2hsv(rgb);
    if (s < 0.02) return rgb.slice();
    s = factor <= 1 ? s * Math.max(0, factor) : Math.min(1, s + s * (1 - s) * (factor - 1) * 0.85);
    return hsv2rgb([h, s, v]);
  }
  function stableBackground(c1, brightness) {
    if (brightness <= 0.005) return [0, 0, 0];
    const bn = clamp((brightness - 0.005) / 0.995, 0, 1);
    const target = 4.5 + (38 - 4.5) * Math.pow(bn, 1.15);
    const mx = Math.max(c1[0], c1[1], c1[2], 1);
    return c1.map((c) => { const rel = c / mx; return rel > 0.03 ? Math.sqrt(Math.max(1.8, target * rel) * 255) : 0; });
  }
  const softLimit = (a, m = 0.95) => (a <= 0 ? 0 : m * Math.tanh(a / m));

  class AutoGain {
    constructor() { this.hist = []; this.max = Math.round(150); this.current = 1; this.changeT = 0; }
    onTrackChange() { this.hist.length = 0; this.current = 0.85; this.changeT = performance.now(); }
    update(vol) {
      this.hist.push(vol);
      if (this.hist.length > this.max) this.hist.shift();
      const sorted = this.hist.slice().sort((a, b) => a - b);
      const peak = sorted[Math.min(sorted.length - 1, Math.floor(0.92 * (sorted.length - 1)))];
      let target;
      if (peak < 0.015) target = 1;
      else if (peak < 0.06) {
        const p = (peak - 0.015) / 0.045, knee = 0.12 / 0.061;
        target = 1 + (knee - 1) * (p * p * (3 - 2 * p));
      } else target = clamp(0.12 / (peak + 0.001), 0.2, 3.5);
      target = Math.min(5, target * 1.2);
      this.current += (target - this.current) * per(target < this.current ? 0.12 : 0.015);
      let out = this.current;
      if (this.changeT) {
        const el = (performance.now() - this.changeT) / 1000;
        if (el < 4) {
          const p = clamp(el / 4, 0, 1), sm = p * p * (3 - 2 * p);
          out = Math.min(out, 0.95 + 1.5 * sm) * (0.65 + 0.35 * sm);
        } else this.changeT = 0;
      }
      return out;
    }
  }

  const FALLBACK_PALETTE = [[34, 18, 52], [255, 64, 170], [70, 200, 255]];
  const engine = {
    agc: new AutoGain(),
    bv: 0, tv: 0, rawTs: 0,
    tFloor: 0, tBinsFloor: null, prevT: null, bassEnv: null,
    arcAvgB: 0, arcPeakB: 0, arcMultB: 1,
    cur: FALLBACK_PALETTE.map((c) => c.slice()),
    target: FALLBACK_PALETTE.map((c) => c.slice()),
    r: new Float32Array(CFG.n), g: new Float32Array(CFG.n), b: new Float32Array(CFG.n),
    rs: new Float32Array(CFG.n), gs: new Float32Array(CFG.n), bs: new Float32Array(CFG.n),
    liveBass: 0, liveTreble: 0
  };

  let bbuf = null, fbufT = null, tbuf = null, bIdx = [], tIdx = [], bW = null, tW = null;
  function prepareBins(sampleRate) {
    const bHz = sampleRate / BASS_N, tHz = sampleRate / TREB_N;
    bbuf = new Float32Array(BASS_N / 2); fbufT = new Float32Array(TREB_N / 2); tbuf = new Float32Array(TREB_N);
    bIdx = []; tIdx = [];
    for (let k = 1; k < BASS_N / 2; k++) if (k * bHz < 250) bIdx.push(k);
    for (let k = 1; k < TREB_N / 2; k++) if (k * tHz > 2200) tIdx.push(k);
    bW = Float32Array.from(bIdx, (k) => 0.5 + Math.exp(-((k * bHz - 50) ** 2) / (2 * 60 ** 2)));
    tW = Float32Array.from(tIdx, (k) => 0.8 + 0.6 * clamp((k * tHz - 2200) / 8000, 0, 1));
    engine.tBinsFloor = new Float32Array(tIdx.length);
    engine.prevT = new Float32Array(tIdx.length);
    engine.bassEnv = new Float32Array(bIdx.length);
  }

  function engineStep(an) {
    const E = engine;
    let rawB = 0, rawT = 0;
    if (an) {
      an.treb.getFloatTimeDomainData(tbuf);
      let sq = 0;
      for (let i = 0; i < tbuf.length; i++) sq += tbuf[i] * tbuf[i];
      const gated = Math.sqrt(sq / tbuf.length) < CFG.noiseGate;
      an.treb.getFloatFrequencyData(fbufT);
      an.bass.getFloatFrequencyData(bbuf);
      if (!gated) {
        /* treble: spectral flux floor tracking + crest-factor transient gate */
        let bandE = 0;
        const tm = new Float32Array(tIdx.length);
        for (let j = 0; j < tIdx.length; j++) { tm[j] = Math.pow(10, fbufT[tIdx[j]] / 20) * KT; bandE += tm[j]; }
        if (E.tFloor === 0) { E.tFloor = bandE; E.tBinsFloor.set(tm); E.prevT.set(tm); }
        E.prevT.set(tm);
        E.tFloor = bandE > E.tFloor ? E.tFloor + (bandE - E.tFloor) * per(0.08) : E.tFloor + (bandE - E.tFloor) * per(0.15);
        let ex = 0;
        for (let j = 0; j < tm.length; j++) {
          const fl = E.tBinsFloor[j];
          E.tBinsFloor[j] = tm[j] > fl ? fl + (tm[j] - fl) * per(0.08) : fl + (tm[j] - fl) * per(0.15);
          ex += Math.max(0, tm[j] - E.tBinsFloor[j]) * tW[j];
        }
        const crest = E.tFloor > 1e-4 ? bandE / (E.tFloor + 1e-4) : 1;
        let gate = 0;
        if (crest >= 1.35) gate = 1;
        else if (crest > 1.15) { const p = (crest - 1.15) / 0.2; gate = p * p * (3 - 2 * p); }
        rawT = (ex / Math.max(1, tm.length)) * 3.2 * gate;

        /* bass: transient energy above a moving average envelope */
        let tb = 0;
        for (let j = 0; j < bIdx.length; j++) {
          const m = Math.pow(10, bbuf[bIdx[j]] / 20) * KB;
          E.bassEnv[j] += (m - E.bassEnv[j]) * per(0.08);
          tb += Math.max(0, m - E.bassEnv[j]) * bW[j];
        }
        rawB = (tb / Math.max(1, bIdx.length)) * 2.5;
      } else E.tFloor = 0;
    }

    if (rawT > E.rawTs) E.rawTs += (rawT - E.rawTs) * per(0.6);
    else { E.rawTs += (rawT - E.rawTs) * per(0.2); if (E.rawTs < 0.005) E.rawTs = 0; }
    rawT = E.rawTs;

    const gain = E.agc.update(rawB * 1.2 + rawT);
    const r = CFG.responsiveness;
    const bat = 0.10 + r * 0.75, bde = 0.95 - r * 0.45, tat = 0.15 + r * 0.55, tde = 0.94 - r * 0.30;

    const arcA = per(0.005 + r * 0.045);
    E.arcAvgB += (E.bv - E.arcAvgB) * arcA;
    E.arcPeakB = E.bv > E.arcPeakB ? E.bv : E.arcPeakB * (1 - arcA * 0.2);
    const par = E.arcPeakB / (E.arcAvgB + 1e-4);
    let tm = 1;
    if (E.arcAvgB > 0.02 && E.arcPeakB > 0.03 && par < 1.4) tm = Math.min(3.5, 1 + (1.4 - par) * 4 * 1.5);
    E.arcMultB += (tm - E.arcMultB) * per(0.05);

    const ngB = clamp(rawB * 6, 0.15, 1), ngT = clamp(rawT * 6, 0.15, 1);
    if (rawB > E.bv) E.bv += (rawB - E.bv) * per(bat * (0.35 + 0.65 * Math.min(1, E.bv / (rawB + 1e-4))) * ngB);
    else {
      const dm = Math.min(1, Math.pow(E.bv + 1e-4, CFG.decayGamma - 1));
      E.bv = Math.max(0, E.bv - (E.bv - rawB) * per(Math.min(1, (1 - bde) * (0.65 + 0.35 * dm) * ngB * E.arcMultB)));
    }
    if (rawT > E.tv) E.tv += (rawT - E.tv) * per(tat * (0.3 + 0.7 * Math.min(1, E.tv / (rawT + 1e-4))) * ngT);
    else {
      const dm = Math.min(1, Math.pow(E.tv + 1e-4, CFG.decayGamma - 1));
      E.tv = Math.max(0, E.tv - (E.tv - rawT) * per((1 - tde) * (0.7 + 0.3 * dm)));
    }

    const bRaw = E.bv * CFG.bassIntensity * CFG.sensitivity * gain;
    const tRaw = E.tv * CFG.trebleIntensity * CFG.sensitivity * CFG.trebleSens * gain;
    const bSh = bRaw <= 0.008 ? 0 : Math.pow((bRaw - 0.008) / 0.992, CFG.attackGamma);
    const tSh = tRaw <= 0.014 ? 0 : Math.pow((tRaw - 0.014) / 0.986, CFG.attackGamma * 1.05);
    const bAmp = softLimit(bSh), tAmp = softLimit(tSh);
    E.liveBass = Math.min(1, bAmp * 1.5);
    E.liveTreble = Math.min(1, tAmp * 1.5);
    const bw = Math.max(2, bAmp * CFG.bassWidth * Math.pow(gain, 0.3));
    const tw = Math.max(2, 3 + tAmp * CFG.trebleWidth * Math.pow(gain, 0.3) * 0.5);

    for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) E.cur[i][c] += (E.target[i][c] - E.cur[i][c]) * per(0.05);
    const sat = CFG.saturation * 1.5;
    const c2 = boostSaturation(E.cur[1], sat), c3 = boostSaturation(E.cur[2], sat);
    const bg = stableBackground(boostSaturation(E.cur[0], sat), CFG.brightness);

    for (const [st, en] of CFG.segments) {
      const L = en - st, mid = L / 2, tz = Math.min(CFG.trebleZone, Math.max(1, L / 2 - 1));
      for (let x = 0; x < L; x++) {
        const bsh = bAmp * Math.exp(-((x - mid) ** 2) / (2 * bw * bw));
        const tsh = tAmp * (Math.exp(-((x - tz) ** 2) / (2 * tw * tw)) + Math.exp(-((x - (L - tz)) ** 2) / (2 * tw * tw)));
        const f = 1 - clamp(bsh + tsh, 0, 1) * 0.9, k = st + x;
        E.r[k] = bg[0] * f + bsh * c2[0] + tsh * c3[0];
        E.g[k] = bg[1] * f + bsh * c2[1] + tsh * c3[1];
        E.b[k] = bg[2] * f + bsh * c2[2] + tsh * c3[2];
      }
    }
    const a = per(0.15);
    for (let k = 0; k < CFG.n; k++) {
      E.rs[k] += (E.r[k] - E.rs[k]) * a;
      E.gs[k] += (E.g[k] - E.gs[k]) * a;
      E.bs[k] += (E.b[k] - E.bs[k]) * a;
    }
    return { c2, c3, bg };
  }

  /* palette from album art: js/rave-palette.js, shared with the rest of the Rave Mode page */
  const CONE_NAMES = ["Cozy", "Lounge", "Accurate", "Rave"];

  /* ================= the room: the strip lives on the screen edges that border Rave Mode =================
     Arriving from above, the section is exposed along the bottom of the screen, so light comes in from the
     bottom, left and right edges. Leaving, it borders the top, so the light moves to the top, left and right.
     While the section is pinned, the bottom glow crossfades to the top. Segment layout follows the strip:
     seg 0 (73) + seg 2 (56) run along the horizontal edge, seg 1 (34) up the right, seg 3 (34) down the left.
     Drawn at quarter resolution on a fixed canvas behind the page, blurred by CSS. */
  const canvas = document.getElementById("leds");
  const g = canvas.getContext("2d");
  const ROOM_SCALE = 0.25, BLEED = 60;
  let W = 0, H = 0;
  const posB = new Array(CFG.n), posT = new Array(CFG.n);
  function sizeRoom() {
    W = window.innerWidth + BLEED * 2; H = window.innerHeight + BLEED * 2;
    canvas.width = Math.max(1, Math.round(W * ROOM_SCALE)); canvas.height = Math.max(1, Math.round(H * ROOM_SCALE));
  }
  sizeRoom();
  window.addEventListener("resize", sizeRoom);

  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function layoutRoom(r, vh) {
    /* visible part of the section, in canvas coordinates (canvas origin is BLEED px above/left of the screen) */
    const top = Math.max(0, r.top) + BLEED, bot = Math.min(vh, r.bottom) + BLEED;
    const x0 = BLEED - 6, x1 = W - BLEED + 6;
    const horiz = [[0, 73], [107, 163]], hLen = 73 + 56;
    const place = (out, y) => {
      let k = 0;
      for (const [st, en] of horiz) for (let i = st; i < en; i++, k++) out[i] = [x0 + ((k + 0.5) / hLen) * (x1 - x0), y];
      for (let i = 73; i < 107; i++) { const t = (i - 73 + 0.5) / 34; out[i] = [x1, bot + (top - bot) * t]; }
      for (let i = 163; i < 197; i++) { const t = (i - 163 + 0.5) / 34; out[i] = [x0, top + (bot - top) * t]; }
    };
    place(posB, bot + 6);
    place(posT, top - 6);
  }

  function drawLeds(r, vh, p) {
    const E = engine, k = ROOM_SCALE;
    layoutRoom(r, vh);
    /* which horizontal edge is lit: bottom on the way in, top on the way out */
    const wTop = r.top > 0 ? 0 : r.bottom < vh ? 1 : smooth(0.45, 0.8, p);
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = "lighter";
    const reach = Math.min(W, H) * 0.34;
    const blob = (x, y, r0, gg, b, w) => {
      const lum = (r0 + gg + b) / 765;
      if (lum * w < 0.003) return;
      const rad = reach * (0.45 + Math.sqrt(lum) * 0.75);
      const a0 = (0.03 + lum * 0.2) * w, a1 = (0.01 + lum * 0.07) * w;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, `rgba(${r0 | 0},${gg | 0},${b | 0},${a0.toFixed(3)})`);
      grd.addColorStop(0.45, `rgba(${r0 | 0},${gg | 0},${b | 0},${a1.toFixed(3)})`);
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    };
    for (let i = 0; i < CFG.n; i += 2) {
      const r0 = clamp(E.rs[i] * 1.5, 0, 255), gg = clamp(E.gs[i] * 1.5, 0, 255), b = clamp(E.bs[i] * 1.5, 0, 255);
      const side = (i >= 73 && i < 107) || i >= 163;
      if (side) { blob(posB[i][0], posB[i][1], r0, gg, b, 1); continue; }
      if (wTop < 0.999) blob(posB[i][0], posB[i][1], r0, gg, b, 1 - wTop);
      if (wTop > 0.001) blob(posT[i][0], posT[i][1], r0, gg, b, wTop);
    }
  }

  /* the app's own fluid background: port of drawFluid() in ui/index.html */
  const fluidEl = document.getElementById("fluid");
  const fctx = fluidEl.getContext("2d");
  let fluidTime = 0, lastT = 0;
  const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;
  function sizeFluid() { fluidEl.width = Math.max(1, Math.round(fluidEl.clientWidth / 2)); fluidEl.height = Math.max(1, Math.round(fluidEl.clientHeight / 2)); }
  sizeFluid();
  new ResizeObserver(sizeFluid).observe(fluidEl);
  function drawFluid(dt) {
    const FW = fluidEl.width, FH = fluidEl.height, bass = engine.liveBass, treble = engine.liveTreble;
    const pal = engine.cur.map((c) => boostSaturation(c, 1.4));
    fctx.globalCompositeOperation = "source-over";
    fctx.clearRect(0, 0, FW, FH);
    fluidTime += (0.125 + bass * 0.5) * dt;
    fctx.fillStyle = rgba(pal[0], Math.min(1, 0.45 + 0.15 * 1.2));
    fctx.fillRect(0, 0, FW, FH);
    fctx.globalCompositeOperation = "lighten";
    const m = Math.min(FW, FH);
    for (let i = 0; i < 4; i++) {
      const ph = (i * Math.PI) / 2;
      const x = FW * 0.5 + Math.sin(fluidTime * (0.8 + i * 0.1) + ph) * FW * 0.4;
      const y = FH * 0.5 + Math.cos(fluidTime * (0.6 + i * 0.1) - ph) * FH * 0.4;
      const rad = m * (0.18 + i * 0.03) * (1 + bass * 1.5);
      const gr = fctx.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, rgba(pal[1], 0.4)); gr.addColorStop(1, rgba(pal[1], 0));
      fctx.fillStyle = gr; fctx.beginPath(); fctx.arc(x, y, rad, 0, Math.PI * 2); fctx.fill();
    }
    for (let i = 0; i < 5; i++) {
      const ph = i * Math.PI * 0.4;
      const x = FW * 0.5 + Math.cos(fluidTime * (1.4 + i * 0.2) + ph) * FW * 0.45 + (Math.random() - 0.5) * treble * 75;
      const y = FH * 0.5 + Math.sin(fluidTime * (1.7 + i * 0.2) - ph) * FH * 0.45 + (Math.random() - 0.5) * treble * 75;
      const rad = m * (0.12 + i * 0.03) * (0.8 + treble * 2);
      const gr = fctx.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, rgba(pal[2], 0.5)); gr.addColorStop(1, rgba(pal[2], 0));
      fctx.fillStyle = gr; fctx.beginPath(); fctx.arc(x, y, rad, 0, Math.PI * 2); fctx.fill();
    }
    fctx.globalCompositeOperation = "source-over";
  }

  /* ================= playlist + spatial audio ================= */
  const soundBtn = document.getElementById("soundBtn");
  const soundLabel = soundBtn.querySelector(".sound-label");
  const soundBars = [...soundBtn.querySelectorAll(".sound-bars i")];
  const pPlay = document.getElementById("pPlay");
  const pNext = document.getElementById("pNext");
  const pTitle = document.getElementById("pTitle");
  const pArtist = document.getElementById("pArtist");
  const pCover = document.getElementById("pCover");
  let artA = document.getElementById("pCoverImg"), artB = document.getElementById("pCoverNext");
  const vibe = document.getElementById("vibe");
  const vibeName = document.getElementById("vibeName");
  let candidates = null;
  const mBass = document.getElementById("mBass");
  const mTreb = document.getElementById("mTreb");

  const audio = new Audio();
  audio.preload = "none";
  audio.loop = true;   /* the samples are eight seconds long, so each one goes round until the scene or the visitor changes it */
  let ctx = null, gainNode = null, lpf = null, analyser = null;
  let soundOn = false, started = false;
  const bad = new Set();
  const order = PLAYLIST.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let pos_i = 0;

  function setPaletteVars(p) {
    const css = (c) => `rgb(${c.map((v) => Math.round(clamp(v, 0, 255))).join(",")})`;
    rave.style.setProperty("--c1", css(p[0]));
    rave.style.setProperty("--c2", css(p[1]));
    rave.style.setProperty("--c3", css(p[2]));
  }
  setPaletteVars(FALLBACK_PALETTE);

  /* album-art flip, like the app: old cover swings out, new one swings in */
  function flipCover(src) {
    artB.classList.remove("art-in");
    artB.classList.add("art-start");
    artB.onload = () => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        artA.classList.add("art-out"); artA.classList.remove("art-in");
        artB.classList.remove("art-start", "art-out"); artB.classList.add("art-in");
        [artA, artB] = [artB, artA];
      }));
    };
    artB.src = src;
    pCover.classList.add("has-art");
  }
  function applyVibe() {
    vibeName.textContent = CONE_NAMES[+vibe.value];
    if (candidates) { engine.target = candidates; setPaletteVars(engine.target); sendPalette(engine.target); }
  }
  vibe.addEventListener("input", applyVibe);

  /* ---- native frames: each 8-second sample lit by the V3 engine in js/rave-engine.js (see the .rmv files) ----
     Header: "RMV1", fps u16, LED count u16, frame count u32; then zlib-deflated frames of
     [r,g,b × n][bass, treble][palette 3×rgb], all uint8. Played back locked to the audio clock. */
  let native = null;
  async function readFrames(src) {
    if (!("DecompressionStream" in window)) return null;
    try {
      const res = await fetch(src.replace(/\.mp3$/, ".rmv"));
      if (!res.ok) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      const dv = new DataView(buf.buffer);
      if (String.fromCharCode(...buf.subarray(0, 4)) !== "RMV1") return null;
      const fps = dv.getUint16(4, true), n = dv.getUint16(6, true), total = dv.getUint32(8, true);
      const stream = new Blob([buf.subarray(12)]).stream().pipeThrough(new DecompressionStream("deflate"));
      const data = new Uint8Array(await new Response(stream).arrayBuffer());
      return { src, fps, n, total, rec: n * 3 + 11, data };
    } catch (err) { return null; }
  }
  async function loadNative(src) {
    native = null;
    const got = await readFrames(src);
    if (got && audio.src.endsWith(src.replace(/^.*\//, ""))) native = got;
  }
  /* the home page's preview plays the same recordings on a silent clock: the lights without the song */
  let ghost = null;
  async function ghostPlay(i) {
    const t = PLAYLIST[i], g = ghost = { i, t: t.drop, frames: null };
    const got = await readFrames(t.src);
    if (ghost === g) g.frames = got;
  }
  function applyNative(rec, at) {
    if (!rec || rec.n !== CFG.n) return false;
    const k = Math.min(rec.total - 1, Math.max(0, Math.floor(at * rec.fps)));
    const o = k * rec.rec, d = rec.data;
    for (let i = 0; i < rec.n; i++) { engine.rs[i] = d[o + i * 3]; engine.gs[i] = d[o + i * 3 + 1]; engine.bs[i] = d[o + i * 3 + 2]; }
    const q = o + rec.n * 3;
    engine.liveBass = d[q] / 255; engine.liveTreble = d[q + 1] / 255;
    engine.cur = [[d[q + 2], d[q + 3], d[q + 4]], [d[q + 5], d[q + 6], d[q + 7]], [d[q + 8], d[q + 9], d[q + 10]]];
    return true;
  }

  let curIndex = -1;
  function loadTrack(i) {
    const t = PLAYLIST[i];
    curIndex = i;
    audio.src = t.src;
    loadNative(t.src);
    pTitle.textContent = t.title;
    pArtist.textContent = t.artist;
    candidates = null;
    if (t.cover) {
      const img = new Image();
      img.onload = () => {
        if (curIndex !== i) return;   /* skipped on before this cover arrived: its colours would land on the wrong song */
        coverSrc = t.cover;
        flipCover(t.cover);
        try { candidates = window.__coverPalette.from(img).palette; applyVibe(); } catch (e) { candidates = null; }
      };
      img.src = t.cover;
    }
    engine.agc.onTrackChange();
    if (worklet) worklet.port.postMessage({ type: "trackChange" });
  }

  function prevTrack() {
    if (!started) { enableSound(true); return; }
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    if (bad.size >= PLAYLIST.length) return;
    do { pos_i = (pos_i - 1 + order.length) % order.length; } while (bad.has(order[pos_i]));
    loadTrack(order[pos_i]);
    if (soundOn) audio.play().catch(() => {});
  }

  function nextTrack() {
    if (bad.size >= PLAYLIST.length) return;
    do { pos_i = (pos_i + 1) % order.length; } while (bad.has(order[pos_i]));
    loadTrack(order[pos_i]);
    if (soundOn) audio.play().catch(() => {});
  }

  function noTrack() {
    soundOn = false;
    soundBtn.disabled = true; pPlay.disabled = true; pNext.disabled = true;
    soundLabel.textContent = "NO TRACK";
    pPlay.checked = false;
    pTitle.textContent = "No track loaded";
    pArtist.textContent = "Audio files aren't in this build yet.";
    soundBtn.setAttribute("aria-pressed", "false");
  }

  audio.addEventListener("ended", nextTrack);
  let coverSrc = "";
  window.__rave = {
    engine, fluid: fluidEl,
    get title() { return ghost ? PLAYLIST[ghost.i].title : started ? pTitle.textContent : ""; },
    get artist() { return ghost ? PLAYLIST[ghost.i].artist : started ? pArtist.textContent : ""; },
    get coverSrc() { return ghost ? PLAYLIST[ghost.i].cover : coverSrc; },
    get lit() { return soundOn || !!(ghost && ghost.frames); },
    get ghost() { return !!ghost; },
    ghostPlay, ghostStop: () => { ghost = null; },
    get on() { return soundOn; },
    progress: () => (audio.duration ? audio.currentTime / audio.duration : 0)
  };
  audio.addEventListener("error", () => {
    if (!audio.src) return;
    bad.add(order[pos_i]);
    if (bad.size >= PLAYLIST.length) noTrack(); else nextTrack();
  });

  /* the engine runs on the audio thread (js/rave-worklet.js), chunk by chunk like main.py;
     browsers without AudioWorklet fall back to the per-frame analyser port above */
  let worklet = null;
  function sendPalette(p) { if (worklet) worklet.port.postMessage({ type: "palette", palette: p }); }
  async function buildGraph() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaElementSource(audio);
    lpf = ctx.createBiquadFilter(); lpf.type = "lowpass"; lpf.Q.value = 0.7; lpf.frequency.value = 350;
    gainNode = ctx.createGain(); gainNode.gain.value = 0;
    /* the engine hears the raw signal; the visitor hears it through distance */
    src.connect(lpf).connect(gainNode).connect(ctx.destination);
    try {
      await ctx.audioWorklet.addModule("js/rave-worklet.js?v=2612260040");
      worklet = new AudioWorkletNode(ctx, "rave-engine", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        processorOptions: { cfg: { ...CFG, palette: engine.target } }
      });
      const sink = ctx.createGain(); sink.gain.value = 0;
      src.connect(worklet).connect(sink).connect(ctx.destination);
      worklet.port.onmessage = (e) => {
        if (native && soundOn) return; /* native frames take priority */
        const m = e.data;
        engine.rs.set(m.rs); engine.gs.set(m.gs); engine.bs.set(m.bs);
        engine.liveBass = m.bass; engine.liveTreble = m.treble;
        engine.cur = m.palette;
      };
    } catch (err) {
      worklet = null;
      const aB = ctx.createAnalyser(); aB.fftSize = BASS_N; aB.smoothingTimeConstant = 0;
      const aT = ctx.createAnalyser(); aT.fftSize = TREB_N; aT.smoothingTimeConstant = 0;
      analyser = { bass: aB, treb: aT };
      prepareBins(ctx.sampleRate);
      src.connect(aB);
      src.connect(aT);
    }
  }

  const raveSoundBtn = document.getElementById("raveSound");
  /* the swell: every start eases in from silence, slowly the first time; stopping is a quick fade, not a cut */
  let swellFrom = 0, swellFor = 3200, stopT = 0;
  const swell = () => { const u = clamp((performance.now() - swellFrom) / swellFor, 0, 1); return u * u * (3 - 2 * u); };
  function showSound(on) {
    soundBtn.setAttribute("aria-pressed", String(on));
    soundLabel.textContent = on ? "SOUND: ON" : "SOUND: OFF";
    document.body.classList.toggle("sound-on", on);
    if (raveSoundBtn) raveSoundBtn.innerHTML = on ? '<span aria-hidden="true">❚❚</span> Turn sound off' : '<span aria-hidden="true">▶</span> Turn sound on';
  }
  /* brief: a pause the visitor didn't ask for (hidden tab, the freeze, the home page), so the controls keep saying "on" */
  async function setSound(on, brief) {
    if (soundBtn.disabled) return;
    if (on) {
      if (!ctx) await buildGraph();
      if (ctx.state !== "running") await Promise.race([ctx.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]);
      if (ctx.state !== "running") { pPlay.checked = false; return; }
      clearTimeout(stopT);
      if (!started) { started = true; loadTrack(order[pos_i]); }
      try { await audio.play(); } catch (err) { pPlay.checked = false; return; }
      if (!soundOn) swellFrom = performance.now();
    } else {
      if (soundOn) {
        if (native && curIndex >= 0) ghost = { i: curIndex, t: audio.currentTime, frames: native };   /* the lights carry on in silence */
        swellFor = 1200;
      }
      if (gainNode) gainNode.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      clearTimeout(stopT); stopT = setTimeout(() => audio.pause(), 280);
    }
    soundOn = on;
    pPlay.checked = on;
    const tg = document.getElementById("pToggle");
    if (tg) { tg.innerHTML = on ? ICON_PAUSE : ICON_PLAY; tg.setAttribute("aria-label", on ? "Pause" : "Play"); }
    pPlay.setAttribute("aria-label", on ? "Pause" : "Play");
    if (!brief) showSound(on);
  }
  /* sound is on by default. Browsers only allow that once the visitor has clicked, tapped or pressed a key; where they
     refuse, and after the visitor turns it off, it waits for the button, the car player or the top bar */
  let wantSound = true, starting = false;
  soundBtn.addEventListener("click", () => { enableSound(!soundOn); });
  showSound(false);
  pPlay.checked = false;
  /* turning sound on keeps whatever the cabin already cued (album + position), so the music matches the scene */
  async function enableSound(on) {
    wantSound = on;
    if (!on) { setSound(false); return; }
    if (starting) return;
    starting = true;
    const cuedIdx = curIndex, cuedAt = ghost && ghost.i === cuedIdx ? ghost.t : audio.currentTime || 0;
    if (!started && cuedIdx >= 0) pos_i = Math.max(0, order.indexOf(cuedIdx));
    try { await setSound(true); } catch (e) { /* no audio here: the button stays */ }
    starting = false;
    if (!soundOn) { wantSound = false; showSound(false); return; }
    if (!wantSound) { setSound(false); return; }   /* turned off again while it was starting */
    if (cuedIdx >= 0 && curIndex === cuedIdx && cuedAt > 0.5) {
      const seek = () => { try { audio.currentTime = cuedAt; } catch (e) { /* not seekable yet */ } };
      if (audio.readyState >= 1) seek(); else audio.addEventListener("loadedmetadata", seek, { once: true });
    }
  }
  if (raveSoundBtn) raveSoundBtn.addEventListener("click", () => enableSound(!wantSound || !soundOn));
  async function mayPlay() {
    if (navigator.userActivation && navigator.userActivation.hasBeenActive) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const probe = new AC();
    await Promise.race([probe.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 800))]);
    const ok = probe.state === "running";
    probe.close().catch(() => {});
    return ok;
  }
  /* the music plays while the cabin is open and in front of someone. The home page's preview, the freeze (hold, set by
     js/car3d.js), the rest of the page and a hidden tab pause it, and it eases back in afterwards */
  let asked = false, asking = false;
  function tendSound() {
    const pv = window.__pv, away = document.hidden || !!window.__rave.hold || rave.getBoundingClientRect().bottom < innerHeight * 0.5 || !!(pv && (!pv.on || pv.k > 0.5));
    if (away) { if (soundOn) setSound(false, true); return; }
    if (!wantSound || soundOn || starting || asking || curIndex < 0) return;
    if (asked) { enableSound(true); return; }
    asking = true;
    mayPlay().then((ok) => { asking = false; asked = true; if (!ok && !soundOn && !starting) wantSound = false; });
  }
  setInterval(tendSound, 150);
  document.addEventListener("visibilitychange", tendSound);
  /* hooks for the in-car display */
  window.__rave.toggle = () => { enableSound(!soundOn); };
  window.__rave.wake = () => {};
  window.__rave.rest = () => { if (soundOn) setSound(false, true); };
  window.__rave.prev = prevTrack;
  const pToggle = document.getElementById("pToggle"), pPrev = document.getElementById("pPrev");
  pToggle.addEventListener("click", () => window.__rave.toggle());
  pPrev.addEventListener("click", prevTrack);
  window.__rave.next = () => { if (!started) enableSound(true); else nextTrack(); };
  window.__rave.time = () => (ghost && ghost.frames ? [ghost.t, ghost.frames.total / ghost.frames.fps] : [audio.currentTime || 0, audio.duration || 0]);
  /* the cabin picks albums itself: load a given track, start it at a given second */
  window.__rave.tracks = PLAYLIST;
  Object.defineProperty(window.__rave, "index", { get: () => curIndex });
  window.__rave.play = async (i, at = 0) => {
    pos_i = Math.max(0, order.indexOf(i));
    if (curIndex !== i) loadTrack(i);
    const seek = () => { try { audio.currentTime = at; } catch (e) { /* not seekable yet */ } };
    if (audio.readyState >= 1) seek();
    else { audio.addEventListener("loadedmetadata", seek, { once: true }); audio.addEventListener("canplay", () => { if (Math.abs(audio.currentTime - at) > 0.6 && audio.currentTime < at) seek(); }, { once: true }); }
    if (soundOn) audio.play().catch(() => {});
  };
  window.__rave.setLoop = (b) => { audio.loop = !!b; };
  Object.defineProperty(window.__rave, "want", { get: () => wantSound });
  pPlay.addEventListener("change", () => enableSound(pPlay.checked));
  pNext.addEventListener("click", () => { if (!started) enableSound(true); else nextTrack(); });
  if (PLAYLIST.length < 2) pNext.title = "Add more tracks to the playlist to shuffle";

  /* x: how far into Rave Mode you are. 0 = the section edge is at the far edge of the screen,
     1 = the section fills it. Silence until the neighbouring sheet (F1 above, CAD below) is
     mostly behind you, then a fast low-pass sweep from "through the wall" to fully open. */
  function raveReach() {
    const r = rave.getBoundingClientRect(), vh = window.innerHeight;
    if (r.top > 0) return (vh - r.top) / vh;
    if (r.bottom < vh) return r.bottom / vh;
    return 1;
  }
  const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  /* entering: silent until the neighbouring sheet is mostly passed, then a fast sweep open.
     leaving: the roll-off starts as the camera crosses the passenger window, tapers through the drop,
     and reaches silence exactly when the theme has morphed back to paper (--dk = 0). */
  function updateSpatial() {
    const r = rave.getBoundingClientRect(), vh = window.innerHeight;
    let gain, cutoff;
    if (r.top > 0) {
      const x = raveReach();
      gain = ease(0.14, 0.5, x);
      cutoff = 20000 * Math.pow(260 / 20000, 1 - ease(0.14, 0.42, x));
    } else {
      /* one continuous exit: half of it while climbing out of the passenger window and dropping to the road,
         the other half across the morph back to paper; silent exactly when --dk reaches 0 */
      const cp = window.__carShown === undefined ? 0 : window.__carShown;
      const inCar = ease(0.84, 1.0, cp);
      const morph = r.bottom >= vh ? 0 : 1 - Math.max(0, r.bottom) / vh;
      const e = Math.min(1, 0.5 * inCar + 0.5 * morph);
      gain = Math.pow(1 - e, 1.7);
      cutoff = 20000 * Math.pow(220 / 20000, Math.pow(e, 0.75));
    }
    const hold = window.__raveFilter;
    if (hold !== undefined) cutoff = Math.min(cutoff, 20000 * Math.pow(480 / 20000, 1 - hold));
    const s = swell();
    gain *= s; cutoff = Math.min(cutoff, 20000 * Math.pow(420 / 20000, 1 - s));
    if (ctx && soundOn) {
      gainNode.gain.setTargetAtTime(gain, ctx.currentTime, 0.12);
      lpf.frequency.setTargetAtTime(cutoff, ctx.currentTime, hold !== undefined && hold > 0.98 ? 0.03 : 0.1);
    }
  }

  /* ================= main loop ================= */
  let raveVisible = false;
  new IntersectionObserver((e) => { raveVisible = e.at(-1).isIntersecting; }, { rootMargin: "40% 0px" }).observe(rave);

  let lastPinKey = "", pinIdle = 0, lastLedOp = "";
  function frame(now) {
    const op = !window.__carActive && lastDk > 0 ? lastDk.toFixed(3) : "0";
    if (op !== lastLedOp) { lastLedOp = op; canvas.style.opacity = op; }
    const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016;
    lastT = now;
    /* scroll-driven state only moves when the scroll position or viewport does; skip the layout reads otherwise
       (a full refresh still runs every 30 frames to catch late layout changes such as fonts or images) */
    const key = window.scrollY + "|" + window.innerHeight + "|" + window.innerWidth;
    if (key !== lastPinKey || ++pinIdle > 30) { lastPinKey = key; pinIdle = 0; updatePins(); }
    if (soundOn) updateSpatial();
    if (soundOn) ghost = null;
    if (window.__pv && !window.__pv.on && window.__pv.k === 1) { requestAnimationFrame(frame); return; }
    if (raveVisible || soundOn) {
      if (ghost && ghost.frames && !(window.__pv && window.__pv.reduce)) { ghost.t += dt; if (ghost.t > ghost.frames.total / ghost.frames.fps - 0.1) ghost.t = 0; }
      const usedNative = ghost ? applyNative(ghost.frames, ghost.t) : soundOn && applyNative(native, audio.currentTime);
      if (!usedNative && !(soundOn && worklet)) engineStep(soundOn && analyser ? analyser : null);
      if (raveVisible) {
        const rr = rave.getBoundingClientRect();
        const span = rr.height - window.innerHeight;
        if (!window.__carActive) drawLeds(rr, window.innerHeight, span > 0 ? clamp(-rr.top / span, 0, 1) : 0);
        if (!window.__pv || window.__pv.k < 0.5) drawFluid(dt);
      }
      mBass.style.width = (engine.liveBass * 100).toFixed(1) + "%";
      mTreb.style.width = (engine.liveTreble * 100).toFixed(1) + "%";
      const lv = [engine.liveBass, engine.liveTreble, (engine.liveBass + engine.liveTreble) / 2, engine.liveBass * 0.7];
      if (!soundBtn.hidden) soundBars.forEach((b, i) => { b.style.height = (soundOn ? 3 + lv[i] * 9 : 3) + "px"; });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

/* Sheet fit: every pinned stage reports how much of its reference layout (the 1249×679 stage of a 1440×900 screen) fits.
   --fit scales the big type; --fitp scales the floating panels but never below the size where their 10–12px mono text
   stops being legible. Both are applied in CSS, so on short or narrow screens captions, panels and the end copy shrink
   together instead of running into each other. */
(() => {
  const REF_W = 1249, REF_H = 679;
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const { width, height } = e.contentRect;
      if (!width || !height) continue;
      const fit = Math.max(0.5, Math.min(1, width / REF_W, height / REF_H));
      e.target.style.setProperty("--fit", fit.toFixed(3));
      e.target.style.setProperty("--fitp", Math.max(0.74, fit).toFixed(3));
    }
  });
  document.querySelectorAll(".ll-stage, .tb-stage, .f1-stage").forEach((s) => ro.observe(s));
})();

/* Hero fit: place the layer stack in the free box next to the name block (landscape) or under it (portrait / narrow),
   above the title block, at the largest size whose exploded view and callouts still fit there. */
(() => {
  const frame = document.querySelector("#hero .frame");
  const wrap = document.getElementById("explodeBtn");
  const copy = document.querySelector("#hero .hero-copy");
  const tb = document.querySelector("#hero .titleblock");
  if (!frame || !wrap || !copy || !tb) return;
  const ANNOT = 78, MARGIN = 24;
  function fit() {
    const W = frame.clientWidth, H = frame.clientHeight;
    if (!W || !H) return;
    const cx0 = copy.offsetLeft, cy0 = copy.offsetTop;
    let copyR = cx0, copyB = cy0;
    for (const el of copy.children) {   /* the copy's real ink box, not its max-width box */
      const r = document.createRange(); r.selectNodeContents(el);
      for (const q of r.getClientRects()) {
        const f = frame.getBoundingClientRect();
        copyR = Math.max(copyR, q.right - f.left); copyB = Math.max(copyB, q.bottom - f.top);
      }
    }
    const tbTop = H - tb.offsetHeight;
    const portrait = W < 860 || W < H * 1.05;
    const CALLOUT = W < 860 ? 130 : 240;   /* narrow layout hides the callouts' small print */
    frame.classList.toggle("portrait", portrait);
    if (portrait) {
      /* Portrait gets two placements and CSS blends them with --x. Collapsed: the name block owns the top, the stack
         sits centred (plates only, the callouts are hidden) in the space under it with the note above. Exploded: the
         name block has faded and the exploded-view note is a short line up top, so the stack and its callouts get
         everything between that note and the title block, centred as one unit. */
      const note = frame.querySelector(".hero-copy2");
      const noteB = note ? note.offsetTop + note.offsetHeight : copyB;
      const x0 = MARGIN, x1 = W - MARGIN, bw = x1 - x0;
      /* collapsed: the plates' iso footprint is ~0.62s wide and ~0.5s tall around the wrap centre; the note hangs
         above it, so reserve ANNOT on top */
      /* the note's box: it sits with its bottom at 0.16s from the wrap top (bottom: 84%) and its left at 0.44s */
      const an = wrap.querySelector(".annot");
      const aH = an ? an.offsetHeight + 8 : 56;
      const c = { y0: copyB + 10, y1: tbTop - 10 };
      /* vertically: note top (0.16s - aH) down to the collapsed plates' bottom (~0.78s) */
      const s0 = Math.max(130, Math.min(280, (c.y1 - c.y0 - aH) / 0.62, bw / 0.95));
      const top0 = c.y0 + Math.max(0, (c.y1 - c.y0 - aH - 0.62 * s0) / 2) + aH - 0.16 * s0;
      /* horizontally the plates are centred; CSS centres the note over them in portrait */
      const left0 = W / 2 - s0 / 2;
      const cy0 = top0 + s0 / 2;
      /* exploded: plates 0.06s–0.94s plus callouts from 0.91s; the exploded column reaches ~0.57s either side of centre */
      const e = { y0: noteB + 18, y1: tbTop - 18 };
      const s1 = Math.max(150, Math.min(420, (bw - CALLOUT) / 0.85, (e.y1 - e.y0) / 1.14));
      const footW = 0.85 * s1 + CALLOUT;
      const cy1 = (e.y0 + e.y1) / 2;
      wrap.style.setProperty("--s0", `${s0.toFixed(0)}px`);
      wrap.style.setProperty("--sx0", `${left0.toFixed(0)}px`);
      wrap.style.setProperty("--sy0", `${(cy0 - s0 / 2).toFixed(0)}px`);
      wrap.style.setProperty("--s1", `${s1.toFixed(0)}px`);
      wrap.style.setProperty("--sx1", `${(x0 + Math.max(0, (bw - footW) / 2) - 0.06 * s1).toFixed(0)}px`);
      wrap.style.setProperty("--sy1", `${(cy1 - s1 / 2).toFixed(0)}px`);
      wrap.style.setProperty("--gap", `${(0.239 * s1).toFixed(1)}px`);
      wrap.style.setProperty("--gap0", `${(0.03 * s1).toFixed(1)}px`);
      wrap.classList.remove("fitted");
      wrap.classList.add("fitted-p");
      return;
    }
    wrap.classList.remove("fitted-p");
    /* region the exploded stack (plus callouts on its right, plus the note above it) must stay inside */
    const box = portrait
      ? { x0: MARGIN, x1: W - MARGIN, y0: copyB + 12, y1: tbTop - 10 }
      : { x0: copyR + 40, x1: W - MARGIN, y0: MARGIN, y1: tbTop - 10 };
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    /* footprint of a stack of size s (wrap is s × s): plates run 0.06s–0.94s across with callouts from 0.91s plus
       CALLOUT; vertically the note sits ANNOT above the wrap and the exploded plates reach 0.57s below its centre */
    const s = Math.max(150, Math.min(460, (bw - CALLOUT) / 0.85, (bh - ANNOT) / 1.07));
    const footW = 0.85 * s + CALLOUT, footH = 1.07 * s + ANNOT;
    const left = box.x0 + Math.max(0, (bw - footW) / 2) - 0.06 * s;
    const top = box.y0 + Math.max(0, (bh - footH) / 2) + ANNOT;
    wrap.style.setProperty("--s", `${s.toFixed(0)}px`);
    wrap.style.setProperty("--sx", `${left.toFixed(0)}px`);
    wrap.style.setProperty("--sy", `${top.toFixed(0)}px`);
    wrap.style.setProperty("--gap", `${(0.239 * s).toFixed(1)}px`);
    wrap.style.setProperty("--gap0", `${(0.03 * s).toFixed(1)}px`);
    wrap.classList.add("fitted");
  }
  new ResizeObserver(fit).observe(frame);
  if (document.fonts) document.fonts.ready.then(fit);
  fit();
})();
