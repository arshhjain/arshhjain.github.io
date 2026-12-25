/* Drafting cursor (desktop, fine pointer only).
   Crosshair by default; snaps a selection box around whatever is clickable under it; a rotate glyph over the CAD
   model; a scrub glyph over charts, rulers and sliders; four arrows over anything that can be picked up.
   The box is measured from what is drawn, not from the clickable area, and measured again on every frame, so it stays on
   a control that moves or grows. An open project runs in a frame with a cursor of its own: the two hand over to each other. */
(() => {
  const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
  if (!mq.matches) return;

  /* main page + the three geek-out pages (their clickable SVG marks and draggable rulers/sliders included) */
  const INTERACTIVE = 'a[href], button, input, select, textarea, label, summary, [role="button"], [tabindex]:not([tabindex="-1"]), .o-card, ' +
    '.hold, .decay .lane, .decay .hitdot, .pipe li, #sc .dot, #sl g.row, #lc .drv';
  const DRAG = [
    [".td-sort .td-card", "grab", true],   /* true: also boxed, because a click opens it */
    [".f1w-knob, .cx-grip", "grab"],
    ['input[type="range"]:not(:disabled), #f1Chart.settled, #f1wBars, #rvTime, .ruler, #lpSvg, .lbl, .thr, .cb-track', "scrub"],
    [".mc", "scrubv"]
  ];
  /* scenes say what is under the pointer through the canvas's own cursor style */
  const SCENE = { grab: "grab", grabbing: "grab", pointer: "point", "ew-resize": "scrub", default: "cross" };
  const DARK = ".dark, .contact, .ink-sheet, [data-dark]";
  const PAD = 5;

  const root = document.documentElement;
  const cur = document.createElement("div");
  cur.className = "cc";
  cur.setAttribute("aria-hidden", "true");
  cur.innerHTML =
    `<svg class="cc-cross" viewBox="-14 -14 28 28"><path d="M-13 0H-4M4 0H13M0 -13V-4M0 4V13"/><circle r="1.1"/></svg>` +
    `<svg class="cc-dot" viewBox="-4 -4 8 8"><circle r="2"/></svg>` +
    `<svg class="cc-rot" viewBox="-14 -14 28 28"><path d="M8.5 -4.5A9.5 9.5 0 1 0 9.5 1.5"/><path d="M4.5 -5.5L8.8 -4.4L9.8 -8.8"/><circle r="1.1"/></svg>` +
    `<svg class="cc-scrub" viewBox="-16 -14 32 28"><path d="M0 -12V12M-13 0H13M-9 -4L-13 0L-9 4M9 -4L13 0L9 4"/></svg>` +
    `<svg class="cc-grab" viewBox="-14 -14 28 28"><path d="M0 -12V12M-12 0H12M-3 -9L0 -12L3 -9M-3 9L0 12L3 9M-9 -3L-12 0L-9 3M9 -3L12 0L9 3"/></svg>`;
  const box = document.createElement("div");
  box.className = "cc-box";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = "<i></i><i></i><i></i><i></i>";
  document.body.append(box, cur);
  root.classList.add("cc-on");

  let x = -100, y = -100, visible = false, raf = 0, awake = 0, frame = 0, stale = true;
  let mode = "cross", target = null, solid = false, held = false, guest = null;
  /* the box runs from where it was to where it belongs, and "where it belongs" is looked up again on every frame */
  let from = null, now = null, t0 = 0;

  function classify(el) {
    if (!el || el === root || el.closest(".leaving")) return ["cross", null];
    const hit = el.closest(INTERACTIVE);
    /* drag surfaces win over their own tabindex or role; a real control inside one still gets the box */
    for (const [sel, m, boxed] of DRAG) {
      const d = el.closest(sel);
      if (d && (m === "scrub" || !hit || hit === d || !d.contains(hit))) return [m, boxed ? d : null];
    }
    if (el.tagName === "CANVAS" && SCENE[el.style.cursor]) return [SCENE[el.style.cursor], null];
    if (el.id === "cadCanvas") return ["rot", null];
    if (hit && hit.tagName !== "CANVAS") { const t = hit.closest(".stack-wrap") || (/^(checkbox|radio|file)$/.test(hit.type) && hit.closest("label")) || hit; if (t.matches(".rung:not(.live), .rung.floor")) return ["cross", null]; return t !== hit || t.getBoundingClientRect().width < window.innerWidth * 0.9 ? ["box", t] : ["point", null]; }
    return ["cross", null];
  }

  /* what the eye takes for the control: its own box when that is drawn, otherwise the words and pictures inside it */
  const range = document.createRange();
  const clear = (c) => c === "transparent" || /, 0\)$/.test(c);
  function isSolid(el) {
    if (el instanceof SVGElement || /^(INPUT|SELECT|TEXTAREA|CANVAS|IMG)$/.test(el.tagName)) return true;
    const s = getComputedStyle(el);
    return !clear(s.backgroundColor) || s.backgroundImage !== "none" || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderLeftWidth) > 0 && !clear(s.borderTopColor));
  }
  function drawn(el) {
    let r;
    if (el.dataset && el.dataset.box) {
      const q = [...el.querySelectorAll(el.dataset.box)].map((e) => e.getBoundingClientRect()), l = Math.min(...q.map((e) => e.left)), t = Math.min(...q.map((e) => e.top));
      r = { left: l, top: t, width: Math.max(...q.map((e) => e.right)) - l, height: Math.max(...q.map((e) => e.bottom)) - t };
    } else {
      if (!solid) { range.selectNodeContents(el); r = range.getBoundingClientRect(); }
      if (!r || !r.width || !r.height) r = el.getBoundingClientRect();
    }
    return [r.left - PAD, r.top - PAD, r.width + PAD * 2, r.height + PAD * 2];
  }
  const back = (t) => { t = Math.min(1, t) - 1; return 1 + t * t * (2.4 * t + 1.4); };   /* lands with a small overshoot */

  function look() {
    const el = document.elementFromPoint(x, y);
    if (el && el.tagName === "IFRAME") {
      let w = null; try { w = el.contentWindow.__cc; } catch (e) { /* another site's frame */ }
      const r = el.getBoundingClientRect(); guest = w; show(false); if (w) w.at(x - r.left, y - r.top);
      return false;
    }
    if (guest) { guest.hide(); guest = null; }
    const [m, t] = classify(el), dark = !!(el && el.closest(DARK));
    if (m !== mode) cur.dataset.mode = mode = m;
    cur.classList.toggle("on-dark", dark); box.classList.toggle("on-dark", dark);
    if (t !== target) { target = t; solid = !!t && isSolid(t); from = now; t0 = performance.now(); }
    return true;
  }
  function tick(at) {
    raf = 0;
    if (!visible) return;
    if (!held && (stale || ++frame % 6 === 0)) { stale = false; if (!look()) return; }
    cur.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const on = target && target.isConnected && !held, to = on ? drawn(target) : [x - 8, y - 8, 16, 16];
    const k = back((at - t0) / 300), run = from && k !== 1 && at - t0 < 300;
    now = run ? to.map((v, i) => from[i] + (v - from[i]) * k) : to;
    box.style.transform = `translate3d(${now[0].toFixed(1)}px, ${now[1].toFixed(1)}px, 0)`;
    box.style.width = `${Math.max(0, now[2]).toFixed(1)}px`; box.style.height = `${Math.max(0, now[3]).toFixed(1)}px`;
    box.classList.toggle("show", !!on);
    /* things also move under a pointer that rests, so it keeps looking for as long as something is boxed */
    if (on || run || at < awake) raf = requestAnimationFrame(tick);
  }
  const wake = (ms = 1500) => { awake = Math.max(awake, performance.now() + ms); stale = true; if (!raf && visible) raf = requestAnimationFrame(tick); };
  function show(on) {
    if (on === visible) return;
    visible = on; cur.classList.toggle("show", on);
    if (!on) { box.classList.remove("show"); target = null; now = from = null; held = false; cur.classList.remove("down"); }
  }

  let host = null; try { if (window.parent !== window) host = window.parent; } catch (e) { /* framed by another site */ }
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    x = e.clientX; y = e.clientY;
    try { if (host && host.__cc) host.__cc.note(x, y); } catch (err) { host = null; }
    show(true); wake();
  }, { passive: true });
  for (const n of ["scroll", "resize", "keydown", "click"]) window.addEventListener(n, () => wake(), { passive: true });
  document.addEventListener("mouseleave", () => { if (!held) show(false); });
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse") return;
    x = e.clientX; y = e.clientY; show(true); stale = false; if (!look()) return;
    cur.classList.add("down"); held = /^(grab|scrub|scrubv|rot)$/.test(mode); wake();
  }, true);
  for (const n of ["pointerup", "pointercancel"]) window.addEventListener(n, () => { cur.classList.remove("down"); if (held) { held = false; from = now; t0 = performance.now(); } wake(); }, true);

  window.__cc = {
    /* the page changed under the pointer, or a frame hands it over */
    at(px, py) { if (px !== undefined) { x = px; y = py; } if (x < 0) return; if (px !== undefined && visible) return; show(true); wake(3000); },
    note(px, py) { x = px; y = py; },
    hide() { show(false); }
  };

  mq.addEventListener("change", (e) => {
    if (e.matches) return;
    root.classList.remove("cc-on"); visible = false;
    cur.remove(); box.remove();
  });
})();
