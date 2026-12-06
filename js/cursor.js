/* Drafting cursor (desktop, fine pointer only).
   Crosshair by default; snaps a selection box around whatever is clickable under it; a rotate glyph over the CAD
   model; a scrub glyph over the settled F1 lap chart. Inside a project sheet that has a stepper, the bottom 48 px of
   the screen is a "next" strip and the 48 px under the top bar a "back" strip: the cursor becomes a dimension arrow
   there and a click steps the sheet, unless the click lands on something interactive, which always wins. */
(() => {
  const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
  if (!mq.matches) return;

  const STRIP = 48;
  /* main page + the three geek-out pages (their clickable SVG marks and draggable rulers/sliders included) */
  const INTERACTIVE = 'a[href], button, input, select, textarea, label, summary, [role="button"], [tabindex]:not([tabindex="-1"]), .o-card, ' +
    '.hold, .rung:not(.broke):not(.floor), .decay .lane, .decay .hitdot, .pipe li, #sc .dot, #sl g.row, #lc .drv';
  const ROTATE = "#cadCanvas";
  const SCRUB = "#f1Chart.settled, .ruler, #lpSvg, .lbl, .thr";
  const SCRUB_V = ".mc";
  const DARK = ".dark, .contact, .ink-sheet, [data-dark]";

  const root = document.documentElement;
  const cur = document.createElement("div");
  cur.className = "cc";
  cur.setAttribute("aria-hidden", "true");
  cur.innerHTML =
    `<svg class="cc-cross" viewBox="-14 -14 28 28"><path d="M-13 0H-4M4 0H13M0 -13V-4M0 4V13"/><circle r="1.1"/></svg>` +
    `<svg class="cc-dot" viewBox="-4 -4 8 8"><circle r="2"/></svg>` +
    `<svg class="cc-rot" viewBox="-14 -14 28 28"><path d="M8.5 -4.5A9.5 9.5 0 1 0 9.5 1.5"/><path d="M4.5 -5.5L8.8 -4.4L9.8 -8.8"/><circle r="1.1"/></svg>` +
    `<svg class="cc-scrub" viewBox="-16 -14 32 28"><path d="M0 -12V12M-13 0H13M-9 -4L-13 0L-9 4M9 -4L13 0L9 4"/></svg>` +
    `<svg class="cc-next" viewBox="-12 -16 24 32"><path d="M-9 -14H9M0 -14V12M-4 5L0 12L4 5"/></svg>` +
    `<svg class="cc-prev" viewBox="-12 -16 24 32"><path d="M-9 14H9M0 14V-12M-4 -5L0 -12L4 -5"/></svg>`;
  const box = document.createElement("div");
  box.className = "cc-box";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = "<i></i><i></i><i></i><i></i>";
  box.classList.add("follow");
  const stripNext = document.createElement("div");
  stripNext.className = "cc-strip next";
  stripNext.setAttribute("aria-hidden", "true");
  stripNext.innerHTML = "<span>NEXT ↓</span>";
  const stripPrev = document.createElement("div");
  stripPrev.className = "cc-strip prev";
  stripPrev.setAttribute("aria-hidden", "true");
  stripPrev.innerHTML = "<span>BACK ↑</span>";
  document.body.append(stripPrev, stripNext, box, cur);
  root.classList.add("cc-on");

  let x = -100, y = -100, mode = "cross", target = null, edge = 0, raf = 0, visible = false, wasBoxing = false, followT = 0;

  const topbar = document.querySelector(".topbar");
  const prevTop = () => (topbar ? topbar.getBoundingClientRect().bottom : 0);

  /* the project sheet (with a stepper) that currently fills the screen, if any */
  function activeStepper() {
    const vh = window.innerHeight;
    for (const st of document.querySelectorAll(".stepper")) {
      const pin = st.closest("section");
      if (!pin) continue;
      const r = pin.getBoundingClientRect();
      if (r.top <= 1 && r.bottom >= vh - 1) return st;
    }
    return null;
  }

  function classify(el) {
    if (!el || el === document.documentElement) return { mode: "cross", target: null };
    /* drag surfaces win over their own tabindex/role; a real control inside one still gets the box */
    const hit0 = el.closest(INTERACTIVE);
    for (const [sel, m] of [[ROTATE, "rot"], [SCRUB, "scrub"], [SCRUB_V, "scrubv"]]) {
      const d = el.closest(sel);
      if (d && !(hit0 && hit0 !== d && d.contains(hit0))) return { mode: m, target: null };
    }
    const hit = hit0;
    if (hit && !hit.closest(".stack-wrap") && hit.getBoundingClientRect().width < window.innerWidth * 0.9) return { mode: "box", target: hit };
    if (hit && hit.closest(".stack-wrap")) return { mode: "box", target: hit.closest(".stack-wrap") };
    if (el.closest(ROTATE)) return { mode: "rot", target: null };
    if (el.closest(SCRUB)) return { mode: "scrub", target: null };
    if (el.closest(SCRUB_V)) return { mode: "scrubv", target: null };
    return { mode: "cross", target: null };
  }

  function edgeAt(py) {
    if (!activeStepper()) return 0;
    if (py >= window.innerHeight - STRIP) return 1;
    const t = prevTop();
    if (py >= t && py < t + STRIP) return -1;
    return 0;
  }

  function update() {
    raf = 0;
    const el = document.elementFromPoint(x, y);
    const c = classify(el);
    edge = c.mode === "cross" ? edgeAt(y) : 0;
    mode = edge > 0 ? "next" : edge < 0 ? "prev" : c.mode;
    target = c.target;
    cur.dataset.mode = mode;
    cur.classList.toggle("on-dark", !!(el && el.closest(DARK)));
    box.classList.toggle("on-dark", !!(el && el.closest(DARK)));
    cur.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const darkSheet = !!(edge && activeStepper()?.closest(".dark"));
    stripNext.classList.toggle("on-dark", darkSheet);
    stripPrev.classList.toggle("on-dark", darkSheet);
    stripNext.classList.toggle("show", edge > 0);
    stripPrev.classList.toggle("show", edge < 0);
    stripPrev.style.top = `${prevTop()}px`;
    const boxing = mode === "box" && target;
    if (boxing !== wasBoxing) {
      /* mode change: let the box spring between the pointer and the control, then go back to tracking 1:1 */
      wasBoxing = boxing;
      box.classList.remove("follow");
      clearTimeout(followT);
      if (!boxing) followT = setTimeout(() => box.classList.add("follow"), 260);
    }
    if (boxing) {
      const r = target.getBoundingClientRect(), pad = 5;
      box.style.transform = `translate3d(${r.left - pad}px, ${r.top - pad}px, 0)`;
      box.style.width = `${r.width + pad * 2}px`;
      box.style.height = `${r.height + pad * 2}px`;
      box.classList.add("show");
    } else {
      box.style.transform = `translate3d(${x - 8}px, ${y - 8}px, 0)`;
      box.style.width = box.style.height = "16px";
      box.classList.remove("show");
    }
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    x = e.clientX; y = e.clientY;
    if (!visible) { visible = true; cur.classList.add("show"); }
    schedule();
  }, { passive: true });
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  document.addEventListener("mouseleave", () => {
    visible = false;
    cur.classList.remove("show"); box.classList.remove("show");
    stripNext.classList.remove("show"); stripPrev.classList.remove("show");
  });
  window.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") cur.classList.add("down"); });
  window.addEventListener("pointerup", () => cur.classList.remove("down"));

  /* strip clicks: capture phase, so the hero's click-anywhere and the sheets' own handlers never see them */
  document.addEventListener("click", (e) => {
    if (e.button !== 0) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (classify(el).mode !== "cross") return;
    const dir = edgeAt(e.clientY);
    if (!dir) return;
    const st = activeStepper();
    const btn = st && st.querySelector(`.step-btn[data-dir="${dir}"]`);
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    btn.click();
  }, true);

  mq.addEventListener("change", (e) => {
    if (e.matches) return;
    root.classList.remove("cc-on");
    cur.remove(); box.remove(); stripNext.remove(); stripPrev.remove();
  });
})();
