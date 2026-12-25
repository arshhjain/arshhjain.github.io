/* DWG 002, the triage desk: everything the visitor touches.
   Beat 2: five real test photos to sort by hand, worst first, against a clock.
   Beat 3: the model takes the same five: where it looked, what it is, how bad, which crew, and the visitor's order beside it.
   Beat 4: all 159 test photos in crew queues, with the confidence line that decides which ones a person has to look at.
   js/tb3d.js owns the world outside the window and calls update(q) once per frame. q is the scroll in chapters: 1 the
   visitor's turn, 2 the model's, 3 all 159. Everything here is drawn from q; only a drag, the slider and the clock have
   a time of their own. */

const CREWS = [
  ["structural", "Structural", ["crack", "craze_crack"]],
  ["laminate", "Laminate", ["delamination"]],
  ["leading_edge", "Leading edge", ["erosion"]],
  ["lightning", "Lightning protection", ["lightning_damage"]],
  ["coating", "Coating", ["surface_damage"]]
];
const CREW_OF = Object.fromEntries(CREWS.flatMap(([k, , cs]) => cs.map((c) => [c, k])));
const CREW_NAME = Object.fromEntries(CREWS.map(([k, n]) => [k, n]));
/* one photo per level, none with a copy in the training split. The visitor meets them shuffled */
const FIVE = [545, 266, 646, 648, 86];
const ORD = ["1st", "2nd", "3rd", "4th", "5th"];
/* where the damage sits, top to bottom: phones show a letterbox crop of each photo while you sort */
const FOCUS = { 545: 80, 266: 50, 646: 72, 648: 50, 86: 14 };
const PHOTO = (id) => `assets/media/turbine/test/${id}.webp`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const pretty = (c) => c.replace("_", " ");
const pct = (v) => `${Math.round(v * 100)}%`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/* style writes that cost nothing when nothing changed */
export const css = (e, k, v) => { const c = e._css || (e._css = {}); if (c[k] !== v) e.style[k] = c[k] = v; };
/* opacity, and out of the way of presses and screen readers once it is gone */
export const fade = (e, o) => { css(e, "opacity", o.toFixed(3)); css(e, "visibility", o > 0.004 ? "" : "hidden"); };
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

/* the model's 7×7 Grad-CAM, painted in the site's orange and stretched smoothly over the photo */
function heat(canvas, hex) {
  const src = document.createElement("canvas"); src.width = src.height = 7;
  const g = src.getContext("2d"), im = g.createImageData(7, 7);
  for (let i = 0; i < 49; i++) {
    const v = parseInt(hex[i], 16) / 15;
    im.data.set([255, Math.round(70 + 120 * v * v * v), 28, Math.round(215 * Math.pow(v, 1.5))], i * 4);
  }
  g.putImageData(im, 0, 0);
  canvas.width = canvas.height = 112;
  const c = canvas.getContext("2d"); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
  /* cell centres sit half a cell in, so the outer cells are stretched to the photo's edge */
  c.drawImage(src, 0, 0, 7, 7, 0, 0, 112, 112);
}

