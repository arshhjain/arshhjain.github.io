/* One place decides how many pixels the 3D scenes draw. Every page loads this first. Inside the home page all the
   frames share the home page's copy, so a machine that needed fewer pixels in one project starts the next one there.
   A scene calls __gfx.fit(renderer, w, h) each frame, right before it draws. */
(() => {
  "use strict";
  let up = null;
  try { up = window.parent !== window ? window.parent.__gfx || null : null; } catch (e) { up = null; }
  if (up) { window.__gfx = up; return; }

  const touch = window.matchMedia("(pointer: coarse)").matches;
  /* how many million pixels a full window may take, and what is left of that at each level */
  const FULL = touch ? 1.6 : 4.2, LEVELS = touch ? [1, 0.7, 0.5, 0.36] : [1, 0.55, 0.36, 0.2], WINDOW = 1000, KEY = "gfx-level";
  /* Thin ink lines look stepped on a screen with one pixel per CSS pixel, even with multisampling. There the scenes draw up
     to two and the browser scales the picture down, inside the same budget. Touch screens and small memories draw no extra. */
  const DENSE = touch || navigator.deviceMemory < 8 ? 1 : 2;
  const read = () => { try { return Math.min(LEVELS.length - 1, Math.max(0, parseInt(sessionStorage.getItem(KEY), 10) || 0)); } catch (e) { return 0; } };
  const save = (n) => { try { sessionStorage.setItem(KEY, String(n)); } catch (e) { /* private window */ } };

  const g = {
    touch,
    last: LEVELS.length - 1,   /* the level that gives up the most */
    dense: DENSE,    /* the fewest pixels per CSS pixel to aim for */
    level: read(),
    v: 1,            /* goes up whenever the level changes */
    hold: false,     /* no changes while a project is opening or closing */
    fixed: false,    /* the level was set by hand */
    drawn: 0,        /* frames drawn since the page loaded */
    w: 0, h: 0, r: 1 /* the last picture drawn, for the readout */
  };
  const sizes = new WeakMap();
  g.ratio = (w, h, share = 1) => Math.min(2, Math.max(window.devicePixelRatio || 1, DENSE), Math.max(touch || g.level === g.last ? 0.6 : 1, Math.sqrt((FULL * share * LEVELS[g.level] * 1e6) / Math.max(1, w * h))));
  /* true when the drawing buffer was rebuilt, for scenes with extra buffers of their own */
  g.fit = (renderer, w, h, share = 1) => {
    g.drawn++;
    const was = sizes.get(renderer);
    if (was && was.w === w && was.h === h && was.v === g.v && was.share === share) return false;
    const r = g.ratio(w, h, share);
    sizes.set(renderer, { w, h, v: g.v, share });
    renderer.setPixelRatio(r); renderer.setSize(w, h, false);
    g.w = Math.round(w * r); g.h = Math.round(h * r); g.r = r;
    return true;
  };
  g.set = (n, byHand = false) => { n = Math.min(LEVELS.length - 1, Math.max(0, n)); g.fixed = byHand; if (n !== g.level) { g.level = n; g.v++; if (!byHand) save(n); } };

  /* Watch the real frame rate while something is being drawn. Slow for two seconds running (one slow second is often just a
     project loading): one level down. If that didn't help, pixels were not the problem (or the device is saving power at 30
     frames a second), so sharpness comes back and stays. After eight smooth seconds it tries one level up again, and a
     level that turns out slow a second time is not tried any more. */
  const slow = LEVELS.map(() => 0);
  let last = 0, t = 0, n = 0, seen = 0, tried = 0, rest = 0, done = false, bad = 0, good = 0;
  function watch(now) {
    requestAnimationFrame(watch);
    const gap = now - last; last = now;
    const drew = g.drawn !== seen; seen = g.drawn;
    if (!drew || g.hold || g.fixed || done || gap > 250) { t = n = 0; return; }
    if (rest > 0) { rest -= gap; return; }
    t += gap; n++;
    if (t < WINDOW) return;
    const ms = t / n; t = n = 0;
    if (tried) {
      const helped = ms < tried * 0.92;
      if (!helped) { g.set(g.level - 1); done = true; return; }
      tried = 0;
    }
    bad = ms > 20 ? bad + 1 : 0; good = ms < 18 ? good + 1 : 0;
    if (bad > 1 && g.level < g.last) { slow[g.level]++; bad = good = 0; tried = ms; rest = 500; g.set(g.level + 1); }
    else if (good > 7 && g.level > 0 && slow[g.level - 1] < 2) { bad = good = 0; rest = 500; g.set(g.level - 1); }
  }
  requestAnimationFrame(watch);
  window.__gfx = g;
})();
