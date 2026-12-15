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
    { src: "assets/audio/seven-nation-army.mp3", title: "Seven Nation Army", artist: "The White Stripes", cover: "assets/audio/seven-nation-army.jpg", drop: 6.0, hue: 10, sat: 0.4 },
    { src: "assets/audio/father-stretch-my-hands.mp3", title: "Father Stretch My Hands Pt. 1", artist: "Kanye West", cover: "assets/audio/father-stretch-my-hands.jpg", drop: 6.0, hue: 19, sat: 0.49 },
    { src: "assets/audio/flower-in-a-hurricane.mp3", title: "Flower In A Hurricane", artist: "Justice ft. Tame Impala, SZA, King Gizzard & the Lizard Wizard", cover: "assets/audio/flower-in-a-hurricane.jpg", drop: 6.0, hue: 339, sat: 0.27 },
    { src: "assets/audio/stolen-dance.mp3", title: "Stolen Dance", artist: "Milky Chance", cover: "assets/audio/stolen-dance.jpg", drop: 6.0, hue: 149, sat: 0.47 },
    { src: "assets/audio/willow.mp3", title: "willow", artist: "Taylor Swift", cover: "assets/audio/willow.jpg", drop: 6.0, hue: 21, sat: 0.09 }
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

  /* hero: scrolling works from the first frame. The first scroll trips the explode detent; clicking the stack
     toggles it too. Nothing blocks the page and nothing starts sound. */
  const hero = document.getElementById("hero");
  const explodeBtn = document.getElementById("explodeBtn");
  const root = document.documentElement;
  let heroLocked = false;
  let scrollAnim = null;
  const heroSpan = () => hero.offsetHeight - window.innerHeight;
  function unlockHero() {
    if (!heroLocked) return;
    heroLocked = false;
    root.classList.remove("hero-locked");
  }
  let autoScrolling = false;
  /* opts.dur: glide length in ms; opts.inOut: ease in AND out (a camera move), instead of a fast start */
  function scrollToY(y, opts = {}) {
    cancelAnimationFrame(scrollAnim);
    autoScrolling = true;
    const from = window.scrollY, t0 = performance.now(), dur = reduceMotion ? 1 : (opts.dur || 1100);
    const ease = opts.inOut ? (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2) : (u) => 1 - Math.pow(1 - u, 4);
    const step = (now) => {
      const u = clamp((now - t0) / dur, 0, 1), e = ease(u);
      window.scrollTo({ top: from + (y - from) * e, behavior: "instant" });
      if (u < 1) scrollAnim = requestAnimationFrame(step); else { autoScrolling = false; if (opts.then) opts.then(); }
    };
    scrollAnim = requestAnimationFrame(step);
  }
  const stopScrollAnim = () => { cancelAnimationFrame(scrollAnim); autoScrolling = false; };

  /* ---------- detent scroll lock ----------
     Trackpads keep firing wheel events for a second or more after the fingers lift, which would
     carry a flick straight through several detents. When a detent trips from the user's own
     wheel/touch input, the page is pinned at that detent's anchor for its animation, and the rest
     of the momentum is swallowed: inertia arrives as a run of shrinking deltas, so the lock holds
     until that run stops (a 140 ms gap) or a delta jumps up, which means a fresh swipe has started.
     Nav links, the hero tap's auto-scroll and scrollbar drags never lock. */
  const LOCK_MAX = 950;
  let lastUserInput = -1e9, lockOn = false, lockUntil = 0, lockAnchor = 0, lastWheelT = 0, lastWheelAbs = 0;
  const userDriven = () => !autoScrolling && performance.now() - lastUserInput < 350;
  function releaseLock() { lockOn = false; }
  function detentLock(sec, frac, ms) {
    if (!userDriven() || reduceMotion) return;
    const span = sec.offsetHeight - window.innerHeight;
    lockAnchor = Math.round(sec.getBoundingClientRect().top + window.scrollY + span * clamp(frac, 0, 1));
    /* hold only long enough to swallow the flick's momentum; the detent's animation keeps playing after release */
    lockUntil = performance.now() + Math.min(ms, LOCK_MAX);
    lockOn = true;
    lastWheelAbs = Infinity;
    window.scrollTo({ top: lockAnchor, behavior: "instant" });
  }
  window.__detentLock = detentLock;
  window.addEventListener("wheel", (e) => {
    const now = performance.now(), a = Math.abs(e.deltaY) + Math.abs(e.deltaX);
    if (lockOn) {
      const fresh = now - lastWheelT > 140 || a > lastWheelAbs * 1.6 + 6;
      if (now > lockUntil && fresh) releaseLock();
      else { e.preventDefault(); lastWheelT = now; lastWheelAbs = a; return; }
    }
    lastWheelT = now; lastWheelAbs = a; lastUserInput = now;
  }, { passive: false });
  window.addEventListener("touchmove", (e) => {
    if (lockOn) { if (performance.now() > lockUntil) releaseLock(); else { e.preventDefault(); return; } }
    lastUserInput = performance.now();
  }, { passive: false });
  window.addEventListener("touchend", () => { if (lockOn && performance.now() > lockUntil) releaseLock(); }, { passive: true });
  window.addEventListener("scroll", () => {
    if (lockOn && Math.abs(window.scrollY - lockAnchor) > 2) window.scrollTo({ top: lockAnchor, behavior: "instant" });
  }, { passive: true });
  setInterval(() => { if (lockOn && performance.now() > lockUntil && performance.now() - lastWheelT > 140) releaseLock(); }, 60);
  /* hero wheel glide: a wheel/trackpad flick on the landing sheet never scrolls natively. The first tick hands off to
     one smooth programmatic glide (down to the exploded view, or back up to the top), and the rest of the flick's
     momentum is swallowed until the wheel goes quiet. Letting the flick move the page and then pinning it back to the
     detent's anchor is what made hard scrolls jitter. Runs in the capture phase so the lock/nudge/stop handlers
     below never see these events. */
  let heroGlide = false, heroGlideWheelT = 0, heroGlideAbs = 0;
  window.addEventListener("wheel", (e) => {
    const now = performance.now(), a = Math.abs(e.deltaY);
    if (heroGlide) {
      const fresh = now - heroGlideWheelT > 140 || a > heroGlideAbs * 1.6 + 6;
      if (autoScrolling || !fresh) { e.preventDefault(); e.stopImmediatePropagation(); heroGlideWheelT = now; heroGlideAbs = a; return; }
      heroGlide = false;
    }
    if (heroLocked || lockOn || e.ctrlKey || Math.abs(e.deltaX) > a) return;
    const span = heroSpan(), y = window.scrollY;
    const down = e.deltaY > 0 && y < span * 0.5;
    const up = e.deltaY < 0 && y > 0 && y <= span + 2;
    if (!down && !up) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    heroGlide = true; heroGlideWheelT = now; heroGlideAbs = a;
    scrollToY(down ? span : 0, { dur: 900 });
  }, { passive: false, capture: true });
  window.addEventListener("wheel", stopScrollAnim, { passive: true });
  window.addEventListener("touchstart", stopScrollAnim, { passive: true });
  function toggleHero(force) {
    const wasLocked = heroLocked;
    unlockHero();
    const p = parseFloat(hero.style.getPropertyValue("--p")) || 0;
    const open = wasLocked ? true : force !== undefined ? force : p < 0.5;
    if (!wasLocked && force === true && p >= 0.5) return;
    scrollToY(open ? heroSpan() : 0);
  }
  /* trying to scroll before tapping gives the note a nudge instead */
  const annot = hero.querySelector(".annot");
  const nudge = () => { if (!heroLocked || !annot) return; annot.classList.remove("nudge"); void annot.offsetWidth; annot.classList.add("nudge"); };
  window.addEventListener("wheel", (e) => { if (heroLocked) { e.preventDefault(); nudge(); } }, { passive: false });
  window.addEventListener("touchmove", (e) => { if (heroLocked) { e.preventDefault(); nudge(); } }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if (heroLocked && ["ArrowDown", "PageDown", "End", " "].includes(e.key) && !e.target.closest("button, a, input")) { e.preventDefault(); toggleHero(true); }
  });
  /* the nav and in-page links always work */
  document.addEventListener("click", (e) => { const a = e.target.closest('a[href^="#"]'); if (a) unlockHero(); }, true);
  /* arrival: while the landing sheet is untouched (top of the page, stack not taken apart), CV and Email sit in the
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

  const originSection = document.getElementById("origin");
  const originTrack = document.getElementById("originTrack");
  const rave = document.getElementById("rave");

  function measureTravel() {
    originSection.style.setProperty("--travel", Math.max(0, originTrack.scrollWidth - window.innerWidth) + "px");
  }
  measureTravel();
  window.addEventListener("resize", measureTravel);
  if (document.fonts) document.fonts.ready.then(measureTravel);

  /* ---------- detents ----------
     A detent turns a scroll threshold into a switch: crossing it plays one timed animation to the
     next state (written to --x), and scroll position never scrubs it. Each detent has a forward trip
     point and a slightly earlier untrip point so hovering on the edge can't flicker. */
  const easeIO = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const detents = [];
  function makeDetent(el, opts) {
    /* prop: the custom property the detent writes (default --x). A sheet whose own CSS never reads it can use a
       registered, non-inheriting property (see @property --f1x) so each frame restyles one element, not the subtree. */
    const d = { el, prop: "--x", ...opts, idx: 0, from: 0, to: 0, t0: 0, x: 0, init: false };
    detents.push(d);
    return d;
  }
  function setDetent(d, idx, now) {
    const to = d.value(idx);
    if (!d.init) { d.idx = idx; d.x = d.from = d.to = to; d.init = true; d.el.style.setProperty(d.prop, to.toFixed(4)); return; }
    if (idx === d.idx && to === d.to) return;
    /* a user gesture moves one detent at a time, and the page is caught at that detent */
    if (userDriven() && Math.abs(idx - d.idx) > 1) idx = d.idx + Math.sign(idx - d.idx);
    if (idx !== d.idx && d.anchor) detentLock(d.el, d.anchor(idx, idx > d.idx), d.dur);
    const toC = d.value(idx);
    d.idx = idx; d.from = d.x; d.to = toC; d.t0 = now;
    if (!detentRaf) detentRaf = requestAnimationFrame(tickDetents);
  }
  let detentRaf = 0;
  function tickDetents(now) {
    detentRaf = 0;
    let moving = false;
    for (const d of detents) {
      if (d.x === d.to) continue;
      const u = reduceMotion ? 1 : clamp((now - d.t0) / d.dur, 0, 1);
      d.x = u >= 1 ? d.to : d.from + (d.to - d.from) * easeIO(u);
      d.el.style.setProperty(d.prop, d.x.toFixed(4));
      if (u < 1) moving = true;
    }
    if (moving) detentRaf = requestAnimationFrame(tickDetents);
  }

  /* hero: collapsed ↔ exploded */
  const heroDetent = makeDetent(hero, { dur: 1100, value: (i) => i, anchor: (i) => i, pick: (p, cur) => (cur === 0 ? (p >= 0.12 ? 1 : 0) : (p < 0.07 ? 0 : 1)) });

  /* index carousel: the track follows the scroll continuously (no stops, no scroll lock, so the page's momentum
     carries straight through), eased a little so it glides rather than tracks 1:1. The first and last 6% of the
     pin hold the ends still. A dimension line under the cards shows where you are and that scrolling moves it. */
  const originCards = [...originTrack.querySelectorAll(".o-card")];
  const oLine = document.getElementById("oLine"), oCount = document.getElementById("oCount");
  const O_IN = 0.06, O_SPAN = 0.88;
  let originStops = [0], rulerStops = [0, 1];
  function measureStops() {
    const travel = Math.max(1, originTrack.scrollWidth - window.innerWidth);
    /* where each card sits centred, as a fraction of the track's travel */
    originStops = originCards.map((c) => clamp((c.offsetLeft - (window.innerWidth - c.offsetWidth) / 2) / travel, 0, 1));
    /* strictly increasing version for the ruler: ends pinned to 0 and 1, cards that can't centre spread between */
    const n = originStops.length - 1;
    rulerStops = originStops.map((v, i) => (i === 0 ? 0 : i === n ? 1 : v));
    for (let i = 1; i < n; i++) rulerStops[i] = Math.max(rulerStops[i], rulerStops[i - 1] + 0.02);
    for (let i = n - 1; i > 0; i--) rulerStops[i] = Math.min(rulerStops[i], rulerStops[i + 1] - 0.02);
    if (oLine) {
      oLine.querySelectorAll(".o-tick").forEach((t) => t.remove());
      originCards.forEach((c, i) => {
        const t = document.createElement("i");
        t.className = "o-tick";
        t.style.left = `${((i / Math.max(1, originCards.length - 1)) * 100).toFixed(2)}%`;
        t.dataset.n = String(i + 1).padStart(3, "0");
        oLine.appendChild(t);
      });
    }
  }
  let oX = 0, oT = 0, oRaf = 0, oLast = 0, oShown = -1;
  function originTarget() {
    const p = parseFloat(originSection.style.getPropertyValue("--p")) || 0;
    return clamp((p - O_IN) / O_SPAN, 0, 1);
  }
  function originTick(now) {
    oRaf = 0;
    const dt = oLast ? Math.min(0.05, (now - oLast) / 1000) : 0.016;
    oLast = now;
    oX += (oT - oX) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 11));
    if (Math.abs(oT - oX) < 0.0004) oX = oT;
    originSection.style.setProperty("--x", oX.toFixed(4));
    /* the ruler runs card to card: piecewise-linear between the points where each card is centred */
    const st = rulerStops, n1 = st.length - 1;
    let rul = 1;
    for (let i = 1; i <= n1; i++) if (oX <= st[i]) { rul = (i - 1 + (oX - st[i - 1]) / Math.max(1e-6, st[i] - st[i - 1])) / n1; break; }
    originSection.style.setProperty("--oi", rul.toFixed(4));
    const k = Math.round(rul * n1);
    if (k !== oShown && oCount) { oShown = k; oCount.textContent = String(k + 1); }
    if (oX !== oT) oRaf = requestAnimationFrame(originTick); else oLast = 0;
  }
  function originFollow() {
    const t = originTarget();
    if (t === oT && oX === oT) return;
    oT = t;
    if (!oRaf) oRaf = requestAnimationFrame(originTick);
  }
  window.addEventListener("resize", measureStops);
  if (document.fonts) document.fonts.ready.then(measureStops);
  measureStops();

  /* the carousel also takes sideways input, and stays tied to the page: a sideways swipe over the cards (trackpad,
     shift+wheel, or a finger on a phone) scrolls the page to the next card's stop, so the vertical position and the
     card in view always agree. One card per gesture; the swipe's trailing momentum is swallowed. */
  function stepOrigin(dir) {
    let k = 0, best = 9;
    originStops.forEach((v, i) => { const d = Math.abs(v - oT); if (d < best) { best = d; k = i; } });
    const i = clamp(k + dir, 0, originStops.length - 1);
    const top = originSection.getBoundingClientRect().top + window.scrollY;
    scrollToY(top + (originSection.offsetHeight - window.innerHeight) * (O_IN + originStops[i] * O_SPAN), { dur: 700 });
  }
  let hAcc = 0, hLastT = 0, hFired = false;
  document.addEventListener("wheel", (e) => {
    if (!(e.target instanceof Element) || !e.target.closest("#originTrack")) return;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    if (Math.abs(dx) <= Math.abs(dy)) return;
    /* a sideways gesture: keep it away from the page's own wheel handling and the browser's back-swipe */
    e.preventDefault();
    e.stopPropagation();
    const now = performance.now();
    if (now - hLastT > 180) { hAcc = 0; hFired = false; }
    hLastT = now;
    hAcc += dx;
    if (!hFired && Math.abs(hAcc) > 40) { hFired = true; stepOrigin(Math.sign(hAcc)); }
  }, { capture: true, passive: false });
  let tX = 0, tY = 0, tArmed = false;
  originTrack.addEventListener("touchstart", (e) => { tX = e.touches[0].clientX; tY = e.touches[0].clientY; tArmed = true; }, { passive: true });
  originTrack.addEventListener("touchmove", (e) => {
    if (!tArmed) return;
    const dx = e.touches[0].clientX - tX, dy = e.touches[0].clientY - tY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) { tArmed = false; stepOrigin(dx < 0 ? 1 : -1); }
    else if (Math.abs(dy) > 40) tArmed = false;
  }, { passive: true });

  /* DWG 003: four reel stops (Monaco → Hungaroring → Spa → Las Vegas), then the ranking. js/f1.js reads --f1x */
  const f1Sec = document.getElementById("f1");
  if (f1Sec) {
    const F1_TRIP = [0.14, 0.33, 0.52, 0.72], F1_BACK = 0.03;
    makeDetent(f1Sec, {
      prop: "--f1x",
      dur: 1300, value: (i) => i,
      anchor: (i, fwd) => (fwd ? F1_TRIP[i - 1] + 0.005 : F1_TRIP[i] - F1_BACK - 0.005),
      pick: (p, cur) => {
        let i = cur;
        while (i < F1_TRIP.length && p >= F1_TRIP[i]) i++;
        while (i > 0 && p < F1_TRIP[i - 1] - F1_BACK) i--;
        return i;
      }
    });
  }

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
    const prog = r.height > vh ? clamp(-r.top / span, 0, 1) : clamp((mid - r.top) / Math.max(1, r.height), 0, 1);
    sheetProg.style.transform = `scaleX(${prog.toFixed(4)})`;
    if (cur === lastSheet) return;
    lastSheet = cur;
    sheetNow.textContent = cur.dataset.sheet;
    for (const a of navLinks) {
      if (a.dataset.for.split(" ").includes(cur.id)) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
  }

  /* ---------- sheet steppers: up/down buttons that jump a project sheet to its previous/next state ----------
     Each stop sits just past a detent's trip point (or inside a caption band), so a click lands on a settled state
     and the sheet's own timed animation plays exactly as if the visitor had scrolled there. Past the last state,
     "next" goes on to the following sheet; before the first, "previous" goes back to the one above. */
  const STEP_STOPS = {
    lecturelens: [0.03, 0.23, 0.53, 0.82],
    turbine: [0.03, 0.15, 0.37, 0.59, 0.82],
    f1: [0.03, 0.17, 0.36, 0.55, 0.76],
    rave: [0.04, 0.1, 0.23, 0.33, 0.49, 0.59],
    cad: [0.03, 0.25, 0.6]
  };
  const stepSections = [];
  const pinSpan = (sec) => Math.max(1, sec.offsetHeight - window.innerHeight);
  const pinTop = (sec) => sec.getBoundingClientRect().top + window.scrollY;
  const pinProg = (sec) => clamp((window.scrollY - pinTop(sec)) / pinSpan(sec), 0, 1);
  const stopIndex = (stops, p) => { let i = 0; for (let k = 0; k < stops.length; k++) if (p >= stops[k] - 0.012) i = k; return i; };
  for (const [id, stops] of Object.entries(STEP_STOPS)) {
    const sec = document.getElementById(id);
    const sticky = sec && sec.querySelector(".sticky");
    if (!sticky) continue;
    const name = (sec.dataset.sheet || id).split("·").pop().trim();
    const box = document.createElement("div");
    box.className = "stepper";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `${name}: step through the animation`);
    box.innerHTML =
      `<button type="button" class="step-btn" data-dir="-1" aria-label="Previous state">` +
        `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8 L6 4 L10 8"/></svg></button>` +
      `<span class="step-count" aria-live="polite"><b>1</b> / ${stops.length}</span>` +
      `<button type="button" class="step-btn" data-dir="1" aria-label="Next state">` +
        `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4 L6 8 L10 4"/></svg></button>`;
    sticky.appendChild(box);
    const entry = { sec, stops, count: box.querySelector(".step-count b"), last: -1 };
    stepSections.push(entry);
    box.addEventListener("click", (e) => {
      const btn = e.target.closest(".step-btn");
      if (!btn) return;
      const dir = +btn.dataset.dir, p = pinProg(sec), i = stopIndex(stops, p);
      const glide = {};
      /* leaving Rave Mode: step onto the climb-out trip point, let the camera finish getting out of the car
         (its own 3.4 s animation), then carry on into the next sheet */
      if (id === "rave" && dir > 0 && stops[i + 1] === undefined) {
        const after = sec.nextElementSibling;
        scrollToY(pinTop(sec) + 0.8 * pinSpan(sec), { then: () => setTimeout(() => after && scrollToY(pinTop(after)), 3500) });
        return;
      }
      if (dir > 0) {
        const next = stops[i + 1];
        if (next !== undefined) scrollToY(pinTop(sec) + next * pinSpan(sec), glide);
        else { const after = sec.nextElementSibling; if (after) scrollToY(pinTop(after)); }
      } else {
        /* part-way past a state: go back to it; sitting on it: go to the one before */
        const prev = p > stops[i] + 0.03 ? stops[i] : stops[i - 1];
        if (prev !== undefined) scrollToY(pinTop(sec) + prev * pinSpan(sec), glide);
        else {
          let before = sec.previousElementSibling;
          while (before && !before.matches("section")) before = before.previousElementSibling;
          if (before) scrollToY(pinTop(before));
        }
      }
    });
  }
  function updateSteppers() {
    for (const s of stepSections) {
      const r = s.sec.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      const i = stopIndex(s.stops, pinProg(s.sec));
      if (i !== s.last) { s.last = i; s.count.textContent = String(i + 1); }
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
    updateSteppers();
    const vh = window.innerHeight;
    for (const s of pins) {
      const r = s.getBoundingClientRect();
      const span = r.height - vh;
      const v = (span > 0 ? clamp(-r.top / span, 0, 1) : 0).toFixed(4);
      /* only write when it changed: an identical write still costs a style pass on the whole pinned subtree */
      if (s._p !== v) { s._p = v; s.style.setProperty("--p", v); }
    }
    const now = performance.now();
    for (const d of detents) setDetent(d, d.pick(parseFloat(d.el.style.getPropertyValue("--p")) || 0, d.idx), now);
    originFollow();
    explodeBtn.setAttribute("aria-pressed", String(heroDetent.idx === 1));
    const rr = rave.getBoundingClientRect();
    /* --dk: paper → night as Rave Mode arrives, night → paper as it leaves */
    const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const dk = Math.min(sm(vh * 0.95, vh * 0.15, rr.top), sm(-vh * 0.05, vh * 0.8, rr.bottom));
    if (Math.abs(dk - lastDk) > 0.002 || (dk === 0) !== (lastDk === 0) || (dk === 1) !== (lastDk === 1)) {
      document.documentElement.style.setProperty("--dk", dk.toFixed(3));
      lastDk = dk;
    }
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

  /* palette from album art: port of extract_color_candidates() + resolve_palette() in main.py */
  function extractCandidates(img) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 48;
    const cx = cv.getContext("2d", { willReadFrequently: true });
    cx.imageSmoothingEnabled = false;
    cx.drawImage(img, 0, 0, 48, 48);
    const d = cx.getImageData(0, 0, 48, 48).data, px = [];
    for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
    /* 12-colour quantise (k-means stands in for Pillow's FASTOCTREE) */
    const K = 12;
    let cents = Array.from({ length: K }, (_, i) => px[Math.floor(((i + 0.5) / K) * px.length)].slice());
    let counts = new Array(K).fill(0);
    for (let it = 0; it < 8; it++) {
      const sums = cents.map(() => [0, 0, 0]); counts = new Array(K).fill(0);
      for (const p of px) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < K; i++) { const c = cents[i], dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } }
        sums[bi][0] += p[0]; sums[bi][1] += p[1]; sums[bi][2] += p[2]; counts[bi]++;
      }
      cents = cents.map((c, i) => (counts[i] ? sums[i].map((v) => v / counts[i]) : c));
    }
    const out = [];
    cents.forEach((c, i) => {
      if (!counts[i]) return;
      const hsv = rgb2hsv(c);
      if (hsv[2] < 0.10) return;
      out.push({ rgb: c, hsv, score: hsv[1] * 0.6 + hsv[2] * 0.3 + (counts[i] / 2304) * 2.5 });
    });
    return out.sort((a, b) => b.score - a.score);
  }
  const CONES = [0.15, 0.25, 0.35, 0.50];
  const CONE_NAMES = ["Cozy", "Lounge", "Accurate", "Rave"];
  const cleanSub = (c) => { const m = Math.max(...c); return m ? c.map((v) => (v / m > 0.06 ? v : 0)) : [0, 0, 0]; };
  function resolvePalette(cands, cone) {
    if (!cands || !cands.length) return [[30, 30, 60], [255, 255, 255], [0, 150, 255]];
    const top = cands.slice(0, 6).map((c) => c.hsv[1]);
    const maxS = Math.max(...top), avgS = top.reduce((a, b) => a + b, 0) / top.length;
    if (maxS < 0.15 || (avgS < 0.08 && maxS < 0.25)) return [[28, 28, 34], [255, 255, 255], [180, 190, 205]];
    const maxH = CONES[cone];
    const bassH = cands[0].hsv;
    let trebH = null;
    for (const c of cands.slice(1)) {
      const hd = Math.min(Math.abs(bassH[0] - c.hsv[0]), 1 - Math.abs(bassH[0] - c.hsv[0]));
      if (hd >= 0.08 && hd <= maxH) { trebH = c.hsv; break; }
    }
    if (!trebH) trebH = [(bassH[0] + maxH / 2) % 1, bassH[1], bassH[2]];
    const bs = Math.max(0.4, bassH[1]);
    const treble = cleanSub(hsv2rgb([trebH[0], bs, 1]));
    const bass = cleanSub(hsv2rgb([bassH[0], bs, 1]));
    let mid = (bassH[0] + trebH[0]) / 2;
    if (Math.abs(bassH[0] - trebH[0]) > 0.5) mid = (mid + 0.5) % 1;
    return [hsv2rgb([mid, 0.35, 0.40]), bass, treble];
  }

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
    if (candidates) { engine.target = resolvePalette(candidates, +vibe.value); setPaletteVars(engine.target); sendPalette(engine.target); }
  }
  vibe.addEventListener("input", applyVibe);

  /* ---- native frames: recorded from RAVE_MODE/main.py itself (see the .rmv files) ----
     Header: "RMV1", fps u16, LED count u16, frame count u32; then zlib-deflated frames of
     [r,g,b × n][bass, treble][palette 3×rgb], all uint8. Played back locked to the audio clock. */
  let native = null;
  async function loadNative(src) {
    native = null;
    if (!("DecompressionStream" in window)) return;
    try {
      const res = await fetch(src.replace(/\.mp3$/, ".rmv"));
      if (!res.ok) return;
      const buf = new Uint8Array(await res.arrayBuffer());
      const dv = new DataView(buf.buffer);
      if (String.fromCharCode(...buf.subarray(0, 4)) !== "RMV1") return;
      const fps = dv.getUint16(4, true), n = dv.getUint16(6, true), total = dv.getUint32(8, true);
      const stream = new Blob([buf.subarray(12)]).stream().pipeThrough(new DecompressionStream("deflate"));
      const data = new Uint8Array(await new Response(stream).arrayBuffer());
      if (audio.src.endsWith(src.replace(/^.*\//, ""))) native = { src, fps, n, total, rec: n * 3 + 11, data };
    } catch (err) { native = null; }
  }
  function applyNative() {
    if (!native || native.n !== CFG.n) return false;
    const k = Math.min(native.total - 1, Math.max(0, Math.floor(audio.currentTime * native.fps)));
    const o = k * native.rec, d = native.data;
    for (let i = 0; i < native.n; i++) { engine.rs[i] = d[o + i * 3]; engine.gs[i] = d[o + i * 3 + 1]; engine.bs[i] = d[o + i * 3 + 2]; }
    const q = o + native.n * 3;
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
        coverSrc = t.cover;
        flipCover(t.cover);
        try { candidates = extractCandidates(img); applyVibe(); } catch (e) { candidates = null; }
      };
      img.src = t.cover;
    }
    engine.agc.onTrackChange();
    if (worklet) worklet.port.postMessage({ type: "trackChange" });
  }

  function prevTrack() {
    if (!started) { setSound(true); return; }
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
    get title() { return started ? pTitle.textContent : ""; },
    get artist() { return started ? pArtist.textContent : ""; },
    get coverSrc() { return coverSrc; },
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
      await ctx.audioWorklet.addModule("js/rave-worklet.js?v=2611301534");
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

  async function setSound(on) {
    if (soundBtn.disabled) return;
    if (on) {
      if (!ctx) await buildGraph();
      if (ctx.state === "suspended") await ctx.resume();
      if (!started) { started = true; loadTrack(order[pos_i]); }
      try { await audio.play(); } catch (err) { pPlay.checked = false; return; }
    } else audio.pause();
    soundOn = on;
    soundBtn.setAttribute("aria-pressed", String(on));
    soundLabel.textContent = on ? "SOUND: ON" : "SOUND: OFF";
    pPlay.checked = on;
    const tg = document.getElementById("pToggle");
    if (tg) { tg.innerHTML = on ? ICON_PAUSE : ICON_PLAY; tg.setAttribute("aria-label", on ? "Pause" : "Play"); }
    pPlay.setAttribute("aria-label", on ? "Pause" : "Play");
    document.body.classList.toggle("sound-on", on);
  }
  /* sound is off until the visitor asks for it: the top-bar button, the car player, or the prompt inside Rave Mode */
  let wantSound = false;
  soundBtn.addEventListener("click", () => { enableSound(!soundOn); });
  soundBtn.setAttribute("aria-pressed", "false");
  soundLabel.textContent = "SOUND: OFF";
  pPlay.checked = false;
  /* turning sound on keeps whatever the cabin already cued (album + position), so the music matches the scene */
  async function enableSound(on) {
    wantSound = on;
    if (!on) { setSound(false); return; }
    const cuedIdx = curIndex, cuedAt = audio.currentTime || 0;
    if (!started && cuedIdx >= 0) pos_i = Math.max(0, order.indexOf(cuedIdx));
    await setSound(true);
    if (cuedIdx >= 0 && curIndex === cuedIdx && cuedAt > 0.5) {
      const seek = () => { try { audio.currentTime = cuedAt; } catch (e) { /* not seekable yet */ } };
      if (audio.readyState >= 1) seek(); else audio.addEventListener("loadedmetadata", seek, { once: true });
    }
  }
  const raveSoundBtn = document.getElementById("raveSound");
  if (raveSoundBtn) raveSoundBtn.addEventListener("click", () => enableSound(true));
  /* hooks for the in-car display */
  window.__rave.toggle = () => { enableSound(!soundOn); };
  window.__rave.wake = () => {};
  window.__rave.prev = prevTrack;
  const pToggle = document.getElementById("pToggle"), pPrev = document.getElementById("pPrev");
  pToggle.addEventListener("click", () => window.__rave.toggle());
  pPrev.addEventListener("click", prevTrack);
  window.__rave.next = () => { if (!started) setSound(true); else nextTrack(); };
  window.__rave.time = () => [audio.currentTime || 0, audio.duration || 0];
  /* the cabin picks albums itself: load a given track, start it at a given second */
  window.__rave.tracks = PLAYLIST;
  Object.defineProperty(window.__rave, "index", { get: () => curIndex });
  window.__rave.play = async (i, at = 0) => {
    pos_i = Math.max(0, order.indexOf(i));
    if (!started) { if (wantSound) await setSound(true); else loadTrack(i); }
    else if (curIndex !== i) loadTrack(i);
    const seek = () => { try { audio.currentTime = at; } catch (e) { /* not seekable yet */ } };
    if (audio.readyState >= 1) seek();
    else { audio.addEventListener("loadedmetadata", seek, { once: true }); audio.addEventListener("canplay", () => { if (Math.abs(audio.currentTime - at) > 0.6 && audio.currentTime < at) seek(); }, { once: true }); }
    if (soundOn) audio.play().catch(() => {});
  };
  window.__rave.setLoop = (b) => { audio.loop = !!b; };
  Object.defineProperty(window.__rave, "want", { get: () => wantSound });
  pPlay.addEventListener("change", () => { wantSound = pPlay.checked; setSound(pPlay.checked); });
  pNext.addEventListener("click", () => { if (!started) setSound(true); else nextTrack(); });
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
      const morph = r.bottom >= vh ? 0 : 1 - Math.max(0, lastDk);
      const e = Math.min(1, 0.5 * inCar + 0.5 * morph);
      gain = Math.pow(1 - e, 1.7);
      cutoff = 20000 * Math.pow(220 / 20000, Math.pow(e, 0.75));
    }
    const hold = window.__raveFilter;
    if (hold !== undefined) cutoff = Math.min(cutoff, 20000 * Math.pow(480 / 20000, 1 - hold));
    if (ctx && soundOn) {
      gainNode.gain.setTargetAtTime(gain, ctx.currentTime, 0.12);
      lpf.frequency.setTargetAtTime(cutoff, ctx.currentTime, hold !== undefined && hold > 0.98 ? 0.03 : 0.1);
    }
  }

  /* ================= main loop ================= */
  let raveVisible = false;
  new IntersectionObserver((e) => { raveVisible = e[0].isIntersecting; }, { rootMargin: "40% 0px" }).observe(rave);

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
    if (raveVisible || soundOn) {
      const usedNative = soundOn && applyNative();
      if (!usedNative && !(soundOn && worklet)) engineStep(soundOn && analyser ? analyser : null);
      if (raveVisible) {
        const rr = rave.getBoundingClientRect();
        const span = rr.height - window.innerHeight;
        if (!window.__carActive) drawLeds(rr, window.innerHeight, span > 0 ? clamp(-rr.top / span, 0, 1) : 0);
        drawFluid(dt);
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