export function createDesk({ section, stage, reduceMotion, goTo }) {
  const desk = document.getElementById("tdDesk");
  const cardsEl = document.getElementById("tdCards");
  const hintEl = desk.querySelector(".td-hint"), legendEl = desk.querySelector(".td-legend"), ctlEl = desk.querySelector(".td-ctl"), clockBox = desk.querySelector(".td-clock");
  const slotsEl = document.getElementById("tdSlots");
  const clockEl = document.getElementById("tdClock");
  const doneBtn = document.getElementById("tdDone");
  const wallEl = document.getElementById("tdWall");
  const rowsEl = document.getElementById("tdRows");
  const tilesEl = document.getElementById("tdTiles");
  const range = document.getElementById("tdRange");
  const only = document.getElementById("tdOnly");
  const out = { th: document.getElementById("tdTh"), human: document.getElementById("tdHuman"), caught: document.getElementById("tdCaught"), rest: document.getElementById("tdRest") };
  const inbox = document.getElementById("tdInbox"), inThumb = document.getElementById("tdInThumb"), inCount = document.getElementById("tdInCount");
  const insp = document.getElementById("tdInsp");
  const live = document.getElementById("tdLive");
  const verdict = document.getElementById("tdVerdict"), pace = document.getElementById("tdPace");
  const dialog = document.getElementById("tbDialog"), snooze = document.getElementById("tdSnooze"), dialogK = document.getElementById("tdDialogK");

  let recs = [], byId = new Map(), five = [], tiles = [], order = [], rank = [], touched = false, secs = 0, ready = false;
  let W = 0, H = 0, edge = 28, wide = true, deskW = 0, sortH = 0, wallH = 0, size = 0, slots = [], moves = [], letterbox = 0, tray = { x: 0, y: 0 }, land = 0, shownN = -1;
  let shownTime = "", asked = false;
  let beat = "", riding = false, poured = -1, wallDirty = true, threshold = 0.6, cleanOnly = false;
  const sprite = { cols: 13 };

  const tileBg = (k) => `${((k % sprite.cols) / (sprite.cols - 1)) * 100}% ${(Math.floor(k / sprite.cols) / (sprite.cols - 1)) * 100}%`;
  const say = (t) => { live.textContent = t; };

  /* ---------- the five photos ---------- */
  slotsEl.innerHTML = ORD.map((n, i) => `<li><b>${n}</b>${i === 0 ? "<span>fix this first</span>" : i === 4 ? "<span>can wait</span>" : ""}</li>`).join("");
  function makeCard(r) {
    const c = el("div", "td-card"); c.dataset.box = ".td-photo";
    c.tabIndex = 0; c.setAttribute("role", "listitem");
    c.innerHTML = `<div class="td-photo"><img src="${PHOTO(r.id)}" alt="Drone photo ${r.id} of a turbine blade" draggable="false"><canvas aria-hidden="true"></canvas><i class="td-scan" aria-hidden="true"></i></div>` +
      `<span class="td-grip" aria-hidden="true"><svg viewBox="0 0 12 18"><path d="M3 3h.01M9 3h.01M3 9h.01M9 9h.01M3 15h.01M9 15h.01"/></svg></span>` +
      `<div class="td-read"><p class="td-type"><b>${pretty(r.p)}</b><em>${pct(r.c)}</em></p><p class="td-lv"><span class="td-pips" style="--n:${r.ps}"></span><em>L${r.ps}</em></p><p class="td-crew">${CREW_NAME[CREW_OF[r.p]]} crew</p><p class="td-you"></p></div>`;
    heat(c.querySelector("canvas"), r.h);
    c.style.setProperty("--fy", `${FOCUS[r.id]}%`);
    cardsEl.appendChild(c);
    const card = { r, el: c, read: c.querySelector(".td-read"), photo: c.querySelector(".td-photo"), grip: c.querySelector(".td-grip"), scan: c.querySelector(".td-scan"), you: c.querySelector(".td-you"), x: 0, y: 0, drag: false };
    c.addEventListener("pointerdown", (e) => grab(e, card));
    c.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInsp(card.r, shownList(), c); return; }
      const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!d || beat !== "sort") return;
      e.preventDefault();
      const i = order.indexOf(card), j = clamp(i + d, 0, 4);
      if (i === j) return;
      order.splice(i, 1); order.splice(j, 0, card); touched = true; placeCards();
      say(`Photo moved to ${ORD[j]} place`);
    });
    return card;
  }

  function grab(e, card) {
    if (e.button !== 0 || (beat !== "sort" && beat !== "model")) return;
    /* on a phone the list is vertical: the grip drags, the rest of the card still scrolls the page */
    const canDrag = beat === "sort" && (wide || e.target.closest(".td-grip"));
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY, bx = card.x, by = card.y, scale = stageScale();
    const at = card.el.getBoundingClientRect(), gx = (x0 - at.left) / scale, gy = (y0 - at.top) / scale;
    let moved = false;
    card.el.focus({ preventScroll: true });
    if (canDrag) card.el.setPointerCapture(id);
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      const dx = (ev.clientX - x0) / scale, dy = (ev.clientY - y0) / scale;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      if (!canDrag || beat !== "sort") return;   /* scrolled on while still holding a photo */
      card.drag = true; touched = true;
      card.el.classList.add("drag");
      const x = wide ? bx + dx : bx, y = by + dy;   /* the photo stays under the pointer; letting go puts it in its row */
      /* it grows and tilts around the point it is held by, so that point stays under the pointer */
      const tilt = wide ? clamp(dx * 0.02, -4, 4) : 0, c = 1.04 * Math.cos(tilt * Math.PI / 180), n = 1.04 * Math.sin(tilt * Math.PI / 180);
      card.el.style.transform = `translate3d(${x + gx - c * gx + n * gy}px, ${y + gy - n * gx - c * gy}px, 0) rotate(${tilt}deg) scale(1.04)`;
      let best = 0, bd = 1e9;
      slots.forEach((s, i) => { const d = wide ? Math.abs(s.x - x) : Math.abs(s.y - y); if (d < bd) { bd = d; best = i; } });
      const i = order.indexOf(card);
      if (i !== best) { order.splice(i, 1); order.splice(best, 0, card); placeCards(); }
    };
    const up = (ev) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      const was = card.drag;
      card.drag = false; card.el.classList.remove("drag"); placeCards();
      if (was) say(`Photo placed ${ORD[order.indexOf(card)]}`);
      else if (!moved && ev.type === "pointerup") openInsp(card.r, shownList(), card.el);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }
  const shownList = () => (riding ? rank : order).map((c) => c.r);
  const stageScale = () => stage.getBoundingClientRect().width / Math.max(1, stage.offsetWidth);

  function placeCards() {
    if (riding) return;   /* the scroll has them */
    order.forEach((c, i) => {
      const s = slots[i]; if (!s) return;
      c.x = s.x; c.y = s.y;
      css(c.el, "zIndex", String(c.drag ? 20 : 5 - i));
      if (!c.drag) { c.el.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`; if (c.el._css) c.el._css.transform = ""; }
      c.el.setAttribute("aria-label", `Photo ${c.r.id}, ${ORD[i]} of five`);
    });
    tabOrder(order);
  }
  /* tab order follows what is on screen */
  function tabOrder(list) {
    const f = document.activeElement;
    if (!list.some((c) => c.drag)) { list.forEach((c, i) => { if (cardsEl.children[i] !== c.el) cardsEl.insertBefore(c.el, cardsEl.children[i]); }); if (f && f !== document.activeElement && cardsEl.contains(f)) f.focus({ preventScroll: true }); }
  }

  /* ---------- all 159 ---------- */
  rowsEl.innerHTML = [...CREWS.map(([k, n]) => [k, n]), ["human", "A person looks"]]
    .map(([k, n]) => `<li data-c="${k}"><b>${n}</b><span class="td-n">0</span></li>`).join("");
  const rowOf = Object.fromEntries([...rowsEl.children].map((li) => [li.dataset.c, li]));
  let rowGeo = {}, tile = 40, tickPool = [];
  const ticksEl = el("div", "td-ticks"); tilesEl.appendChild(ticksEl);
  const laneOf = (r) => (r.c < threshold ? "human" : CREW_OF[r.p]);

  function wallLayout() {
    const labelW = wide ? clamp(deskW * 0.15, H < 420 ? 152 : 128, 190) : 0, pad = edge, right = edge;
    const squat = wide && H < 420, strip = squat ? 0 : 46, controls = wallEl.querySelector(".td-ctl").offsetHeight + (squat ? 78 : wide ? 92 : H < 600 ? 74 : 86);
    const avail = wallH - strip - controls, keys = [...CREWS.map((c) => c[0]), "human"], TICK = squat ? clamp(Math.floor(avail / 6) - 13, 4, 11) : wide ? (H >= 640 ? 21 : 15) : H < 540 ? 15 : H < 600 ? 17 : 20;
    const lines = { structural: squat || (!wide && H < 540) ? 1 : 2, laminate: wide || H < 600 ? 1 : 2, leading_edge: 1, lightning: 1, coating: 1, human: 1 }, total = keys.reduce((a, k) => a + lines[k], 0);
    tile = clamp(Math.floor((avail - keys.length * TICK) / total - 3), squat || H < 540 ? 9 : 13, 56);
    tilesEl.style.setProperty("--s", `${tile}px`);
    let y = strip + Math.max(0, (avail - keys.length * TICK - total * (tile + 3)) / 2);
    rowGeo = {};
    for (const k of keys) {
      const h = lines[k] * (tile + 3) + TICK;
      rowGeo[k] = { x: pad + labelW, y: y + TICK - 2, w: deskW - pad - labelW - right, lines: lines[k] };
      const li = rowOf[k];
      li.style.transform = `translate3d(${pad}px, ${y}px, 0)`; li.style.width = `${deskW - pad - right}px`; li.style.height = `${h}px`; li.style.setProperty("--tick", `${TICK}px`);
      y += h;
    }
  }
  function placeTiles() {
    if (!tiles.length) return;
    const lanes = {}, shown = (t) => !cleanOnly || t.r.u;
    for (const t of tiles) (lanes[laneOf(t.r)] = lanes[laneOf(t.r)] || []).push(t);
    const ticks = [];
    for (const [k, g] of Object.entries(rowGeo)) {
      const q = (lanes[k] || []).filter(shown).sort((a, b) => b.r.ps - a.r.ps || a.i - b.i);
      const per = Math.max(1, Math.ceil(q.length / g.lines)), pitch = per > 1 ? Math.min(tile + 4, (g.w - tile) / (per - 1)) : 0;
      let lv = 0, lastTick = -99;
      q.forEach((t, i) => {
        const line = Math.floor(i / per), x = g.x + (i % per) * pitch, y = g.y + line * (tile + 3);
        t.x = x; t.y = y; t.at = i / Math.max(1, q.length - 1);
        css(t.el, "zIndex", String(200 - (i % per))); t.pos = i; t.lane = k;
        if (t.r.ps !== lv) { lv = t.r.ps; if (line === 0 && x - lastTick > 24) { ticks.push([x, g.y - (H >= 640 ? 15 : 14), `L${lv}`, lv]); lastTick = x; } }
      });
      rowOf[k].querySelector(".td-n").textContent = q.length;
      (lanes[k] || []).forEach((t) => { t.gone = !shown(t); t.el.classList.toggle("td-gone", t.gone); });
    }
    while (tickPool.length < ticks.length) { const s = el("span", "td-tick"); ticksEl.appendChild(s); tickPool.push(s); }
    tickPool.forEach((s, i) => { const t = ticks[i]; s.style.opacity = t ? 1 : 0; if (t) { s.textContent = t[2]; s.style.transform = `translate3d(${t[0].toFixed(1)}px, ${t[1].toFixed(1)}px, 0)`; s.classList.toggle("hot", t[3] === 5); } });
    /* roving tab stop: one tile takes the focus, the arrows walk the queues */
    const first = tiles.find((t) => t.lane === "structural" && t.pos === 0) || tiles[0];
    tiles.forEach((t) => { t.el.tabIndex = t === first ? 0 : -1; });
    readout();
    wallDirty = true;
  }
  /* the pour, 0 to 1: each photo leaves the tray in its turn and drops into its place in the queue, the front of each
     queue first. The five from the desk skip the tray and fly over themselves, so their tiles only take over at the end */
  function pour(u) {
    if (u === poured && !wallDirty) return;
    /* settled: from here on a move answers the slider, and may take its time */
    tilesEl.classList.toggle("td-set", u === 1 && poured === 1);
    for (const t of tiles) {
      const w = t.own ? clamp((u - 0.78) / 0.12, 0, 1) : clamp((u - t.at * 0.62) / 0.38, 0, 1);
      if (w === t.w && !wallDirty) continue;
      t.w = w;
      const m = t.own ? 1 : w * w * (3 - 2 * w), x = tray.x + (t.x - tray.x) * m, y = tray.y + (t.y - tray.y) * m - (t.own ? 0 : Math.sin(Math.PI * m) * 34);
      t.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(0.6 + 0.4 * m).toFixed(3)})`;
      if (!t.gone) css(t.el, "opacity", (t.own ? w : Math.min(1, w * 8)).toFixed(2)); else css(t.el, "opacity", "");
    }
    css(ticksEl, "opacity", sm(0.8, 1, u).toFixed(3));
    poured = u; wallDirty = false;
  }
  function readout() {
    const set = tiles.map((t) => t.r).filter((r) => !cleanOnly || r.u), human = set.filter((r) => r.c < threshold), rest = set.filter((r) => r.c >= threshold);
    const wrong = set.filter((r) => r.p !== r.t), caught = human.filter((r) => r.p !== r.t);
    out.th.textContent = pct(threshold);
    out.human.textContent = human.length;
    out.caught.textContent = `${caught.length} of ${wrong.length}`;
    out.rest.textContent = rest.length ? pct(rest.filter((r) => r.p === r.t).length / rest.length) : "none";
    range.setAttribute("aria-valuetext", `${pct(threshold)}: ${human.length} photos to a person, ${caught.length} of ${wrong.length} mistakes caught`);
  }
  function makeTiles() {
    const frag = document.createDocumentFragment();
    tiles = recs.map((r, i) => {
      const b = el("button", `td-tile l${r.ps}${r.p !== r.t ? " bad" : ""}`);
      b.type = "button"; b.tabIndex = -1;
      b.style.backgroundPosition = tileBg(r.k);
      b.setAttribute("aria-label", `Photo ${r.id}: ${pretty(r.p)}, level ${r.ps}, ${pct(r.c)} sure${r.p !== r.t ? ", wrong type" : ""}`);
      frag.appendChild(b);
      return { r, i, el: b, lane: "", pos: 0, x: 0, y: 0, at: 0, w: -1, gone: false, own: FIVE.includes(r.id) };
    });
    tilesEl.appendChild(frag);
    const by = new Map(tiles.map((t) => [t.el, t]));
    tilesEl.addEventListener("click", (e) => { const t = by.get(e.target); if (t) openInsp(t.r, laneList(t.lane), t.el); });
    tilesEl.addEventListener("keydown", (e) => {
      const t = by.get(e.target); if (!t) return;
      const keys = [...CREWS.map((c) => c[0]), "human"], step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
      if (!step) return;
      e.preventDefault();
      let lane = keys.indexOf(t.lane), pos = t.pos + step[1], list;
      do { lane += step[0]; list = laneTiles(keys[lane]); } while (step[0] && keys[lane] && !list.length);
      const n = list && list[clamp(pos, 0, list.length - 1)];
      if (n) { t.el.tabIndex = -1; n.el.tabIndex = 0; n.el.focus({ preventScroll: true }); }
    });
  }
  const laneTiles = (k) => tiles.filter((t) => t.lane === k && (!cleanOnly || t.r.u)).sort((a, b) => a.pos - b.pos);
  const laneList = (k) => laneTiles(k).map((t) => t.r);
  /* the tiles are small on a phone, so the whole row is the target: a tap opens the photo nearest to it */
  rowsEl.addEventListener("click", (e) => {
    const li = e.target.closest("li"); if (!li || beat !== "wall") return;
    const near = laneTiles(li.dataset.c).map((t) => { const r = t.el.getBoundingClientRect(); return [Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY), t]; }).sort((a, b) => a[0] - b[0])[0];
    if (near) openInsp(near[1].r, laneList(near[1].lane), near[1].el);
  });
  range.addEventListener("input", () => { threshold = +range.value / 100; range.style.setProperty("--v", (range.value - range.min) / (range.max - range.min)); placeTiles(); });
  range.style.setProperty("--v", (range.value - range.min) / (range.max - range.min));
  only.addEventListener("change", () => { cleanOnly = only.checked; placeTiles(); });

  /* ---------- a closer look at one photo ---------- */
  const I = { img: insp.querySelector("img"), heat: insp.querySelector("canvas"), body: document.getElementById("tdInspBody"), close: document.getElementById("tdInspClose"), prev: document.getElementById("tdPrev"), next: document.getElementById("tdNext"), cam: document.getElementById("tdCam") };
  let list = [], at = 0, back = null;
  function openInsp(r, from, src) { list = from; at = Math.max(0, from.indexOf(r)); back = src; insp.hidden = false; requestAnimationFrame(() => insp.classList.add("on")); show(); I.close.focus({ preventScroll: true }); }
  function closeInsp(focus = true) { if (insp.hidden) return; insp.classList.remove("on"); insp.hidden = true; if (focus && back && back.isConnected) back.focus({ preventScroll: true }); back = null; }
  function show() {
    const r = list[at], secret = beat === "sort", ok = r.p === r.t, low = r.c < threshold;
    I.img.src = PHOTO(r.id); I.img.alt = `Drone photo ${r.id}`;
    heat(I.heat, r.h);
    insp.classList.toggle("secret", secret);
    I.body.innerHTML = secret
      ? `<p class="td-ih">Photo ${r.id}</p><p class="td-iq">What is it, and how long can it wait?</p>`
      : `<p class="td-ih">Photo ${r.id}</p><p class="td-iq">${pretty(r.p)}</p>` +
        `<dl><dt>Sure</dt><dd>${pct(r.c)}</dd><dt>Runner-up</dt><dd>${pretty(r.p2)}, ${pct(r.c2)}</dd><dt>Severity</dt><dd><span class="td-pips" style="--n:${r.ps}"></span> ${r.ps} of 5</dd><dt>Goes to</dt><dd>${low ? "A person" : `${CREW_NAME[CREW_OF[r.p]]} crew`}</dd></dl>` +
        `<p class="td-truth ${ok ? "" : "bad"}">${ok ? "The dataset agrees on the type." : `Wrong. The dataset says ${pretty(r.t)}.${low ? " It wasn't sure, so a person catches it." : ""}`}</p>` +
        (r.ps === r.ts ? "" : `<p class="td-copy">My severity rule puts it at level ${r.ts}.</p>`) +
        (r.u ? "" : `<p class="td-copy">A copy of this photo was in the training set.</p>`);
    I.prev.disabled = at === 0; I.next.disabled = at === list.length - 1;
  }
  const stepInsp = (d) => { at = clamp(at + d, 0, list.length - 1); show(); };
  I.close.addEventListener("click", () => closeInsp());
  I.prev.addEventListener("click", () => stepInsp(-1));
  I.next.addEventListener("click", () => stepInsp(1));
  I.cam.addEventListener("click", () => { const on = insp.classList.toggle("nocam"); I.cam.setAttribute("aria-pressed", String(!on)); });
  insp.addEventListener("click", (e) => { if (e.target === insp) closeInsp(); });
  const panel = insp.querySelector(".td-panel");
  for (const type of ["wheel", "touchmove"]) insp.addEventListener(type, (e) => {
    if (e.ctrlKey || (e.touches && e.touches.length > 1)) return;
    e.stopPropagation();
    if (!panel.contains(e.target) || panel.scrollHeight <= panel.clientHeight + 1) e.preventDefault();
  }, { passive: false });
  insp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); closeInsp(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); stepInsp(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepInsp(1); }
    else if (e.key === "Tab") {
      const f = [...insp.querySelectorAll("button:not(:disabled)")].filter((b) => b.offsetParent), i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });

  /* ---------- the dialog ---------- */
  const assign = document.getElementById("tdAssign");
  assign.addEventListener("click", () => {
    if (assign.dataset.sent) return;
    assign.dataset.sent = "1"; assign.textContent = "Crew assigned ✓";
    window.setTimeout(() => { if (beat === "model") goTo(3); }, 450);
  });
  snooze.addEventListener("click", () => {
    dialogK.textContent = "Level 5 doesn't snooze."; snooze.classList.add("td-struck");
    dialog.classList.remove("nope"); void dialog.offsetWidth; dialog.classList.add("nope");
  });
  doneBtn.addEventListener("click", () => goTo(2));

  /* ---------- layout ---------- */
  function layout(w, h, tops, gutter) {
    W = w; H = h; edge = gutter; wide = W / H > 0.9 && (W >= 720 || H < 420);
    /* the desk rises a little for the queues. It is built at its full height once, and the part for the five photos is
       laid out in what shows of it, so nothing has to be laid out again on the way */
    deskW = W; sortH = Math.round(H - tops[0]); wallH = Math.round(H - tops[1]);
    desk.style.height = `${wallH}px`; desk.style.setProperty("--lift", `${wallH - sortH}px`);
    section.classList.toggle("td-tall", !wide);
    if (wide) {
      const pad = edge, gap = clamp(W * 0.014, 10, 20), squat = H < 420, strip = squat ? 12 : 50, foot = squat ? 62 : 104, bottom = squat ? 64 : 52;
      size = Math.floor(Math.min((W - pad * 2 - gap * 4) / 5, sortH - strip - foot - bottom));
      const g = Math.min((W - pad * 2 - size * 5) / 4, size * 0.34), x0 = (W - size * 5 - g * 4) / 2;
      const y0 = strip + Math.max(0, (sortH - strip - bottom - size - foot) / 2);
      slots = ORD.map((_, i) => ({ x: Math.round(x0 + i * (size + g)), y: Math.round(y0) }));
    } else {
      const strip = 46, bottom = 118, rowH = Math.floor((sortH - strip - bottom) / 5);
      size = Math.min(rowH - 8, 170);
      slots = ORD.map((_, i) => ({ x: edge + 38, y: Math.round(strip + 6 + i * rowH) }));
    }
    desk.classList.toggle("td-mini", !wide && size < 46);
    desk.style.setProperty("--c", `${size}px`);
    [...slotsEl.children].forEach((li, i) => { li.style.transform = `translate3d(${wide ? slots[i].x : edge}px, ${slots[i].y + (wide ? size : 0)}px, 0)`; });
    placeCards(); wallLayout(); placeTiles();
    tray.x = inbox.offsetLeft + 4; tray.y = inbox.offsetTop + 4;
    letterbox = Math.min(size * 3.8, W - 2 * edge - 94);
    if (wide) for (const c of five) { css(c.photo, "width", ""); fade(c.grip, 1); }
  }

  /* ---------- one frame ---------- */
  /* the visitor's order beside the model's, worked out as the photos leave the visitor's hands */
  function judge() {
    let hit = 0;
    rank.forEach((c, i) => { const j = order.indexOf(c), ok = j === i; if (ok) hit++; c.you.textContent = touched ? (ok ? `You said ${ORD[j]} too` : `You said ${ORD[j]}`) : ""; c.you.classList.toggle("td-differs", touched && !ok); });
    verdict.textContent = touched ? `Same five, you took ${clock(secs)}` : "The model sorts the same five";
    pace.textContent = !touched ? "Split layers go first. Scraped paint can wait." : hit === 5 ? "You and the model agree on all five." : hit === 0 ? "You and the model agree on none of them." : `You and the model agree on ${hit} of 5.`;
  }
  /* how the model walks its order in: the worst photo is lifted to the front, then the next one, and the rest shuffle up.
     Each entry is the row of photos after one such move, so only one photo is ever in the air */
  function plan() {
    const row = order.slice(); moves = [row.slice()];
    rank.forEach((c, i) => { const j = row.indexOf(c); if (j === i) return; row.splice(j, 1); row.splice(i, 0, c); moves.push(row.slice()); });
  }
  function setBeat(b) {
    if (b === beat) return;
    const from = beat;
    beat = b; closeInsp(false);
    if (!ready) return;
    if (from === "sort") order.forEach((c) => { c.drag = false; c.el.classList.remove("drag"); });
    if (b === "model") judge();
    if (b === "model" && from === "sort") say(`The model's order: ${rank.map((c) => `${pretty(c.r.p)}, level ${c.r.ps}`).join("; ")}`);
    desk.classList.toggle("td-sort", b === "sort");
    cardsEl.inert = !(b === "sort" || b === "model");
    doneBtn.tabIndex = b === "sort" ? 0 : -1;
    wallEl.inert = b !== "wall";
    if (b !== "model") { dialogK.textContent = "Level 5, so it jumps the queue"; dialog.classList.remove("nope"); snooze.classList.remove("td-struck"); assign.textContent = "Assign"; delete assign.dataset.sent; }
  }
  /* the five: read where the visitor left them, then walked into the model's order, then off to their queues */
  function drawCards(m, w) {
    const ride = m > 0.62;
    if (ride !== riding) {
      riding = ride; cardsEl.classList.toggle("td-ride", ride);
      if (ride) { judge(); plan(); }
      tabOrder(ride ? rank : order);
      if (!ride) placeCards(); else rank.forEach((c, i) => c.el.setAttribute("aria-label", `Photo ${c.r.id}, ${ORD[i]} of five`));
    }
    const n = moves.length - 1, at = ride && n ? clamp((m - 0.62) / 0.26, 0, 1) * n : 0, k0 = Math.min(Math.floor(at), Math.max(0, n - 1)), u = sm(0.06, 0.94, at - k0);
    const from = ride ? moves[k0] : order, to = ride ? moves[Math.min(n, k0 + 1)] : order, told = sm(0.88, 0.94, m);
    order.forEach((c, i) => {
      const a = 0.12 + i * 0.08, h = sm(a, a + 0.16, m), hv = h.toFixed(3);
      /* upright, a photo is a letterbox while you sort, and squares up before it is read */
      if (!wide) { css(c.photo, "width", `${(size + (letterbox - size) * (1 - sm(a - 0.1, a + 0.02, m))).toFixed(1)}px`); fade(c.grip, 1 - sm(0, 0.08, m)); }
      if (hv !== c.h) { c.h = hv; c.el.style.setProperty("--h", hv); css(c.scan, "opacity", h > 0.02 && h < 0.98 ? "1" : "0"); }
      fade(slotsEl.children[i], (1 - sm(0, 0.5, h)) * (1 - sm(0, 0.1, w)));
      const p0 = from.indexOf(c), p1 = to.indexOf(c), lifted = p1 < p0, up = lifted ? Math.sin(Math.PI * u) : 0;
      const read = sm(0.55, 1, h) * (1 - sm(0.04, 0.2, w)) * (1 - Math.min(1, up * 3));
      fade(c.read, read); css(c.read, "transform", `translateY(${((read - 1) * 8).toFixed(1)}px)`);
      css(c.you, "opacity", told.toFixed(3));
      const j = rank.indexOf(c), off = sm(0.2 + j * 0.03, 0.62 + j * 0.03, w), t = c.tile;
      fade(c.el, 1 - sm(0.8, 1, off));
      if (!ride) return;
      const s = slots[p0], e = slots[p1], lift = up * size * 0.14;
      let x = s.x + (e.x - s.x) * u + (wide ? 0 : -lift * 1.6), y = s.y + (e.y - s.y) * u - (wide ? lift : 0), k = 1 + up * 0.05;
      if (off > 0) { x += (t.x - x) * off; y += (t.y - y) * off - Math.sin(Math.PI * off) * 20; k = 1 + (tile / size - 1) * off; }
      css(c.el, "zIndex", String(lifted ? 20 : 10 - j));
      css(c.el, "transform", `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${k.toFixed(4)})`);
    });
  }
  function update(q, dt, active) {
    setBeat(q < 0.5 ? "out" : q < 1.1 ? "sort" : q < 2.5 ? "model" : q < 3.5 ? "wall" : "end");
    if (!ready) return;
    const m = clamp(q - 1, 0, 1), w = clamp(q - 2, 0, 1);
    if (beat === "sort" && q > 0.95 && active && !document.hidden) secs += dt;
    const time = clock(secs);
    if (time !== shownTime) clockEl.textContent = shownTime = time;
    /* the tray keeps count of what the drone sent, and has the full 159 by the time they pour */
    const n = Math.round(land + (recs.length - land) * sm(0.02, 0.3, w));
    if (n !== shownN) inCount.textContent = shownN = n;
    const mine = 1 - sm(0.06, 0.2, m);
    fade(hintEl, mine); fade(clockBox, mine); fade(doneBtn, mine);
    fade(legendEl, sm(0.2, 0.34, m) * (1 - sm(0.04, 0.18, w)));
    drawCards(m, w);
    fade(wallEl, sm(0.26, 0.44, w));
    fade(ctlEl, 1 - sm(3.01, 3.1, q));   /* gone before the desk slides it behind the chapter bar */
    pour(clamp((w - 0.26) / 0.66, 0, 1));
    const ask = sm(0.9, 0.98, m) * (1 - sm(0.05, 0.18, w));
    fade(dialog, ask); css(dialog, "transform", `translateY(${((1 - ask) * 10).toFixed(1)}px) scale(${(0.86 + 0.14 * ask).toFixed(3)})`);
    const asking = ask > 0.6;
    if (asking !== asked) { asked = asking; dialog.classList.toggle("on", asking); dialog.inert = !asking; }
  }

  /* a photo from the drone lands in the tray */
  function receive(r, n) {
    land = n;
    if (!r) return;
    inThumb.style.backgroundPosition = tileBg(r.k);
    if (!reduceMotion) inThumb.animate([{ transform: "translateY(-9px) scale(1.18)" }, { transform: "none" }], { duration: 400, easing: "cubic-bezier(.3, 1.6, .5, 1)" });
  }

  async function load(data, breathe) {
    recs = data.recs; byId = new Map(recs.map((r) => [r.id, r]));
    five = FIVE.map((id) => makeCard(byId.get(id))); order = five.slice(); rank = [...five].sort((x, y) => y.r.ps - x.r.ps);
    await breathe();
    makeTiles();
    for (const c of five) c.tile = tiles.find((t) => t.r === c.r);
    await breathe();
    ready = true;
    const b = beat; beat = ""; placeCards(); setBeat(b || "out");
  }
  cardsEl.inert = wallEl.inert = dialog.inert = true;
  return { desk, load, layout, update, receive, inbox, tileBg, get ready() { return ready; }, get inspecting() { return !insp.hidden; } };
}
