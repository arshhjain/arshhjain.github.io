/* The room V3 lights: strips with real positions, and a desk or a car lit by what those LEDs are doing. rave-models.js draws
   the model; this file knows the layout, the view and the dragging. Without WebGL it falls back to a plain lit floor and
   walls: coarse light maps where each cell's share of every LED group is worked out once per layout. */
import { drawModel } from "./rave-models.js";
const INK = [236, 233, 224], GROUP = 4, CELLS = 34;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* a lit LED in a dark room looks far brighter than the same number on a screen: lift it like a longer exposure, hue kept */
export function expose(leds, out) {
  for (let i = 0; i < leds.length; i += 3) {
    const m = Math.max(leds[i], leds[i + 1], leds[i + 2]), k = m > 0.5 ? 255 * (1 - Math.exp(-2.4 * m / 255)) / m : 1;
    out[i] = leds[i] * k; out[i + 1] = leds[i + 1] * k; out[i + 2] = leds[i + 2] * k;
  }
  return out;
}

/* lines: [x0, y0, x1, y1] seen from above, as V3 stores them · z: height · fit: the plan the view has to hold, when it is more than the room · open: no walls */
export const SEGMENTS = [[0, 73], [73, 107], [107, 163], [163, 197]];
export const LAYOUTS = {
  desk: {
    names: ["Back wall", "Right wall", "Under the desk", "Left wall"], wall: 0.62, z: [0.5, 0.5, 0.235, 0.5],
    lines: [[0.03, 0.03, 0.97, 0.03], [0.97, 0.03, 0.97, 0.72], [0.8, 0.35, 0.2, 0.35], [0.03, 0.72, 0.03, 0.03]],
    ambient: 0.035
  },
  car: {
    names: ["Dashboard", "Driver's door", "Centre console", "Passenger's door"], wall: 0.3, z: [0.31, 0.29, 0.2, 0.29],
    lines: [[0.16, 0.235, 0.84, 0.235], [0.84, 0.25, 0.84, 0.86], [0.5, 0.33, 0.5, 0.68], [0.16, 0.86, 0.16, 0.25]],
    ambient: 0.05, fit: [0.1, -0.47, 0.9, 1.36], open: true
  }
};

/* Flashing-light guard for songs nobody has checked. It watches the brightness it lets through, and once there
   have been three flashes inside a second (WCAG's limit, general or red) it slides towards the running average until things settle. */
