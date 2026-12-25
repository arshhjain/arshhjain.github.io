/* Chapters: free scrubbing for the pinned sheets.
   A section with data-chapters="First|Second|…" gets one number, q, that follows the scroll: 0 on the first chapter, 1 on
   the second, anything in between on the way. Nothing locks or snaps. The camera only slows down around each chapter, the
   way a car brakes for a corner, so the moments that matter get more of the scroll than the travel between them.
     data-stops="0 .24 .47 …"   where each chapter sits in the section's scroll (0 to 1); evenly spread if left out
     data-bar="off"             no chapter bar for this section
   Scenes read __chapters.q(section) once a frame and draw exactly what it says, whichever way it is moving. */
(() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const HOLD = 0.82;   /* 0: q runs evenly with the scroll; 1: it stands still on a chapter */
  const soft = (u) => u * (1 - HOLD) + HOLD * u * u * u * (u * (u * 6 - 15) + 10);
  const all = [];
  for (const el of document.querySelectorAll("[data-chapters]")) {
    const names = el.dataset.chapters.split("|"), n = names.length;
    const stops = el.dataset.stops ? el.dataset.stops.trim().split(/\s+/).map(Number) : names.map((_, i) => (n < 2 ? 0 : i / (n - 1) * 0.94));
    all.push({ el, names, stops, stick: el.querySelector(".sticky"), bar: el.dataset.bar !== "off", first: 0, top: 0, span: 1, q: -1, subs: [] });
  }
  const find = (el) => all.find((c) => c.el === el);

  let stale = true, touch = false, bar = null, vh = innerHeight;
  function measure() {
    stale = false; vh = innerHeight;
    for (const c of all) {
      c.top = c.el.getBoundingClientRect().top + scrollY;
      c.span = Math.max(1, c.el.offsetHeight - (c.stick ? c.stick.offsetHeight : vh));
    }
    if (bar) bar.step = bar.track.clientWidth / bar.names.length;
  }
  const spoil = () => { stale = true; };
  addEventListener("resize", spoil); addEventListener("load", spoil); new ResizeObserver(spoil).observe(document.body);
  document.fonts.ready.then(spoil);
  addEventListener("touchstart", () => { touch = true; }, { passive: true });
  addEventListener("wheel", () => { touch = false; }, { passive: true });

  function wanted(c) {
    const p = clamp((scrollY - c.top) / c.span, 0, 1), s = c.stops, last = s.length - 1;
    if (p <= s[0]) return 0;
    if (p >= s[last]) return last;
    let i = 0; while (p >= s[i + 1]) i++;
    const u = (p - s[i]) / (s[i + 1] - s[i]);
    return i + (calm.matches ? Math.round(u) : soft(u));
  }

  /* ---------- the bar: a small ruler with a tick for every chapter ---------- */
  const barred = all.filter((c) => c.bar);
  if (barred.length) {
    const names = barred.flatMap((c) => { const at = barred.slice(0, barred.indexOf(c)).reduce((s, q) => s + q.names.length, 0); c.first = at; return c.names; });
    const el = document.createElement("nav"); el.className = "chapbar"; el.setAttribute("aria-label", "Chapters");
    el.style.setProperty("--n", names.length);
    const label = document.createElement("span"), track = document.createElement("div"), head = document.createElement("i");
    label.className = "cb-name"; track.className = "cb-track"; head.className = "cb-head"; label.setAttribute("aria-hidden", "true");
    const btns = names.map((name, i) => { const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", `${i + 1} of ${names.length}: ${name}`); b.title = name; b.addEventListener("click", () => go(i)); track.append(b); return b; });
    track.append(head); el.append(label, track); scrub(track);
    /* one pinned section: the bar rides on its sheet. More than one: it stays on the screen while any of them is up */
    const alone = barred.length === 1 && barred[0].stick;
    if (alone) alone.append(el); else { el.classList.add("cb-fixed"); if (barred[0].el.classList.contains("dark")) el.classList.add("on-dark"); document.body.append(el); }
    bar = { el, label, track, head, btns, names, step: 0, at: -1, x: "", up: null, alone, held: null };
  }
  function go(i) {
    const c = barred.findLast((b) => b.first <= i), y = Math.round(c.top + c.stops[i - c.first] * c.span), far = Math.abs(i - Math.max(0, bar.at));
    if (window.__scrollToY && !calm.matches) window.__scrollToY(y, { dur: clamp(800 + far * 220, 900, 2000), inOut: true });
    else scrollTo({ top: y, behavior: "instant" });
  }
  /* the dot can be dragged along the ruler, and the page scrubs under it */
  function yAt(g) {
    const c = barred.findLast((b) => b.first <= g) || barred[0], last = c.stops.length - 1, k = clamp(g - c.first, 0, last), i = Math.min(last, Math.floor(k)), f = k - i;
    let lo = 0, hi = 1; if (f > 0) for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (soft(m) < f) lo = m; else hi = m; }
    return c.top + (c.stops[i] + (f > 0 ? lo * (c.stops[i + 1] - c.stops[i]) : 0)) * c.span;
  }
  function scrub(track) {
    let grab = null, slid = false; const free = () => { if (bar) bar.held = null; };
    track.addEventListener("pointerdown", (e) => { if (e.button) return; grab = { x: e.clientX, id: e.pointerId }; slid = false; });
    track.addEventListener("pointermove", (e) => {
      if (!grab || e.pointerId !== grab.id) return;
      if (!slid) { if (Math.abs(e.clientX - grab.x) < 4) return; slid = true; track.setPointerCapture(e.pointerId); track.classList.add("held"); }
      const r = track.getBoundingClientRect();
      if (window.__stopScroll) window.__stopScroll();
      bar.held = clamp((e.clientX - r.left) / r.width * bar.names.length - 0.5, 0, bar.names.length - 1);
      scrollTo({ top: yAt(bar.held), behavior: "instant" }); drawBar();
    });
    for (const n of ["pointerup", "pointercancel"]) track.addEventListener(n, () => { grab = null; free(); track.classList.remove("held"); });
    /* letting go is not a click on the chapter underneath */
    track.addEventListener("click", (e) => { if (slid) { slid = false; e.stopPropagation(); e.preventDefault(); } }, true);
  }
  function drawBar() {
    const c = barred.findLast((b) => scrollY >= b.top - vh * 0.5) || barred[0], g = bar.held ?? c.first + c.q, at = Math.round(g), x = `translateX(${((g + 0.5) * bar.step).toFixed(1)}px)`;
    if (x !== bar.x) { bar.x = x; bar.head.style.transform = x; }
    if (at !== bar.at) {
      if (bar.at >= 0) bar.btns[bar.at].removeAttribute("aria-current");
      bar.btns[at].setAttribute("aria-current", "step"); bar.at = at; bar.label.textContent = bar.names[at];
    }
    if (!bar.alone) {
      const z = barred[barred.length - 1], up = scrollY > barred[0].top - vh * 0.5 && scrollY < z.top + z.span + vh * 0.35;
      if (up !== bar.up) { bar.up = up; bar.el.classList.toggle("up", up); bar.el.inert = !up; }
    }
  }

  let last = 0, seen = "";
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (stale) { measure(); seen = ""; }
    let moving = false;
    const key = scrollY + "|" + vh;
    for (const c of all) {
      const to = key === seen && !c.busy ? c.q : wanted(c);
      if (to === c.q) continue;
      /* a wheel arrives in steps, so q glides after it; a finger is already smooth, so q stays right under it */
      let q = c.q < 0 || calm.matches ? to : c.q + (to - c.q) * (1 - Math.exp(-dt * (touch ? 32 : 13)));
      c.busy = Math.abs(to - q) > 0.0004; if (!c.busy) q = to;
      c.q = q; moving = true;
      for (const f of c.subs) f(q);
    }
    if (bar && (moving || key !== seen)) drawBar();
    seen = key;
  }
  window.__chapters = {
    /* where the section is, 0 to (chapters - 1) */
    q: (el) => { const c = find(el); if (!c) return 0; if (c.q < 0) { if (stale) measure(); c.q = wanted(c); } return c.q; },
    on: (el, f) => { const c = find(el); if (c) { c.subs.push(f); f(window.__chapters.q(el)); } },
    go,
    /* after the page was put somewhere else on purpose: be there, don't travel there */
    snap() { measure(); for (const c of all) { c.q = wanted(c); c.busy = false; for (const f of c.subs) f(c.q); } seen = ""; }
  };
  requestAnimationFrame(tick);
})();
