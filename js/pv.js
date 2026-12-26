/* Runs in the <head> of every project page. On its own a project page ignores this file. Inside the home page the same
   page runs live in a frame behind the drawing index, in "preview": its chrome is hidden, its 3D canvas fills the
   window and its scene plays the preview shot. Opening the project eases `k` from 1 (preview) to 0 (page): the camera
   travels from the preview shot to the page's own opening frame while the chrome fades in. Nothing reloads, so there is
   nothing to cut between. */
(() => {
  "use strict";
  let host = null;
  try { host = window.parent !== window ? window.parent.__shell || null : null; } catch (e) { host = null; }
  if (!host) return;
  const root = document.documentElement;
  root.classList.add("embed", "pv");
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (u) => u * u * u * (u * (u * 6 - 15) + 10);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const pv = {
    k: 1,            /* 1 = preview shot, 0 = the page */
    on: false,       /* the index is showing this project */
    t: 0,            /* seconds this preview has been on screen */
    mx: 0, my: 0,    /* pointer, −1 … 1 */
    ms: 1500,        /* a scene sets how long its own camera move takes */
    startAt: 0,      /* scroll progress the page opens at */
    reduce
  };
  let from = 1, to = 1, t0 = 0, dur = 1, last = 0, waiting = [], isReady = false, chromeAt = 0, done = null, watch = 0;
  const scrollStart = () => {
    const pin = document.querySelector(".project .pin");
    if (!pin) return;
    window.scrollTo({ top: pin.offsetTop + (pin.offsetHeight - innerHeight) * pv.startAt, behavior: "instant" });
  };

  pv.park = scrollStart;

  /* a scene calls this once per frame, before it draws. False means "nobody can see you, skip the frame" */
  pv.tick = (now) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
    if (from !== to) {
      const u = clamp((now - t0) / dur, 0, 1);
      pv.k = from + (to - from) * ease(u);
      if (to === 0 && u >= chromeAt) root.classList.remove("pv");
      if (u >= 1) { from = pv.k = to; if (done) { const f = done; done = null; f(); } }
    }
    if (pv.on && !reduce) pv.t += dt;
    return pv.on || pv.k < 1 || !isReady;   /* one frame up front, so the scene is warm before anyone scrolls to it */
  };
  pv.ready = () => { if (isReady) return; isReady = true; waiting.forEach((f) => f()); waiting = []; };
  pv.whenReady = () => new Promise((r) => (isReady ? r() : waiting.push(r)));
  pv.show = (v) => { if (v && !pv.on) pv.t = 0; pv.on = v; };
  function go(target, ms, chrome) {
    return new Promise((r) => {
      if (done) { const f = done; done = null; f(); }   /* a newer move replaces the old one; nobody is left waiting */
      done = r; from = pv.k; to = target; t0 = performance.now(); dur = Math.max(1, ms); chromeAt = chrome;
      if (from === to) { done = null; r(); return; }
      clearTimeout(watch); watch = setTimeout(rescue, dur + 300);
    });
  }
  /* A scene scrolled out of view stops drawing, and a move that isn't drawn never ends: the home page would wait on it for
     good. If the frames have stopped, finish the move here. */
  function rescue() {
    if (from === to) return;
    if (performance.now() - last < 500) { watch = setTimeout(rescue, 300); return; }
    from = pv.k = to; if (to === 0) root.classList.remove("pv");
    if (done) { const f = done; done = null; f(); }
  }
  pv.open = (instant) => {
    pv.on = true; scrollStart();
    if (instant) { if (done) { const f = done; done = null; f(); } from = to = pv.k = 0; root.classList.remove("pv"); return Promise.resolve(); }
    return go(0, pv.ms, 0.58);
  };
  pv.close = (instant) => {
    root.classList.add("pv"); scrollStart(); pv.t = 0;
    /* a page that has already been covered by the next one doesn't draw any more, so it can't ease anywhere */
    if (instant) { if (done) { const f = done; done = null; f(); } from = to = pv.k = 1; return Promise.resolve(); }
    pv.on = true; return go(1, pv.ms * 0.8, 1);
  };
  pv.release = () => { root.classList.remove("pv"); };

  /* where the subject sits in the preview: right of the names on a wide screen, above them on a phone */
  pv.shot = () => {
    const w = innerWidth, h = innerHeight, vw = document.documentElement.clientWidth;
    return w < 820 || h > w * 1.15 ? { x: 0, y: 44, w: vw, h: h * 0.47 } : { x: vw * 0.4, y: 30, w: vw * 0.6, h: h - 30 };
  };
  /* The canvas covers the window while k > 0 and is drawn as if it were still sitting in a smaller box R, which slides
     from the preview box to the scene's real place on the page. At k = 0 the two are the same picture, so handing the
     canvas back to the layout can't be seen. */
  pv.box = (stage) => {
    const s = stage.getBoundingClientRect(), a = pv.shot(), k = pv.k, m = (p, q) => q + (p - q) * k;
    return { x: m(a.x, s.left), y: m(a.y, s.top), w: m(a.w, s.width), h: m(a.h, s.height), stage: s, vw: document.documentElement.clientWidth, vh: innerHeight };
  };
  pv.take = (canvas, b) => {
    const st = canvas.style, c = Math.max(0, 1 - pv.k * 1.6), s = b.stage;
    st.position = "fixed"; st.left = st.top = "0"; st.right = st.bottom = "auto"; st.width = b.vw + "px"; st.height = b.vh + "px";
    st.clipPath = c > 0 ? `inset(${s.top * c}px ${(b.vw - s.right) * c}px ${(b.vh - s.bottom) * c}px ${s.left * c}px)` : "none";
  };
  pv.give = (canvas) => { for (const p of ["position", "left", "top", "right", "bottom", "width", "height", "clipPath"]) canvas.style[p] = ""; };
  pv.lens = (camera, b, dx = 0) => camera.setViewOffset(b.w, b.h, -b.x - dx, -b.y, b.vw, b.vh);

  /* small tags pinned to things in the preview, in window pixels */
  let layer = null;
  pv.layer = () => { if (!layer) { layer = document.createElement("div"); layer.className = "pv-tags"; layer.setAttribute("aria-hidden", "true"); document.body.appendChild(layer); } return layer; };
  pv.tag = (cls, html) => { const e = document.createElement("span"); e.className = "pv-tag " + (cls || ""); if (html) e.innerHTML = html; pv.layer().appendChild(e); return e; };
  window.__pv = pv;

  /* links: the home page is the parent window, so going there is a camera move too */
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.hasAttribute("download") || a.target === "_blank") return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname) return;
    e.preventDefault();
    host.follow(u);
  });
})();