export class Calm {
  constructor() { this.avg = null; this.k = 0; this.t = 0; this.turns = []; this.ext = 0; this.up = true; this.out = new Float64Array(591); }
  apply(leds, dt, steady) {
    if (!this.avg) this.avg = Float64Array.from(leds);
    this.t += dt; const a = 1 - Math.exp(-dt / 0.7);
    while (this.turns.length && this.t - this.turns[0] > 1) this.turns.shift();
    const want = steady || this.turns.length >= 6 ? 1 : 0; this.k += (want - this.k) * (1 - Math.exp(-dt / (want ? 0.03 : 0.6)));
    const sum = [0, 0, 0];
    for (let i = 0; i < leds.length; i++) { this.avg[i] += (leds[i] - this.avg[i]) * a; const v = this.out[i] = leds[i] + (this.avg[i] - leds[i]) * this.k; sum[i % 3] += (v / 255) ** 2 / (leds.length / 3); }
    const [r, g, b] = sum, y = Math.max(r * 0.2126 + g * 0.7152 + b * 0.0722, r > 0.8 * (r + g + b) ? r - g - b : 0);
    if (this.up ? y > this.ext : y < this.ext) this.ext = y; else if (Math.abs(y - this.ext) >= 0.1) { this.turns.push(this.t); this.up = !this.up; this.ext = y; }
    return this.out;
  }
}
/* light to screen brightness, from a table in steps of 1/1024 of the square root so the dark end stays smooth */
const TONES = Uint8Array.from({ length: 2049 }, (_, i) => Math.round(255 * Math.sqrt(1 - Math.exp(-((i / 1024) ** 2) * 1.7))));
const tone = (lin) => TONES[Math.min(2048, Math.round(Math.sqrt(lin) * 1024))];
export class Room {
  constructor(canvas, place = "desk") {
    this.cv = canvas; this.g = canvas.getContext("2d"); this.spans = SEGMENTS; this.view = 0; this.show = 1; this.active = -1; this.hover = -1; this.fixed = false;
    this.maps = [0, 1, 2].map(() => { const c = document.createElement("canvas"); c.width = c.height = CELLS; const g = c.getContext("2d"); return { c, g, d: g.createImageData(CELLS, CELLS) }; });
    this.use(place);
  }
  use(name, lines) {
    this.name = name; this.L = LAYOUTS[name]; this.lines = (lines || this.L.lines).map((l) => l.slice()); this.weigh();
  }
  weigh() {
    const groups = this.groups = [];
    SEGMENTS.forEach(([a, b], s) => {
      const [x0, y0, x1, y1] = this.lines[s];
      for (let i = a; i < b; i += GROUP) { const n = Math.min(GROUP, b - i), u = (i - a + n / 2) / (b - a); groups.push({ i, n, s, u, x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, z: this.L.z[s] }); }
    });
    this.w = null;
  }
  /* the light maps for the version without WebGL */
  shares() {
    const groups = this.groups, H = this.L.wall, at = [(u, v) => [u, v, 0, 0, 0, 1], (u, v) => [u, 0, v * H, 0, 1, 0], (u, v) => [0, u, v * H, 1, 0, 0]];
    return at.map((f) => {
      const w = new Float32Array(CELLS * CELLS * groups.length); let o = 0;
      for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const p = f((i + 0.5) / CELLS, (j + 0.5) / CELLS); for (const q of groups) w[o++] = this.fall(q, p); }
      return w;
    });
  }
  /* light from one LED group on a point with a normal; the soft floor keeps grazing walls lit, as a diffuser would */
  fall(q, [x, y, z, nx, ny, nz]) {
    const dx = q.x - x, dy = q.y - y, dz = q.z - z, d2 = dx * dx + dy * dy + dz * dz, c = (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2 + 1e-6);
    return q.n * (0.3 + 0.7 * Math.max(0, c)) / (d2 + 0.012) * 0.00115;
  }
  frame() {
    const c = this.cv, G = window.__gfx, dpr = Math.min(Math.max(devicePixelRatio || 1, G.level ? 1 : G.dense), G.touch ? 1.5 : 2), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    this.dpr = dpr; this.W = w; this.H = h;
    const v = this.view, yaw = 0.62 * v, pitch = Math.PI / 2 + (0.66 - Math.PI / 2) * v;
    this.cy = Math.cos(yaw); this.sy = Math.sin(yaw); this.sp = Math.sin(pitch); this.cp = Math.cos(pitch);
    /* the bounding box of the plan and the walls, as seen from here, centred on the canvas */
    const [x0, y0, x1, y1] = this.L.fit || [-0.03, -0.03, 1, 1], xs = [], ys = [];
    for (const x of [x0 - 0.5, x1 - 0.5]) for (const y of [y0 - 0.5, y1 - 0.5]) { xs.push(x * this.cy - y * this.sy); const d = (x * this.sy + y * this.cy) * this.sp; ys.push(d + (this.L.fit ? 0.1 : 0.03) * this.cp); if (this.L.fit || y < 0 || x < 0) ys.push(d - (this.L.fit ? 0.42 : this.L.wall) * this.cp); }
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    this.S = Math.min(w * 0.95 / (r - l), h * 0.94 / (b - t)); this.ox = w / 2 - (l + r) / 2 * this.S; this.oy = h / 2 - (t + b) / 2 * this.S;
  }
  at(x, y, z) { const a = x - 0.5, b = y - 0.5; return [this.ox + (a * this.cy - b * this.sy) * this.S, this.oy + ((a * this.sy + b * this.cy) * this.sp - z * this.cp) * this.S]; }
  /* a screen point back to the floor plan, on the plane at height z */
  floor(px, py, z) {
    const u = (px - this.ox) / this.S, w = ((py - this.oy) / this.S + z * this.cp) / this.sp;
    return [clamp(u * this.cy + w * this.sy + 0.5, 0, 1), clamp(-u * this.sy + w * this.cy + 0.5, 0, 1)];
  }
  ledPoint(i) { const s = SEGMENTS.findIndex((q) => i < q[1]), [a, b] = SEGMENTS[s], [x0, y0, x1, y1] = this.lines[s], u = (i - a + 0.5) / (b - a); return this.at(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, this.L.z[s]); }
  draw(leds) {
    this.frame();
    const g = this.g, { groups, show } = this, n = groups.length, E = this.E && this.E.length === n * 3 ? this.E : (this.E = new Float32Array(n * 3));
    groups.forEach((q, k) => { for (let c = 0; c < 3; c++) { let s = 0; for (let i = q.i; i < q.i + q.n; i++) s += (leds[i * 3 + c] / 255) ** 2; E[k * 3 + c] = s / q.n * show; } });
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.cv.width, this.cv.height);
    if (drawModel(this, g, leds, E)) { g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.glass(); this.marks(); return; }
    this.w = this.w || this.shares();
    for (let m = 0; m < 3; m++) {
      const W = this.w[m], d = this.maps[m].d.data;
      for (let i = 0, o = 0; i < d.length; i += 4) {
        let r = 0, gg = 0, b = 0; for (let e = 0; e < n * 3; e += 3, o++) { const w = W[o]; r += w * E[e]; gg += w * E[e + 1]; b += w * E[e + 2]; }
        d[i] = tone(r); d[i + 1] = tone(gg); d[i + 2] = tone(b); d[i + 3] = 255;
      }
      this.maps[m].g.putImageData(this.maps[m].d, 0, 0);
    }

    const H = this.L.wall, P = (p) => this.at(...p), ink = (a) => `rgba(${INK},${a})`;
    const plane = (map, o, u, v) => {        /* a light map stretched over a parallelogram, then its outline */
      const [ax, ay] = P(o), [bx, by] = P(u), [cx, cy] = P(v), k = this.dpr / CELLS;
      if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < 1) return;
      g.setTransform((bx - ax) * k, (by - ay) * k, (cx - ax) * k, (cy - ay) * k, ax * this.dpr, ay * this.dpr);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(this.maps[map].c, 0, 0);
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(bx + cx - ax, by + cy - ay); g.lineTo(cx, cy); g.closePath(); g.strokeStyle = ink(0.4); g.lineWidth = 1.2; g.stroke();
    };
    plane(0, [0, 0, 0], [1, 0, 0], [0, 1, 0]); plane(1, [0, 0, 0], [1, 0, 0], [0, 0, H]); plane(2, [0, 0, 0], [0, 1, 0], [0, 0, H]);
    g.strokeStyle = ink(0.07); g.lineWidth = 1; g.beginPath();
    for (let i = 1; i < 10; i++) for (const [a, b] of [[[i / 10, 0, 0], [i / 10, 1, 0]], [[0, i / 10, 0], [1, i / 10, 0]]]) { g.moveTo(...P(a)); g.lineTo(...P(b)); }
    g.stroke();

    /* the two near walls are left open, marked only by their top edge */
    if (this.view > 0.02) { g.strokeStyle = ink(0.22); g.setLineDash([4, 5]); g.beginPath(); g.moveTo(...P([1, 0, H])); g.lineTo(...P([1, 1, H])); g.lineTo(...P([0, 1, H])); g.moveTo(...P([1, 1, H])); g.lineTo(...P([1, 1, 0])); g.stroke(); g.setLineDash([]); }

    for (let q = 0; q < SEGMENTS.length; q++) this.strip(q, leds);
    this.marks();
  }
  /* the near walls stay open, marked by their top edges, and the chosen strip gets an outline */
  glass() {
    const g = this.g, H = this.L.wall, P = (p) => this.at(...p);
    if (!this.L.open && this.view > 0.02) { g.strokeStyle = `rgba(${INK},.22)`; g.lineWidth = 1; g.setLineDash([4, 5]); g.beginPath(); g.moveTo(...P([1, 0, H])); g.lineTo(...P([1, 1, H])); g.lineTo(...P([0, 1, H])); g.moveTo(...P([1, 1, H])); g.lineTo(...P([1, 1, 0])); g.stroke(); g.setLineDash([]); }
    if (this.active >= 0 && !this.fixed) {
      const [a, b] = this.ends(this.active), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / L * 6, (b[0] - a[0]) / L * 6];
      g.globalAlpha = this.show; g.strokeStyle = "#ff4a1c"; g.lineWidth = 1.5; g.beginPath(); for (const k of [1, -1]) { g.moveTo(a[0] + n[0] * k, a[1] + n[1] * k); g.lineTo(b[0] + n[0] * k, b[1] + n[1] * k); } g.stroke(); g.globalAlpha = 1;
    }
  }
  strip(s, leds) {
    const g = this.g, [a, b] = SEGMENTS[s], pts = []; for (let i = a; i < b; i++) pts.push(this.ledPoint(i));
    const [ex, ey] = [pts[0], pts[pts.length - 1]], half = [(ey[0] - ex[0]) / (b - a) / 2, (ey[1] - ex[1]) / (b - a) / 2];
    g.save(); g.lineCap = "butt"; g.globalAlpha = this.show;
    if (s === this.active && !this.fixed) { g.strokeStyle = "#ff4a1c"; g.lineWidth = 11; g.beginPath(); g.moveTo(...ex); g.lineTo(...ey); g.stroke(); }
    g.strokeStyle = "rgba(6,6,8,.96)"; g.lineWidth = 7; g.beginPath(); g.moveTo(...ex); g.lineTo(...ey); g.stroke();
    g.globalCompositeOperation = "lighter";
    for (const [w, k] of [[18, 0.10], [9, 0.22], [3, 1]]) {
      g.lineWidth = w;
      for (let i = a; i < b; i++) { const [x, y] = pts[i - a]; g.strokeStyle = `rgba(${leds[i * 3] | 0},${leds[i * 3 + 1] | 0},${leds[i * 3 + 2] | 0},${k})`; g.beginPath(); g.moveTo(x - half[0], y - half[1]); g.lineTo(x + half[0] * 1.1, y + half[1] * 1.1); g.stroke(); }
    }
    g.restore();
  }
  ends(s) { const [x0, y0, x1, y1] = this.lines[s], z = this.L.z[s]; return [this.at(x0, y0, z), this.at(x1, y1, z)]; }
  marks() {
    const g = this.g; if (this.fixed || this.show < 1) return;
    SEGMENTS.forEach((_, s) => { const on = s === this.active; for (const [x, y] of this.ends(s)) { g.beginPath(); g.rect(x - (on ? 5 : 3.5), y - (on ? 5 : 3.5), on ? 10 : 7, on ? 10 : 7); g.fillStyle = on ? "#ff4a1c" : "#060608"; g.fill(); g.strokeStyle = on || s === this.hover ? "#ff4a1c" : `rgba(${INK},.8)`; g.lineWidth = 1.5; g.stroke(); } });
  }
  /* what is under the pointer: { s, end } where end is 0 or 1 for a handle and −1 for the strip itself */
  pick(px, py, reach = 14) {
    let best = null, d0 = reach;
    SEGMENTS.forEach((_, s) => this.ends(s).forEach(([x, y], end) => { const d = Math.hypot(px - x, py - y); if (d < d0) { d0 = d; best = { s, end }; } }));
    if (best) return best;
    d0 = reach * 0.8;
    SEGMENTS.forEach((_, s) => { const [[ax, ay], [bx, by]] = this.ends(s), l2 = (bx - ax) ** 2 + (by - ay) ** 2, u = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2, 0, 1), d = Math.hypot(px - ax - (bx - ax) * u, py - ay - (by - ay) * u); if (d < d0) { d0 = d; best = { s, end: -1 }; } });
    return best;
  }
  move(s, end, px, py, free) {
    let [x, y] = this.floor(px, py, this.L.z[s]);
    if (!free) this.lines.forEach((l, k) => { if (k !== s) for (const [cx, cy] of [[l[0], l[1]], [l[2], l[3]]]) if (Math.hypot(cx - x, cy - y) < 0.045) { x = cx; y = cy; } });   /* ends snap together, so corners join */
    const l = this.lines[s], ox = l[end ? 0 : 2], oy = l[end ? 1 : 3]; if (Math.hypot(ox - x, oy - y) < 0.08) return;
    l[end * 2] = x; l[end * 2 + 1] = y; this.weigh();
  }
}
