/* The drawing index. Scrolling runs a list of project names past the middle of the sheet; the one in the middle slides
   in, opens its abstract and brings up its own live backdrop. That backdrop is the project's page itself, running in a
   frame, so opening a project is a camera move inside one scene and never a page load. */
(() => {
  "use strict";
  const sec = document.getElementById("projects");
  if (!sec) return;
  const stage = document.getElementById("ixStage"), wrap = document.getElementById("ixScene"), veil = document.getElementById("ixVeil");
  const noEl = document.getElementById("ixNo"), tagsEl = document.getElementById("ixTags");
  const list = stage.querySelector(".ix-frame"), root = document.documentElement, HOME_TITLE = document.title;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
  const rows = [...sec.querySelectorAll(".ix-row")].map((el) => ({
    el, id: el.dataset.id, link: el.querySelector("a"), no: el.querySelector(".ix-no"), lead: el.querySelector(".ix-lead"), hit: el.querySelector(".ix-hit"),
    name: el.querySelector(".ix-name"), more: el.querySelector(".ix-more"), open: el.querySelector(".ix-open")
  }));
  const gfx = window.__gfx || {};
  const LAST = rows.length - 1, NIGHT = rows.findIndex((r) => r.id === "rave"), HEAD = 0.05, TAIL = 0.93;

  let W = 0, H = 0, phone = false, x = 0, slow = 0, mx = 0, my = 0, tx = 0, ty = 0, push = 0, pushTo = 0, hold = 0, dk = 0, dkShown = -1, active = -1;
  let tail = 0, gone = 1, loadedAt = 0, stageNear = true, edgeX = 0, raf = 0, last = 0, shown = -1, busy = false, moved = 0, lastP = -1;
  const seen = rows.map(() => 0);

  const span = () => Math.max(1, sec.offsetHeight - tail - window.innerHeight);
  const prog = () => clamp(-sec.getBoundingClientRect().top / span(), 0, 1);
  const stopY = (i) => sec.getBoundingClientRect().top + window.scrollY + span() * (HEAD + (i / LAST) * (TAIL - HEAD));
  const raw = () => clamp((prog() - HEAD) / (TAIL - HEAD), 0, 1) * LAST;

  /* writing the same style again still costs the browser a pass */
  const wrote = new WeakMap();
  const set = (el, k, v) => { let m = wrote.get(el); if (!m) wrote.set(el, m = {}); if (m[k] !== v) { m[k] = v; el.style[k] = v; } };

  function measure() {
    tail = -parseFloat(getComputedStyle(sec).marginBottom) || 0;
    W = stage.clientWidth; H = stage.clientHeight; phone = W < 820 || window.innerHeight > W * 1.15;
    if (shown < 0) rows.forEach((r) => { r.text = r.more.offsetWidth; r.wide = r.name.offsetWidth; r.tall = r.name.offsetHeight; r.from = r.name.offsetLeft; });
  }

  /* where each row sits. d is its distance from the middle of the list, in rows */
  function layout() {
    const mid = H * (phone ? 0.6 : 0.42), gap = phone ? 44 : clamp(H * 0.088, 54, 86), room = phone ? 128 : clamp(H * 0.2, 138, 196), deep = phone ? 8 : clamp(W * 0.055, 40, 96);
    rows.forEach((r, i) => {
      const d = i - x, a = Math.abs(d), on = Math.max(0, 1 - a);
      const y = mid + d * gap + (d > 0 ? Math.min(1, d) * room : 0);
      const small = phone ? 0.62 : 0.5, sc = small + (1 - small) * on;
      const inset = deep * Math.pow(on, 1.25) + Math.max(0, (phone ? 10 : 34) - a * (phone ? 5 : 11));
      const edge = phone ? (d < 0 ? 1 - smooth(0.25, 0.9, a) : 1 - smooth(2.4, 3.4, a)) : d < 0 ? 1 - smooth(2.15, 2.9, a) : 1 - smooth(3.05, 3.7, a);
      r.el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      r.el.style.opacity = (edge * (0.62 + 0.38 * on) * (1 - (on > 0.5 ? 0 : smooth(0, 0.6, push)))).toFixed(3);
      r.el.style.visibility = edge < 0.02 ? "hidden" : "visible";
      /* the numbers lag behind the names and the abstract overshoots them; at rest everything lines up */
      r.no.style.transform = `translate3d(0, ${((x - slow) * gap * 0.55).toFixed(1)}px, 0)`;
      r.lead.style.transform = `scaleX(${(inset / 130).toFixed(4)})`;
      r.no.style.opacity = r.lead.style.opacity = (1 - smooth(0, 0.5, push)).toFixed(3);
      r.name.style.transform = `translate3d(${(inset + 12).toFixed(1)}px, 0, 0) scale(${sc.toFixed(4)})`;
      /* the clickable plate: as wide as number and name are drawn, as tall as the spacing allows without touching a neighbour */
      const high = Math.min(48, gap) + (Math.max(48, r.tall * 1.12) - Math.min(48, gap)) * on;
      set(r.hit, "transform", `scale(${((r.from + inset + 12 + r.wide * sc + 16) / 100).toFixed(4)}, ${(high / 100).toFixed(4)})`);
      const m = smooth(0.35, 0.95, on) * (1 - smooth(0, 0.5, push));
      r.more.style.opacity = m.toFixed(3);
      r.more.style.transform = `translate3d(${(inset + 12).toFixed(1)}px, ${(d * 70 - (x - slow) * 46).toFixed(1)}px, 0)`;
      r.more.style.pointerEvents = m > 0.6 ? "auto" : "none";
    });
  }

  /* ---------- the live backdrops ----------
     Each one is the project's real page in a frame (see js/pv.js). The frames cover the whole window and slide past each
     other a little slower than the names do. */
  const frames = rows.map(() => null);
  const coarse = window.matchMedia("(pointer: coarse)").matches, small = Math.min(screen.width, screen.height) < 600;
  /* All five stay loaded, so nothing has to load while someone is scrolling. A phone keeps fewer. If the browser ran out
     of memory last time (the note below was never cleared), this visit keeps fewer too. */
  const NOTE = "ix-many", note = (v) => { try { if (v) sessionStorage.setItem(NOTE, "1"); else sessionStorage.removeItem(NOTE); } catch (e) { /* private window */ } };
  const died = (() => { try { return sessionStorage.getItem(NOTE) === "1"; } catch (e) { return false; } })();
  let KEEP = died ? 2 : coarse && small ? 3 : (navigator.deviceMemory || 8) <= 4 ? 3 : 5;
  window.addEventListener("pagehide", () => note(false));
  const api = (i) => (frames[i] && frames[i].ready ? frames[i].el.contentWindow.__pv : null);
  function mount(i) {
    if (frames[i]) return frames[i];
    const el = document.createElement("iframe"), f = { el, ready: false, used: performance.now() };
    el.className = "ix-page"; el.title = rows[i].name.textContent; el.tabIndex = -1; el.src = "/" + rows[i].id + "/";
    f.wait = new Promise((ok) => {
      el.addEventListener("load", () => {
        const pv = el.contentWindow.__pv;
        if (!pv) return;
        /* the browser can take a scene's graphics away when it runs short; a waiting page is simply loaded again */
        el.contentDocument.addEventListener("webglcontextlost", () => setTimeout(() => { KEEP = Math.max(2, KEEP - 1); if (i !== shown && !busy && frames[i] === f) { unmount(i); loadedAt = -1; wake(); } }, 400), true);
        pv.whenReady().then(() => { f.ready = true; f.used = performance.now(); ok(); wake(); });
        pv.show(shown >= 0 ? i === shown : i === Math.round(x));
      });
    });
    frames[i] = f; wrap.appendChild(el);
    return f;
  }
  function unmount(i) { if (frames[i]) { frames[i].el.remove(); frames[i] = null; seen[i] = 0; } }
  /* the project on show first, then its neighbours one at a time, so loading never fights the scene being watched */
  let loading = false, lastInput = 0;
  const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
  for (const e of ["scroll", "wheel", "touchmove", "touchstart"]) window.addEventListener(e, () => { lastInput = performance.now(); }, { passive: true });
  /* a page takes a few long tasks to load, so it only starts while nobody is scrolling and no project is moving */
  const still = async (i) => { while (i !== Math.round(x) || !stageNear) { if (performance.now() - lastInput > 350 && !busy) return; await pause(120); } };
  async function load() {
    if (loading) return;
    loading = true;
    for (;;) {
      const c = Math.round(x), order = rows.map((_, i) => i).sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || b - a).slice(0, KEEP);
      const next = order.find((i) => !frames[i]);
      if (next === undefined) break;
      const live = rows.map((_, i) => i).filter((i) => frames[i] && !order.includes(i) && i !== shown);
      live.forEach(unmount);
      await still(next);
      if (Math.round(x) !== c && next !== Math.round(x)) continue;
      if (frames.filter(Boolean).length >= 3) note(true);
      await Promise.race([mount(next).wait, new Promise((r) => setTimeout(r, 9000))]);
      await pause(200);
    }
    loading = false;
  }

  /* past the last stop the next section scrolls up over this one: the words clear first, then the scene behind them */
  function fadeOut(bottom) {
    const u = shown >= 0 || busy || !tail ? 0 : clamp(1 - (bottom - window.innerHeight) / tail, 0, 1);
    set(list, "opacity", (1 - smooth(0, 0.42, u)).toFixed(3));
    set(list, "visibility", u > 0.42 ? "hidden" : "visible");
    set(wrap, "opacity", u ? (1 - smooth(0.06, 0.92, u)).toFixed(3) : "");
    set(wrap, "pointerEvents", u > 0.42 ? "none" : "");
    gone = 1 - smooth(0.06, 0.92, u);
  }

  function paint(dt) {
    const cur = Math.round(x);
    rows.forEach((_, i) => {
      const f = frames[i];
      if (!f || !f.ready) return;   /* until its first frame it sits in place, unseen, because an off-screen page doesn't draw */
      const to = i === cur ? 1 : 0;
      seen[i] = reduce ? to : seen[i] + (to - seen[i]) * (1 - Math.exp(-dt * (to ? 6 : 8)));
      if (Math.abs(seen[i] - to) < 0.004) seen[i] = to;
      const v = seen[i], pv = api(i);
      if (pv) { pv.show(shown >= 0 ? i === shown : i === cur); pv.mx = mx; pv.my = my; }   /* the one leaving keeps its last picture */
      if (i === shown) return;
      f.el.style.opacity = smooth(0, 1, v).toFixed(3);
      f.el.style.transform = v > 0.01 ? `translate3d(0, ${((i - x) * H * 0.16).toFixed(1)}px, 0)` : "translate3d(200vw, 0, 0)";
    });
    /* the drawing fades out before it reaches the words, wherever the active name happens to end */
    if (!phone) { const r = rows[cur], right = r.text + clamp(W * 0.055, 40, 96) + 100 + 0.075 * W; edgeX += (right - edgeX) * (dt ? 1 - Math.exp(-dt * 6) : 1); set(veil, "transform", `scaleX(${(edgeX / (0.45 * window.innerWidth)).toFixed(3)})`); }
    else set(veil, "transform", "none");
    set(veil, "opacity", ((1 - smooth(0, 0.7, push)) * gone).toFixed(3));
  }

  function mark(i) {
    if (i === active) return;
    active = i;
    rows.forEach((r, k) => { r.el.classList.toggle("on", k === i); if (k === i) r.link.setAttribute("aria-current", "true"); else r.link.removeAttribute("aria-current"); });
    noEl.textContent = String(i + 1);
    tagsEl.textContent = rows[i].el.dataset.tags;
  }

  function step(now) {
    raf = 0;
    if (crossing) return;
    const r = sec.getBoundingClientRect(), near = r.top < window.innerHeight * 1.1 && r.bottom > -40;
    if (near !== stageNear) { stageNear = near; wrap.classList.toggle("warming", !near); }
    if (!near && !pushTo) { frames.forEach((f, i) => { const pv = api(i); if (pv && i !== shown) pv.show(false); }); last = 0; setNight(0); return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    /* the list dwells on each name: most of a stop's travel leaves it settled, and it never rests between two */
    if (shown >= 0 && !busy) { last = 0; return; }   /* a project is open: the index rests */
    const p = busy || shown >= 0 ? hold : raw(), i = Math.round(p), f = p - i;
    if (Math.abs(p - lastP) > 0.0005) { lastP = p; moved = now; }
    const goal = now - moved > 180 ? i : i + Math.sign(f) * 0.5 * Math.pow(Math.abs(f) * 2, 1.7);
    const k = (q) => (reduce ? 1 : 1 - Math.exp(-dt * q));
    x += (goal - x) * k(now - moved > 180 ? 9 : 18); slow += (x - slow) * k(6);
    mx += (tx - mx) * k(5); my += (ty - my) * k(5);
    push += (pushTo - push) * k(9);
    const cur = Math.round(x);
    mark(cur);
    if (cur !== loadedAt) { loadedAt = cur; load(); }
    const inView = r.top < window.innerHeight * 0.45 && r.bottom > window.innerHeight * 0.55;
    dk += ((cur === NIGHT && inView ? 1 : 0) - dk) * k(6.5);
    setNight(dk < 0.004 ? 0 : dk > 0.996 ? 1 : dk);
    layout(); fadeOut(r.bottom); paint(dt);
    raf = requestAnimationFrame(step);
  }
  /* while a project is open, the other scenes stop drawing */
  const quiet = (but) => frames.forEach((_, i) => { const pv = api(i); if (pv && i !== but) pv.show(false); });
  let crossing = false;
  function setNight(v) {
    if (Math.abs(v - dkShown) < 0.003 && v !== 0 && v !== 1 || v === dkShown) return;
    dkShown = v; root.style.setProperty("--dk", v.toFixed(3));
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(step); };

  /* a name that isn't in the middle scrolls there; the one in the middle opens */
  const glide = (i) => { if (window.__scrollToY) window.__scrollToY(stopY(i), { dur: 700 }); else window.scrollTo({ top: stopY(i) }); };
  /* ---------- opening a project ----------
     The frame behind the list already is the project's page. Opening it lets its camera run from the preview shot to the
     page's first frame, flies the name to where the page's title sits, and hands scrolling over to the frame. */
  const PATH = (i) => "/" + rows[i].id + "/";
  const idAt = (p) => rows.findIndex((r) => p === "/" + r.id + "/" || p === "/" + r.id);
  const titleOf = (i) => frames[i].el.contentDocument.querySelector(".sheet-head h3");
  function flyName(i, ms, back) {
    const h = titleOf(i), n = rows[i].name;
    if (!h) return Promise.resolve();
    const b = h.getBoundingClientRect(), a = n.getBoundingClientRect();
    if (!b.width || !a.width || !h.offsetParent) return Promise.resolve();
    const hs = frames[i].el.contentWindow.getComputedStyle(h), ns = getComputedStyle(n);
    const k = parseFloat(hs.fontSize) / parseFloat(ns.fontSize), base = n.style.transform;
    const was = new DOMMatrix(base === "" ? "none" : base), rowBox = n.parentElement.getBoundingClientRect();
    /* the name scales from its left edge at half height, so aim that point at the title's first line */
    const line = parseFloat(hs.lineHeight) || parseFloat(hs.fontSize);
    const x1 = b.left - rowBox.left - n.offsetLeft, y1 = b.top + line / 2 - (rowBox.top + n.offsetTop + n.offsetHeight / 2);
    const home = `translate3d(${was.e}px, ${was.f}px, 0) scale(${was.a})`, there = `translate3d(${x1}px, ${y1}px, 0) scale(${k})`;
    const keys = [{ transform: home, letterSpacing: ns.letterSpacing, fontWeight: ns.fontWeight }, { transform: there, letterSpacing: ns.letterSpacing, fontWeight: hs.fontWeight }];
    if (back) keys.reverse();
    const an = n.animate(keys, { duration: ms, easing: "cubic-bezier(.6, 0, .18, 1.06)", fill: "both" });
    return an.finished.then(() => an).catch(() => {});
  }
  /* The page's title fades in with the rest of its heading, later than the name lands on it. Resolves once that title is
     fully drawn, so the name can wait in its place until there is something to hand over to. */
  const titleDrawn = (i) => new Promise((done) => {
    const h = titleOf(i), w = frames[i].el.contentWindow, t0 = performance.now();
    const look = () => {
      let o = 1;
      for (let e = h; e; e = e.parentElement) o *= parseFloat(w.getComputedStyle(e).opacity);
      if (!h || o > 0.99 || performance.now() - t0 > 6000) done(); else requestAnimationFrame(look);
    };
    look();
  });
  /* an open project shows its own top bar in place of the home page's */
  const covers = (f, on) => f.el.contentDocument.documentElement.classList.toggle("covers", on);
  /* everything around the open project is covered, so the keyboard must not be able to reach it either */
  const around = [];
  for (let n = wrap; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement.children) if (s !== n && !/^(SCRIPT|STYLE|LINK)$/.test(s.tagName)) around.push(s);
  const lockHome = (on) => { root.classList.toggle("in-project", on); around.forEach((e) => { e.inert = on; }); if (window.__cc) window.__cc.at(); };

  /* Every history entry that is a project remembers how far down it was read, so the back button can return to that spot
     and not to the top. js/pages.js reads it when the project has to be loaded on its own. */
  const keep = () => {
    if (shown < 0 || busy || location.pathname !== PATH(shown)) return;
    const at = Math.round(frames[shown].el.contentWindow.scrollY), st = history.state;
    if (!st || st.p !== rows[shown].id || st.at !== at) history.replaceState({ p: rows[shown].id, at }, "");
  };
  let noteT = 0;
  const noteSoon = () => { clearTimeout(noteT); noteT = setTimeout(keep, 250); };
  const listen = (f) => { if (f.noted) return; f.noted = true; f.el.contentWindow.addEventListener("scroll", noteSoon, { passive: true }); };
  window.addEventListener("pagehide", keep);

  /* An open project fills the projects section, so that section has to fill the window first. The first and last names can
     be clicked while it is still partly scrolled off, which would leave a strip of the home page beside the project. */
  const lineUp = async (i) => {
    const r = sec.getBoundingClientRect();
    if (r.top < 1 && r.bottom - tail > window.innerHeight - 1) return;
    if (window.__scrollToY) { window.__scrollToY(stopY(i), { dur: 420 }); await pause(440); }
  };
  async function enter(i, opts = {}) {
    if (busy || shown === i) return;
    if (shown >= 0) { across(i, opts); return; }
    if (reduce) { location.href = PATH(i); return; }
    busy = true; gfx.hold = true; hold = i; pushTo = 1; stage.classList.add("leaving"); wake();
    const f = mount(i);
    const [ok] = await Promise.all([Promise.race([f.wait.then(() => true), new Promise((r) => setTimeout(() => r(false), 6000))]), lineUp(i)]);
    if (!ok) { location.href = PATH(i); return; }
    shown = i;
    if (window.__stopScroll) window.__stopScroll();
    window.scrollTo({ top: stopY(i), behavior: "instant" });   /* from here on stay() holds it */
    seen[i] = 1; f.el.style.opacity = "1"; f.el.style.transform = "none";
    sec.classList.add("open"); f.el.classList.add("live"); covers(f, true);
    listen(f);
    if (opts.push !== false) history.pushState({ p: rows[i].id, at: 0 }, "", PATH(i));
    else history.replaceState({ p: rows[i].id, at: 0 }, "");   /* a project opened again starts at its top */
    document.title = f.el.contentDocument.title;
    const pv = f.el.contentWindow.__pv, opened = pv.open();
    const an = await flyName(i, Math.min(1100, pv.ms * 0.72));
    await titleDrawn(i);
    f.el.contentDocument.documentElement.classList.add("titled");
    rows[i].name.style.visibility = "hidden";
    await opened;
    if (an) an.cancel();
    rows[i].name.style.visibility = "";
    lockHome(true); quiet(i);
    f.el.removeAttribute("tabindex"); f.el.contentWindow.focus();
    wrap.removeAttribute("aria-hidden");
    busy = gfx.hold = false;
    if (pending !== null) { const p = pending; pending = null; route(p); }
  }

  /* back to the index: the same move in reverse, from wherever the page was scrolled to */
  async function leave(then) {
    if (busy || shown < 0) return;
    busy = gfx.hold = true;
    const i = shown, f = frames[i], pv = f.el.contentWindow.__pv;
    hold = i; x = slow = i; seen.fill(0); seen[i] = 1; push = 1; pushTo = 1;
    lockHome(false);
    window.scrollTo({ top: stopY(i), behavior: "instant" });
    wrap.setAttribute("aria-hidden", "true"); f.el.tabIndex = -1;
    layout(); mark(i); document.title = HOME_TITLE;
    const closed = pv.close();
    f.el.contentDocument.documentElement.classList.remove("titled");
    push = 0; layout();                                   /* where the name is going */
    const fly = flyName(i, Math.min(900, pv.ms * 0.6), true);
    push = 1; pushTo = 0; stage.classList.remove("leaving"); wake();
    const an = await fly; if (an) an.cancel();
    await closed;
    sec.classList.remove("open"); f.el.classList.remove("live"); covers(f, false);
    shown = -1; busy = gfx.hold = false; lastP = -1; wake(); load();
    rows[i].link.focus({ preventScroll: true });
    if (then) then();
    if (pending !== null) { const p = pending; pending = null; route(p); }
  }

  /* project to project: the next sheet slides up over this one, already open and running */
  async function across(i, opts = {}) {
    if (busy || shown < 0 || shown === i) return;
    if (opts.push !== false) keep();
    busy = crossing = gfx.hold = true;
    const a = shown, fa = frames[a], f = mount(i);
    const ok = await Promise.race([f.wait.then(() => true), new Promise((r) => setTimeout(() => r(false), 6000))]);
    if (!ok) { location.href = PATH(i); return; }
    const pv = f.el.contentWindow.__pv;
    f.el.style.transition = "none"; f.el.style.opacity = "1"; f.el.style.transform = "translate3d(0, 100%, 0)"; f.el.classList.add("live"); covers(f, true);
    f.el.contentDocument.documentElement.classList.add("titled");
    shown = i; hold = i;
    /* it has to be a little on screen for its scene to start drawing */
    f.el.style.transform = "translate3d(0, 96%, 0)";
    pv.show(true); await pv.open(true);
    if (opts.at) { const w = f.el.contentWindow; w.scrollTo({ top: opts.at, behavior: "instant" }); if (w.__chapters) w.__chapters.snap(); }
    listen(f);
    await new Promise((r) => setTimeout(r, 140));   /* time to draw its opening frame */
    if (opts.push !== false) history.pushState({ p: rows[i].id, at: 0 }, "", PATH(i));
    document.title = f.el.contentDocument.title;
    const how = { duration: 760, easing: "cubic-bezier(.6, 0, .15, 1)", fill: "both" };
    const up = f.el.animate([{ transform: "translate3d(0, 96%, 0)" }, { transform: "none" }], how), away = fa.el.animate([{ transform: "none", filter: "none" }, { transform: "translate3d(0, -30%, 0)", filter: "brightness(.7)" }], how);
    await up.finished;
    f.el.style.transform = "none"; up.cancel(); away.cancel();
    fa.el.classList.remove("live"); covers(fa, false); fa.el.style.transform = "translate3d(200vw, 0, 0)"; fa.el.style.opacity = "0"; fa.el.tabIndex = -1;
    const old = fa.el.contentWindow.__pv; fa.el.contentDocument.documentElement.classList.remove("titled"); old.close(true); old.show(false);
    x = slow = i; seen.fill(0); seen[i] = 1; mark(i); dk = i === NIGHT ? 1 : 0; setNight(dk);
    window.scrollTo({ top: stopY(i), behavior: "instant" });
    f.el.removeAttribute("tabindex"); f.el.contentWindow.focus();
    busy = crossing = gfx.hold = false; quiet(i); load();
    if (pending !== null) { const p = pending; pending = null; route(p); }
  }

  /* one place decides what an address means, whether it came from a link or from the browser's back button */
  let pending = null;
  function route(path) {
    if (busy) { pending = path; return; }
    const i = idAt(path);
    if (i < 0) { if (shown >= 0) leave(); }
    else if (shown >= 0) across(i, { push: false, at: history.state && history.state.p === rows[i].id ? history.state.at : 0 });
    else { window.scrollTo({ top: stopY(i), behavior: "instant" }); x = slow = i; layout(); mark(i); enter(i, { push: false }); }
  }
  window.addEventListener("popstate", () => { if (!reduce) route(location.pathname); });

  /* links clicked inside an open project */
  window.__shell = {
    follow(u) {
      if (busy) return;
      const i = idAt(u.pathname);
      if (i >= 0) { across(i); return; }
      if (u.pathname !== "/" && u.pathname !== "/index.html") {
        keep();
        location.href = u.href; return;
      }
      const to = document.getElementById(u.hash.slice(1));
      keep();
      history.pushState(null, "", "/");
      leave(to && to !== sec ? () => { if (window.__scrollToY) window.__scrollToY(to.getBoundingClientRect().top + window.scrollY, { dur: 900 }); } : null);
    }
  };
  const plain = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  rows.forEach((r, i) => {
    r.link.addEventListener("click", (e) => { if (!plain(e)) return; e.preventDefault(); if (Math.round(x) === i || e.detail === 0) enter(i); else glide(i); });
    r.open.addEventListener("click", (e) => { if (!plain(e)) return; e.preventDefault(); enter(i); });
    r.link.addEventListener("focus", () => { if (r.link.matches(":focus-visible") && Math.round(raw()) !== i) glide(i); });
  });
  wrap.addEventListener("click", () => { if (Math.abs(x - Math.round(x)) < 0.2) enter(Math.round(x)); });
  stage.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1; }, { passive: true });
  document.addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || !e.target.closest || !e.target.closest("#ixList")) return;
    e.preventDefault(); const i = clamp(Math.round(x) + (e.key === "ArrowDown" ? 1 : -1), 0, LAST); glide(i); rows[i].link.focus({ preventScroll: true });
  });

  measure();
  new ResizeObserver(() => { measure(); wake(); }).observe(stage);
  /* an open project lives inside the home page, so the home page has to stay exactly where it was when the window is
     resized or the browser puts an old scroll position back */
  const stay = () => { if (shown < 0) return; const y = stopY(shown); if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: "instant" }); };
  window.addEventListener("resize", stay);
  window.addEventListener("scroll", stay, { passive: true });
  window.addEventListener("scroll", wake, { passive: true });
  /* start loading as soon as the landing sheet is up, long before anyone gets here */
  if (document.readyState === "complete") setTimeout(load, 300); else window.addEventListener("load", () => setTimeout(load, 300));
  if (document.fonts) document.fonts.ready.then(() => { measure(); wake(); });
  x = slow = Math.round(raw()); layout(); mark(x); wake();

  /* used by pages.js when coming back from a project */
  window.__index = {
    arrive(id) {
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) return;
      window.scrollTo({ top: stopY(i), behavior: "instant" });
      x = slow = i; push = 0; dk = i === NIGHT ? 1 : 0; setNight(dk);
      load(); mark(i); layout(); paint(0); wake();
    },
    title: (id) => { const r = rows.find((q) => q.id === id); return r ? r.name : null; }
  };
})();
