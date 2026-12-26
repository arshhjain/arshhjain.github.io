import * as THREE from "three";
import "./ink.js?v=2612261155";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { measure, predict, curve, handles, resample } from "./f1measure.js?v=2612260040";

/* DWG 003: one 3D world for the whole page, and for the preview behind the home index.
   js/chapters.js owns the scroll and gives one number: 0 Las Vegas beside Monaco, 1 one pass up close, 2 all 28
   circuits, 3 guess against the model, 4 draw a circuit. The camera flies between those five places; nothing is cut.
   Real: outlines and heights (x3), every car's position (F1 timing), every pass, every score. Not real, and labelled
   so: the cars on a drawn circuit. In the preview (js/pv.js) the same world cycles through four circuits on its own. */
const sec = document.getElementById("f1"), $ = (id) => document.getElementById(id);
const pv = window.__pv || null, V = "?v=2612260040";
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const spring = (u) => (u <= 0 ? 0 : 1 - Math.exp(-5.5 * u) * Math.cos(9 * u));
const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

/* lets the page breathe between two pieces of setup */
const rest = () => new Promise((r) => setTimeout(r));
/* writes a style only when it changed */
const css = (e, k, v) => { const c = e.__css || (e.__css = {}); if (c[k] !== v) { c[k] = v; e.style[k] = v; } };

const flat = () => { sec.classList.add("f1w-flat"); if (pv) pv.ready(); dispatchEvent(new Event("resize")); };
const W = await fetch("/f1/world.json" + V).then((r) => r.json()).catch(() => null);
const canvas = $("f1w");
let renderer = null;
try { if (W) renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch (e) { renderer = null; }
if (renderer) start(); else flat();

async function start() {
  if (pv) pv.ms = 2300;
  const PAPER = new THREE.Color("#ebe8de"), INK = new THREE.Color("#17160f"), HOT = new THREE.Color("#ff4a1c");
  const ROAD = new THREE.Color("#2d2b25"), LIGHT = new THREE.Color("#cbc6b6"), DARK = new THREE.Color("#8f8b7d"), WHITE = new THREE.Color("#fffef8"), DIM = new THREE.Color("#8d897b");
  renderer.debug.checkShaderErrors = false;   /* asking for the log makes the page wait for the compiler */
  renderer.setClearColor(PAPER, 1);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 4000);
  scene.fog = new THREE.Fog(PAPER, 300, 900);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc9b6, 2.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(-60, 120, 70); scene.add(sun);
  /* the ground grid: every frame, only the stretch of each line that the camera can see */
  const grid = (() => {
    const R = 900, GAP = 10, Y = -0.15, MOST = 2 * (2 * R / GAP + 1), p = new Float32Array(MOST * 6), g = new THREE.BufferGeometry(), at = new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", at);
    const o = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.1, depthWrite: false }));
    o.frustumCulled = false; scene.add(o);
    const M = new THREE.Matrix4(), F = new THREE.Frustum(), dir = new THREE.Vector3(), fogged = new THREE.Plane();
    /* the part of the polygon on the inner side of a plane; a and b are the plane's x and z on the ground */
    const cut = (poly, a, b, c) => {
      const out = [];
      poly.forEach((q, i) => { const n = poly[(i + 1) % poly.length], d = a * q[0] + b * q[1] + c, e = a * n[0] + b * n[1] + c; if (d >= 0) out.push(q); if (d >= 0 !== e >= 0) { const t = d / (d - e); out.push([q[0] + (n[0] - q[0]) * t, q[1] + (n[1] - q[1]) * t]); } });
      return out;
    };
    o.trim = () => {
      F.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      camera.getWorldDirection(dir); fogged.setFromNormalAndCoplanarPoint(dir.negate(), camera.position); fogged.constant += scene.fog.far;
      let poly = [[-R, -R], [R, -R], [R, R], [-R, R]], n = 0;
      for (const q of [...F.planes, fogged]) poly = cut(poly, q.normal.x, q.normal.z, q.normal.y * Y + q.constant);
      for (const s of poly.length > 2 ? [0, 1] : []) {
        let lo = Infinity, hi = -Infinity; for (const q of poly) { lo = Math.min(lo, q[s]); hi = Math.max(hi, q[s]); }
        for (let v = Math.ceil(lo / GAP) * GAP; v <= hi; v += GAP) {
          let a = Infinity, b = -Infinity;
          for (let i = 0; i < poly.length; i++) { const q = poly[i], w = poly[(i + 1) % poly.length]; if (q[s] === w[s] || (q[s] - v) * (w[s] - v) > 0) continue; const z = q[1 - s] + (w[1 - s] - q[1 - s]) * (v - q[s]) / (w[s] - q[s]); a = Math.min(a, z); b = Math.max(b, z); }
          if (b <= a) continue;
          p[n + s * 2] = p[n + 3 + s * 2] = v; p[n + 2 - s * 2] = a; p[n + 5 - s * 2] = b; p[n + 1] = p[n + 4] = Y; n += 6;
        }
      }
      g.setDrawRange(0, n / 3); at.clearUpdateRanges(); at.addUpdateRange(0, n); at.needsUpdate = true;
    };
    return o;
  })();
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const cA = new THREE.Color(), cB = new THREE.Color();

  /* ---------- a small F1 car, nose towards +z ---------- */
  const carGeo = (() => {
    const g = [], dark = [0.05, 0.05, 0.045], body = [1, 1, 1], box = (w, h, d, x, y, z, c, taper = 1, rise = 0) => {
      const b = new THREE.BoxGeometry(w, h, d).toNonIndexed(), p = b.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * taper); p.setY(i, p.getY(i) * (taper * 0.5 + 0.5) - rise); }
      b.translate(x, y, z); b.computeVertexNormals(); b.deleteAttribute("uv");
      b.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: p.count }, () => c).flat()), 3)); g.push(b);
    };
    box(1.5, 0.16, 3.6, 0, 0.26, -0.25, dark);
    box(0.62, 0.5, 2.5, 0, 0.56, 2.05, body, 0.45, 0.16);
    box(0.78, 0.62, 2.5, 0, 0.62, -0.1, body);
    box(1.75, 0.46, 1.9, 0, 0.5, -0.55, body, 0.92);
    box(0.36, 0.5, 2.2, 0, 1.0, -1.15, body, 1.15, -0.1);
    box(0.5, 0.2, 0.7, 0, 1.0, 0.45, dark);
    box(2.5, 0.1, 0.62, 0, 0.24, 3.35, body); box(0.09, 0.36, 0.7, 1.23, 0.36, 3.35, dark); box(0.09, 0.36, 0.7, -1.23, 0.36, 3.35, dark);
    box(1.7, 0.12, 0.6, 0, 1.36, -2.95, body); box(0.09, 0.95, 0.8, 0.85, 1.05, -2.95, dark); box(0.09, 0.95, 0.8, -0.85, 1.05, -2.95, dark);
    for (const [x, z, w] of [[1.06, 2.05, 0.5], [-1.06, 2.05, 0.5], [1.04, -2.1, 0.62], [-1.04, -2.1, 0.62]]) {
      const c = new THREE.CylinderGeometry(0.52, 0.52, w, 14).toNonIndexed(); c.rotateZ(Math.PI / 2); c.translate(x, 0.52, z); c.deleteAttribute("uv");
      c.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: c.attributes.position.count }, () => dark).flat()), 3)); g.push(c);
    }
    return mergeGeometries(g);
  })();
  /* a real F1 car is about a sixth of the track's width; a quarter keeps it readable and still leaves room to pass */
  const CAR = 1.02 / 2.5, NEAR = CAR * 0.34, MAX = 20, TR = 12;

  /* ---------- the four circuits with telemetry ----------
     Their outlines are stored as the flat isometric drawing this page once used, so they are stood back up first:
     x stays, y was foreshortened by sin 35.26 degrees and heights by cos. */
  const EL = Math.atan(Math.SQRT1_2), SE = Math.sin(EL), CE = Math.cos(EL), BASE = 3.5 / CE + 7;
  const T = W.models.map((m) => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of m.pts) { x0 = Math.min(x0, p[0], p[2]); x1 = Math.max(x1, p[0], p[2]); y0 = Math.min(y0, p[1], p[3]); y1 = Math.max(y1, p[1], p[3]); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return m.pts.map((p) => [p[0] - cx, (p[1] - cy) / SE, p[2] - cx, (p[3] - cy) / SE, p[4] / CE + BASE]);
  });
  const N = T[0].length, SIZE = T.map((t) => 78 / Math.max(...t.map((p) => Math.hypot(p[0], p[1]))));

  /* race data: positions once a second, passes, pit stops */
  const tel = [], wait = [];
  function loadTel(i) {
    return wait[i] || (wait[i] = fetch("/" + W.models[i].src).then((r) => r.json()).then((d) => {
      const n = d.cars[0].p.length; d.lead = new Float64Array(n);
      for (let k = 0; k < n; k++) { let b = -Infinity; for (const c of d.cars) if (c.p[k] !== null) b = Math.max(b, c.p[k] / 1000); d.lead[k] = b; }
      const bins = new Uint8Array(BINS); d.passes.forEach((p) => { bins[Math.floor(p.at * BINS) % BINS]++; });
      d.floors = [...bins].map((c, b) => [b, c]).filter((q) => q[1]);
      return (tel[i] = d);
    }));
  }
  const clockAtLead = (d, v) => { let lo = 0, hi = d.lead.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (d.lead[m] < v) lo = m + 1; else hi = m; } return lo; };
  /* a curve through the once-a-second positions keeps the speed from changing in steps */
  const progAt = (car, t) => {
    const x = Math.max(0, t), k = Math.floor(x), f = x - k, b = car.p[k], c = car.p[k + 1];
    if (b == null) return null;
    if (c == null) return b / 1000;
    const a = car.p[k - 1] ?? 2 * b - c, d = car.p[k + 2] ?? 2 * c - b, m0 = Math.min((c - a) / 2, 3 * (c - b), 3 * Math.max(0, b - a)), m1 = Math.min((d - b) / 2, 3 * (c - b), 3 * Math.max(0, d - c)), f2 = f * f, f3 = f2 * f;
    return ((2 * f3 - 3 * f2 + 1) * b + (f3 - 2 * f2 + f) * Math.max(0, m0) + (3 * f2 - 2 * f3) * c + (f3 - f2) * Math.max(0, m1)) / 1000;
  };
  const cueAt = (d, rate) => {
    let best = d.passes[0], most = -1;
    for (const p of d.passes) { const n = d.passes.filter((o) => o.t >= p.t && o.t < p.t + rate * 5).length; if (n > most && p.t > rate * 6 && p.t + rate * 6 < d.t1) { most = n; best = p; } }
    return Math.max(0, best.t - rate * 6);
  };

  /* ---------- cars and their trails, on any circuit that can say where a point on it is ---------- */
  function Pack(parent, at) {
    const cars = new THREE.InstancedMesh(carGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX);
    const tp = new Float32Array(MAX * TR * 6), tc = new Float32Array(MAX * TR * 8), ti = [];
    for (let c = 0; c < MAX; c++) for (let j = 0; j < TR - 1; j++) { const o = (c * TR + j) * 2; ti.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(tp, 3)); g.setAttribute("color", new THREE.BufferAttribute(tc, 4)); g.setIndex(ti);
    const trails = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    cars.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3).fill(1), 3);
    cars.frustumCulled = trails.frustumCulled = false; parent.add(cars, trails);
    const lat = new Float32Array(MAX);
    /* list: { p progress, side −1…1, f how orange, small } */
    this.lat = lat; this.show = (v) => { cars.visible = trails.visible = v; };
    this.draw = (list, size, dt, trail = 1, tall = 1) => {
      let a = 0, b = 0;
      for (let i = 0; i < MAX; i++) {
        const q = list[i];
        if (!q || size < 0.001) { M4.makeScale(0, 0, 0); cars.setMatrixAt(i, M4); }
        else {
          lat[i] = q.lat !== undefined ? q.lat : lat[i] + (q.side - lat[i]) * (dt ? 1 - Math.exp(-dt * 9) : 1);
          at(q.p, lat[i], P); at(q.p + 0.004, lat[i], A); at(q.p - 0.004, lat[i], B);
          A.sub(B).normalize(); M4.lookAt(A, B.set(0, 0, 0), UP); Q.setFromRotationMatrix(M4);
          S.set(size, size * tall, size); P.y += 0.05; M4.compose(P, Q, S); cars.setMatrixAt(i, M4); cars.setColorAt(i, tint.copy(q.dim ? DIM : WHITE).lerp(HOT, q.f));
        }
        for (let j = 0; j < TR; j++) {
          if (q && trail) { const w = 0.2 * (1 - j / TR), pr = q.p - 0.003 - j * 0.0026; at(pr, lat[i] - w, A); at(pr, lat[i] + w, B); } else { A.set(0, -99, 0); B.copy(A); }
          tp.set([A.x, A.y + 0.12, A.z, B.x, B.y + 0.12, B.z], a); a += 6;
          const c = tint.copy(PAPER).lerp(HOT, q ? q.f : 0), al = q ? (0.4 + 0.55 * q.f) * (1 - j / (TR - 1)) * trail : 0;
          tc.set([c.r, c.g, c.b, al, c.r, c.g, c.b, al], b); b += 8;
        }
      }
      cars.instanceMatrix.needsUpdate = cars.instanceColor.needsUpdate = true;
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    };
  }

  /* ---------- one circuit with its race on it ---------- */
  const BINS = 36, STEP = 5.4;
  function Circuit(first) {
    const G = new THREE.Group(); scene.add(G);
    const shape = T[first].map((p) => p.slice()), quad = N * 3, pos = new Float32Array(quad * 12), col = new Float32Array(quad * 12), idx = [];
    for (let i = 0; i < quad; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setIndex(idx);
    const ep = new Float32Array(N * 24), eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.BufferAttribute(ep, 3));
    const sp = new Float32Array(N * 12), sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    sg.setIndex(Array.from({ length: N }, (_, i) => [i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3]).flat());
    const track = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const edges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.85 }));
    const shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false })); shadow.renderOrder = -1;
    for (const m of [track, edges, shadow]) { m.frustumCulled = false; G.add(m); }
    const at = (prog, lat, out) => {
      const u = (((prog % 1) + 1) % 1) * N, i = Math.floor(u) % N, f = u - Math.floor(u), a = shape[i], b = shape[(i + 1) % N], m = 0.5 + lat * 0.5, L = (s, t) => s + (t - s) * f;
      return out.set(L(a[0], b[0]) * (1 - m) + L(a[2], b[2]) * m, L(a[4], b[4]), L(a[1], b[1]) * (1 - m) + L(a[3], b[3]) * m);
    };
    function build() {
      let v = 0, e = 0, w = 0;
      const put = (x, y, z, c) => { pos[v] = x; pos[v + 1] = y; pos[v + 2] = z; col[v] = c.r; col[v + 1] = c.g; col[v + 2] = c.b; v += 3; };
      const edge = (x, y, z) => { ep[e++] = x; ep[e++] = y; ep[e++] = z; };
      for (let j = 0; j < N; j++) {
        const a = shape[j], b = shape[(j + 1) % N];
        for (const s of [0, 2]) {
          const nx = -(b[s + 1] - a[s + 1]), nz = b[s] - a[s], f = nx / (Math.hypot(nx, nz) || 1) * (s ? -1 : 1);
          cA.copy(DARK).lerp(LIGHT, 0.5 + 0.5 * f); cB.copy(cA).lerp(PAPER, 0.45);
          put(a[s], a[4], a[s + 1], cA); put(b[s], b[4], b[s + 1], cA); put(b[s], 0, b[s + 1], cB); put(a[s], 0, a[s + 1], cB);
          edge(a[s], a[4] + 0.06, a[s + 1]); edge(b[s], b[4] + 0.06, b[s + 1]); edge(a[s], 0, a[s + 1]); edge(b[s], 0, b[s + 1]);
        }
        cA.copy(ROAD);
        put(a[0], a[4], a[1], cA); put(b[0], b[4], b[1], cA); put(b[2], b[4], b[3], cA); put(a[2], a[4], a[3], cA);
        sp.set([a[0] + 10, -0.1, a[1] + 5, b[0] + 10, -0.1, b[1] + 5, b[2] + 10, -0.1, b[3] + 5, a[2] + 10, -0.1, a[3] + 5], w); w += 12;
      }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = eg.attributes.position.needsUpdate = sg.attributes.position.needsUpdate = true;
    }
    build();

    const pack = new Pack(G, at);
    const fg = new THREE.BoxGeometry(4.4, 1, 4.4); fg.translate(0, 0.5, 0);
    const floors = new THREE.InstancedMesh(fg, new THREE.MeshLambertMaterial({ color: new THREE.Color("#ff5526"), emissive: HOT, emissiveIntensity: 0.3 }), 64);
    const lg = new THREE.BufferGeometry(), lp = new Float32Array(64 * 72); lg.setAttribute("position", new THREE.BufferAttribute(lp, 3));
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: INK })); floors.frustumCulled = lines.frustumCulled = false; G.add(floors, lines);

    /* pit lane beside the start line, for the fake pass */
    const pitM = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })), pitE = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: INK }));
    pitM.visible = pitE.visible = false; pitM.frustumCulled = pitE.frustumCulled = false; G.add(pitM, pitE);

    const me = { G, at, pack, d: null, cur: first, prev: first, morph: 1, since: 0, clk: 0, rate: 8, list: [], bump: {} };
    me.setTrack = (i) => { if (i === me.cur) return; me.prev = me.cur; me.cur = i; me.morph = 0; me.since = 0; me.clk = 0; loadTel(i); };
    me.pitLane = (from, to, side) => {
      const n = 60, p = [], c = [], e = [], q = [[0, 0, 0], [0, 0, 0]].map((r) => new THREE.Vector3(...r));
      const row = (k) => { const u = from + (to - from) * k / n, s = sm(0, 0.14, k / n) * (1 - sm(0.86, 1, k / n)); at(u, side * mix(0.2, 1.35, s), q[0]); at(u, side * mix(0.9, 2.9, s), q[1]); return [q[0].clone(), q[1].clone()]; };
      const quad = (a, b, f, g, col1, col2) => { for (const [v, k] of [[a, col1], [b, col1], [f, col2], [a, col1], [f, col2], [g, col2]]) { p.push(v.x, v.y, v.z); c.push(k.r, k.g, k.b); } };
      const pave = new THREE.Color("#5b574b"), foot = LIGHT.clone().lerp(PAPER, 0.45), down = (v) => new THREE.Vector3(v.x, 0, v.z);
      for (let k = 0; k < n; k++) {
        const [a, b] = row(k), [f, g] = row(k + 1); for (const v of [a, b, f, g]) v.y -= 0.06;
        quad(a, f, g, b, pave, pave); quad(b, g, down(g), down(b), LIGHT, foot); quad(a, f, down(f), down(a), LIGHT, foot);
        for (const [s, t] of [[a, f], [b, g], [down(b), down(g)]]) e.push(s.x, s.y + 0.08, s.z, t.x, t.y + 0.08, t.z);
      }
      pitM.geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); pitM.geometry.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); pitE.geometry.setAttribute("position", new THREE.Float32BufferAttribute(e, 3));
    };
    me.showPit = (v) => { pitM.visible = pitE.visible = v; };
    /* where every car is at race time clk. Everyone keeps to one line; two that come together each move to their own
       side of it, so a pass is pull out, draw level, tuck back in */
    me.place = (clk, close) => {
      const d = tel[me.cur]; me.d = d; if (!d) return [];
      const len = 6.9 * (close ? NEAR : CAR) / me.round, list = [];
      for (const c of d.cars) { const p = progAt(c, clk); if (p !== null) list.push({ c, p, f: 0, side: 0, pass: null, pit: c.pit.find(([a, b]) => clk >= a && clk <= b) || null }); }
      list.length = Math.min(list.length, MAX);
      list.forEach((q, i) => {
        list.forEach((o, j) => { if (i === j || q.pit || o.pit) return; let g = Math.abs(o.p - q.p) % 1; g = Math.min(g, 1 - g); q.side += (q.c.code < o.c.code ? 1 : -1) * 0.42 * (1 - sm(len, 2.3 * len, g)); });
        q.side = clamp(q.side, -0.68, 0.68);
        if (!close) for (const p of d.passes) if (p.g === q.c.code) { const w = (clk - p.t) / me.rate, f = sm(-1.6, -0.7, w) * (1 - sm(1.4, 2.3, w)); if (f > q.f) { q.f = f; q.pass = p; } }
      });
      return list;
    };
    me.advance = (dt) => {
      const d = tel[me.cur]; if (!d) return;
      const before = me.clk; me.clk += dt * me.rate; if (me.clk > d.t1 - 2) me.clk = clockAtLead(d, 0);
      for (const p of d.passes) if (p.t > before && p.t <= me.clk) me.bump[Math.floor(p.at * BINS) % BINS] = 1;
    };
    me.round = 1;
    me.shape = (dt) => {   /* runs only while one circuit is turning into another */
      me.since += dt;
      if (me.morph >= 1 && me.round > 1) return 1;
      me.morph = Math.min(1, me.morph + dt / 1.1);
      const u = me.morph, e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      for (let j = 0; j < N; j++) for (let q = 0; q < 5; q++) shape[j][q] = mix(T[me.prev][j][q], T[me.cur][j][q], e);
      build();
      me.round = 0; for (let j = 0; j < N; j++) { const a = shape[j], b = shape[(j + 1) % N]; me.round += Math.hypot(b[0] - a[0], b[1] - a[1]); }
      G.scale.setScalar(me.size = mix(SIZE[me.prev], SIZE[me.cur], e));
      return e;
    };
    me.size = SIZE[first]; me.toWorld = (v) => { G.updateMatrix(); return v.applyMatrix4(G.matrix); };
    /* columns: one floor per pass */
    me.columns = (dt, amount, slim, hide) => {
      const d = tel[me.cur]; let n = 0, fp = 0;
      if (d && me.morph >= 1 && amount > 0.01) for (const [b, c] of d.floors) {
        const u = (b + 0.5) / BINS, s0 = me.since - 0.9 - u * 1.1; me.bump[b] = Math.max(0, (me.bump[b] || 0) - dt * 1.6);
        at(u, 1.6 + 1.3 * slim, A); const clear = hide ? hide(A) : 1;
        for (let f = 0; f < c && n < 64; f++, n++) {
          const g = clear * amount * (reduce ? 1 : spring((s0 - f * 0.11) / 0.9)), y0 = A.y - 0.4 + f * STEP * slim + Math.sin(me.bump[b] * Math.PI) * f * 0.5, h = Math.max(1e-4, STEP * slim * 0.93 * g), r = 2.2 * slim * Math.min(1, g * 1.4);
          S.set(Math.max(1e-4, r / 2.2), h, Math.max(1e-4, r / 2.2)); B.set(A.x, y0, A.z); M4.compose(B, Q.identity(), S); floors.setMatrixAt(n, M4);
          const x0 = A.x - r, x1 = A.x + r, z0 = A.z - r, z1 = A.z + r, y1 = y0 + h;
          lp.set([x0, y0, z0, x1, y0, z0, x1, y0, z0, x1, y0, z1, x1, y0, z1, x0, y0, z1, x0, y0, z1, x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y1, z0, x1, y1, z1, x1, y1, z1, x0, y1, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0, x0, y1, z0, x1, y0, z0, x1, y1, z0, x1, y0, z1, x1, y1, z1, x0, y0, z1, x0, y1, z1], fp); fp += 72;
        }
      }
      floors.count = n; floors.instanceMatrix.needsUpdate = true; lg.setDrawRange(0, n * 24); lg.attributes.position.needsUpdate = true; floors.visible = lines.visible = n > 0;
    };
    return me;
  }

  /* ---------- a circuit as a solid of height 1, stretched to its score ---------- */
  function solid(pts, hw, hot, into) {
    const n = pts.length, s = into && into.n === n ? into : { n, g: new THREE.BufferGeometry(), l: new THREE.BufferGeometry() };
    if (s !== into) { s.p = new Float32Array(n * 54); s.c = new Float32Array(n * 54); s.e = new Float32Array(n * 24); s.g.setAttribute("position", new THREE.BufferAttribute(s.p, 3)); s.g.setAttribute("color", new THREE.BufferAttribute(s.c, 3)); s.l.setAttribute("position", new THREE.BufferAttribute(s.e, 3)); }
    const { p, c, e } = s, side = pts.map((q, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z) || 1; return [q[0] - z / l * hw, q[1] + x / l * hw, q[0] + z / l * hw, q[1] - x / l * hw]; });
    let v = 0, w = 0;
    const put = (x, y, z, k) => { p[v] = x; p[v + 1] = y; p[v + 2] = z; c[v] = k.r; c[v + 1] = k.g; c[v + 2] = k.b; v += 3; }, edge = (x, y, z) => { e[w] = x; e[w + 1] = y; e[w + 2] = z; w += 3; };
    for (let i = 0; i < n; i++) {
      const a = side[i], b = side[(i + 1) % n];
      for (const q of [0, 2]) {
        const nx = -(b[q + 1] - a[q + 1]), nz = b[q] - a[q], f = nx / (Math.hypot(nx, nz) || 1) * (q ? -1 : 1);
        cA.copy(DARK).lerp(LIGHT, 0.5 + 0.5 * f); cB.copy(cA).lerp(PAPER, 0.35);
        put(a[q], 1, a[q + 1], cA); put(b[q], 1, b[q + 1], cA); put(b[q], 0, b[q + 1], cB); put(a[q], 1, a[q + 1], cA); put(b[q], 0, b[q + 1], cB); put(a[q], 0, a[q + 1], cB);
        edge(a[q], 1, a[q + 1]); edge(b[q], 1, b[q + 1]); edge(a[q], 0, a[q + 1]); edge(b[q], 0, b[q + 1]);
      }
      cA.copy(ROAD); if (hot) cA.lerp(HOT, hot(i / n));
      put(a[0], 1, a[1], cA); put(b[0], 1, b[1], cA); put(b[2], 1, b[3], cA); put(a[0], 1, a[1], cA); put(b[2], 1, b[3], cA); put(a[2], 1, a[3], cA);
    }
    s.g.attributes.position.needsUpdate = s.g.attributes.color.needsUpdate = s.l.attributes.position.needsUpdate = true;
    return s;
  }
  const centred = (pts, r) => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = Math.max(...pts.map((q) => Math.hypot(q[0] - cx, q[1] - cy))); return pts.map((q) => [(q[0] - cx) / m * r, (q[1] - cy) / m * r]);
  };
  const trackMat = () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), lineMat = (c, o) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o });

  /* ---------- a tag pinned to a place in the world ---------- */
  const layer = $("f1wTags");
  const tag = (cls, html) => { const e = document.createElement("span"); e.className = "f1w-tag " + (cls || ""); if (html) e.innerHTML = html; layer.appendChild(e); return e; };

  /* ---------- all 28 ---------- */
  const CELL = 18, HIGH = 26, BIG = 3.9;
  const city = [];
  for (const c of W.circuits) {
    if (city.length % 4 === 0) await rest();
    const s = solid(centred(resample(c.pts, 150).o, CELL), 0.85), o = new THREE.Group();
    const mesh = new THREE.Mesh(s.g, trackMat()), line = new THREE.LineSegments(s.l, lineMat(INK, 0.55)); o.add(mesh, line); o.visible = false; scene.add(o);
    city.push({ c, o, mesh, line, h: 0, x: 0, z: 0, hot: 0 });
  }
  const ghost = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(HOT, 0.95)); ghost.material.depthTest = false; ghost.renderOrder = 5; const nG = tag("hot", "The model's guess"); ghost.visible = false; scene.add(ghost);
  function plan() {
    const cols = phone ? 4 : 7, rows = 28 / cols, gx = phone ? 40 : 43, gz = phone ? 42 : 46;
    city.forEach((q, i) => { q.x = (i % cols - (cols - 1) / 2) * gx; q.z = (Math.floor(i / cols) - (rows - 1) / 2) * gz; });
  }

  /* a tag's size is read once, and again after its words or the window change */
  const tags = [], sizeOf = (e) => { if (!e.w) { if (!tags.includes(e)) tags.push(e); e.w = e.offsetWidth; e.h = e.offsetHeight; } return e; };
  const word = (e, text) => { if (e.__text !== text) { e.__text = text; e.textContent = text; e.w = 0; } };
  function pin(e, v, o, dy = 0) {
    if (o > 0.01) {
      P.copy(v).project(camera); const { w, h } = sizeOf(e), x = clamp((P.x * 0.5 + 0.5) * vw, w / 2 + 8, vw - w / 2 - 8), y = Math.max((-P.y * 0.5 + 0.5) * vh + dy, h + (vh < 500 ? 64 : phone ? (vh > 740 && at === 0 ? 146 : 108) : 122));
      css(e, "transform", `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`);
    }
    css(e, "opacity", o.toFixed(3)); css(e, "visibility", o > 0.01 ? "visible" : "hidden");
  }

  /* ---------- 0 · Las Vegas beside Monaco ---------- */
  await rest();
  const vegas = Circuit(3); await rest();
  const monaco = Circuit(0); await rest();
  const tA = tag("big", `<b>72</b>passes<em> · </em><u>Las Vegas 2023</u>`), tB = tag("big low", `<b>5</b>passes<em> · </em><u>Monaco 2024</u>`);
  Promise.all([loadTel(3), loadTel(0)]).then(() => { if (pv) { loadTel(2); loadTel(1); } });

  /* ---------- 1 · one pass, up close. Both moments are from the same race ---------- */
  const CLIPS = [
    { t: 1104.3, a: "OCO", b: "ALB", from: -5.5, to: 3.6, rate: 1.25, names: ["Ocon", "Albon"], say: ["Lap 24. Ocon is closing on Albon.", "Counted. Ocon went by on the track."] },
    { t: 312.4, a: "PER", b: "VER", from: -5.5, to: 0.75, rate: 1.25, names: ["Pérez", "Verstappen, in the pits"], say: ["Lap 17. Verstappen is in the pits.", "Not counted. Pérez just drove by."] }
  ];
  /* scrolling through chapter 1 drives the real pass; the buttons play either clip in real time */
  let clip = 0, clipT = CLIPS[0].from, byHand = false, said = "", fade = 1, duo = null;
  const nA = tag("stem"), nB = tag("stem under");
  /* timing gives a position about every 6 m, so the gap between the two cars is smoothed over a second or so */
  const gapAt = (d, c, clk) => {
    const a = d.cars.find((q) => q.code === c.a), b = d.cars.find((q) => q.code === c.b); let s = 0, n = 0;
    for (let u = -2.5; u <= 2.5; u += 0.25) { const p = progAt(a, clk + u), q = progAt(b, clk + u); if (p === null || q === null) continue; const w = Math.exp(-u * u / 1.3); s += w * (p - q); n += w; }
    return n ? s / n : 0;
  };
  const clipBtns = [...document.querySelectorAll("[data-clip]")], verdict = $("f1wVerdict"), stamp = $("f1wStamp");
  function setClip(i) { pressed = true; clip = i; clipT = CLIPS[i].from; fade = 0; said = ""; clipBtns.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i))); }
  clipBtns.forEach((b, i) => b.addEventListener("click", () => { byHand = true; setClip(i); }));
  $("f1wReplay").addEventListener("click", () => { byHand = true; setClip(clip); });
  const heading = new THREE.Vector3(), eye = new THREE.Vector3(), REST = 2.4;
  let clipAz = 0;
  const middle = (a, b) => (clip ? b.p + clamp(a.p - b.p, -0.012, 0.012) * 0.5 : (a.p + b.p) / 2);
  function runClip(dt, x) {
    const d = tel[3], c = CLIPS[clip]; if (!d) return null;
    if (byHand) { fade = reduce ? 1 : Math.min(1, fade + dt * 2.5); clipT = reduce ? REST : Math.min(clipT + dt * c.rate, clip ? c.to : REST); }
    else { fade = 1; clipT = x < 1 ? mix(c.from, REST, clamp((x - 0.35) / 0.65, 0, 1)) : mix(REST, c.to, clamp((x - 1) / 0.5, 0, 1)); }
    const clk = c.t + clipT, list = vegas.place(clk, true);
    for (const q of list) {
      if (q.pit) { const [a, b] = q.pit, s = sm(a, a + 3, clk) * (1 - sm(b - 3, b, clk)); q.lat = PIT * 2.1 * s; }
      q.dim = q.c.code !== c.a && q.c.code !== c.b;
    }
    const a = list.find((q) => q.c.code === c.a), b = list.find((q) => q.c.code === c.b);
    if (!a || !b) return null;
    if (!clip) {   /* pull out of the tow, go by, tuck back in */
      const out = sm(-2.9, -1.3, clipT) * (1 - sm(1.9, 3.3, clipT)); a.p = b.p + gapAt(d, c, clk); a.f = 1; a.lat = mix(-0.12, 0.42, out); b.lat = mix(-0.12, -0.2, out);
    }
    const mid = middle(a, b); vegas.at(mid, clip ? PIT * 0.8 : 0, eye);
    if (c.az === undefined) { vegas.at(mid + 0.01, 0, A); vegas.at(mid - 0.01, 0, B); heading.copy(A.sub(B)); c.az = Math.atan2(heading.x, heading.z) + (clip ? PITAZ : 2.45); }
    clipAz = c.az; vegas.toWorld(eye);
    const done = clipT > 0.15, key = clip + "" + done;
    if (said !== key) { said = key; verdict.textContent = c.say[done ? 1 : 0]; stamp.textContent = done ? (clip ? "Not a pass" : "Pass +1") : "…"; stamp.className = "f1w-stamp" + (done ? (clip ? " no" : " yes") : ""); }
    return { a, b, list };
  }
  let PIT = 1, PITAZ = 2.4;
  loadTel(3).then(() => {
    /* the pit lane goes on the inside of the start line */
    vegas.shape(1); vegas.at(0, 1, A); vegas.at(0, -1, B); PIT = Math.hypot(A.x, A.z) < Math.hypot(B.x, B.z) ? 1 : -1;
    vegas.pitLane(-0.045, 0.045, PIT);
  });
  const duel = new Pack(vegas.G, vegas.at);
  /* on the way to the skyline Las Vegas itself turns into the first of the 28: same outline, turned 32 degrees */
  const HOME = (() => {
    const c = Math.cos(Math.PI * 32 / 180), s = Math.sin(Math.PI * 32 / 180), q = T[3].map((p) => { const x = (p[0] + p[2]) / 2, z = (p[1] + p[3]) / 2; return [x * c - z * s, x * s + z * c]; });
    const xs = q.map((p) => p[0]), zs = q.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, k = CELL / Math.max(...q.map((p) => Math.hypot(p[0] - cx, p[1] - cz)));
    return { turn: -Math.PI * 32 / 180, k, x: -cx * k, z: -cz * k, y: city[0].c.score * HIGH / (T[3].reduce((n, p) => n + p[4], 0) / N) };
  })();

  /* ---------- 2 · the skyline, and the ranking bar under it ---------- */
  const bars = $("f1wBars"), info = { name: $("f1wName"), rank: $("f1wRank"), facts: $("f1wFacts") };
  const top = W.circuits[0].score;
  W.circuits.forEach((c) => { const i = document.createElement("i"); i.style.setProperty("--v", (c.score / top).toFixed(3)); bars.appendChild(i); });
  let picked = 3, since = 0; const nP = tag("name"), seen = new Set();   /* seen: ranks the visitor has had time to read */
  const noteSeen = () => { seen.add(W.circuits[picked].id); };
  let deck = null;
  function choose(i) {
    if (performance.now() - since > 600) noteSeen();
    since = performance.now(); picked = clamp(i, 0, 27); const c = W.circuits[picked];
    [...bars.children].forEach((b, k) => b.classList.toggle("on", k === picked));
    info.name.textContent = c.name; info.rank.textContent = `${nth(c.rank)} of 28 · ${c.score.toFixed(1)}× the passing of a typical race`;
    info.facts.innerHTML = `<span><b>${c.km.toFixed(1)} km</b>lap</span><span><b>${c.straight} m</b>longest near-straight</span><span><b>${c.bends}</b>measured bends</span><span><b>${c.n}</b>races${c.n < 3 ? " only, so a rough score" : " counted"}</span>`;
    bars.setAttribute("aria-valuenow", picked + 1); bars.setAttribute("aria-valuetext", `${c.name}, ${nth(c.rank)}, ${c.score.toFixed(1)} times a typical race`);
    word(nP, c.name); if (deck) deck();
  }
  choose(3);
  const barAt = (e) => { const r = bars.getBoundingClientRect(); choose(Math.floor((e.clientX - r.left) / r.width * 28)); };
  bars.addEventListener("pointerdown", (e) => { bars.setPointerCapture(e.pointerId); barAt(e); });
  bars.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons) barAt(e); });
  bars.addEventListener("keydown", (e) => { const k = { ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1 }[e.key]; if (k) { e.preventDefault(); choose(picked + k); } else if (e.key === "Home") { e.preventDefault(); choose(0); } else if (e.key === "End") { e.preventDefault(); choose(27); } });

  /* ---------- 3 · guess against the model ---------- */
  const ORDER3 = ["baku", "interlagos", "monaco", "monza", "singapore", "melbourne", "spa", "hungaroring", "suzuka", "bahrain", "imola", "jeddah", "zandvoort", "mexico-city", "miami", "silverstone"];
  const g = { i: 0, open: false, you: 0, model: 0, t: 0 }, slider = $("f1wGuess"), lock = $("f1wLock"), marks = $("f1wMarks"), says = $("f1wSays"), tally = $("f1wTally"), ask = $("f1wAsk"), nQ = tag("name");
  const OFF = Math.round(W.circuits.reduce((s, c) => s + Math.abs(c.prank - c.rank), 0) / 28);
  const quiz = () => city.find((q) => q.c.id === ORDER3[g.i % ORDER3.length]);
  const spot = (r) => ((r - 1) / 27 * 100).toFixed(2) + "%";
  const spoiled = () => { const id = ORDER3[g.i % ORDER3.length]; return seen.has(id) || id === W.circuits[picked].id; };
  function deal() {
    /* never ask about a circuit whose rank the skyline has just given away */
    for (let n = 0; n < ORDER3.length && spoiled(); n++) g.i++;
    const c = quiz().c; word(nQ, c.name); g.open = false; g.t = 0; slider.disabled = false; slider.value = 14; lock.textContent = "Lock it in"; moveGuess();
    ask.textContent = c.name; $("f1wAskFacts").textContent = `${c.km.toFixed(1)} km · ${c.straight} m longest near-straight, measured strictly · ${c.bends} measured bends · ${c.street ? "street" : "permanent"} circuit`;
    says.textContent = `Where does it rank for passing? The model has never seen this one's results, and is usually about ${OFF} places out.`;
    marks.querySelectorAll("i:not(.you)").forEach((e) => e.remove());
    /* only the top edge of the block: its height is the guess */
    const all = quiz().line.geometry.attributes.position.array, top = [];
    for (let i = 0; i < all.length; i += 6) if (all[i + 1] > 0.5 && all[i + 4] > 0.5) for (let j = 0; j < 6; j++) top.push(all[i + j]);
    ghost.geometry.dispose(); ghost.geometry = new THREE.BufferGeometry(); ghost.geometry.setAttribute("position", new THREE.Float32BufferAttribute(top, 3));
  }
  function moveGuess() { const y = marks.querySelector(".you"); y.style.left = spot(+slider.value); y.style.setProperty("--s", spot(+slider.value)); y.firstElementChild.textContent = `You ${nth(+slider.value)}`; slider.setAttribute("aria-valuetext", nth(+slider.value) + " of 28"); }
  slider.addEventListener("input", moveGuess);
  lock.addEventListener("click", () => {
    if (g.open) { g.i++; deal(); return; }
    const c = quiz().c, mine = +slider.value, a = Math.abs(mine - c.rank), b = Math.abs(c.prank - c.rank);
    g.open = true; g.t = 0; slider.disabled = true; lock.textContent = "Next circuit";
    if (a < b) g.you++; else if (b < a) g.model++;
    marks.insertAdjacentHTML("beforeend", `<i class="model" style="left:${spot(c.prank)};--s:${spot(c.prank)}"><span>Model ${nth(c.prank)}</span></i><i class="real" style="left:${spot(c.rank)};--s:${spot(c.rank)}"><span>Really ${nth(c.rank)}</span></i>`);
    says.textContent = `${c.name} is really ${nth(c.rank)}. ${a < b ? "You were closer." : b < a ? "The model was closer." : "Dead heat."} ${b >= 12 ? "This is one of its worst misses: something other than layout is at work." : b <= 2 && b <= a ? "It got there from the layout alone." : ""}`;
    tally.textContent = `You ${g.you} · Model ${g.model}`;
  });
  deal(); deck = () => { if (!g.open && spoiled()) deal(); };

  /* ---------- 4 · draw one ---------- */
  const D = { G: new THREE.Group(), c: [], pts: null, mpu: 1, m: null, r: null, h: 0, hot: -1, sel: -1, spd: null, u: 1, s: null, old: null, of: "" };
  scene.add(D.G); D.mesh = new THREE.Mesh(new THREE.BufferGeometry(), trackMat()); D.line = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(INK, 0.85)); D.mesh.frustumCulled = D.line.frustumCulled = false; D.G.add(D.mesh, D.line);
  const HW = 2.1, TALL = 30, knobs = $("f1wKnobs"), street = $("f1wStreet");
  const dAt = (prog, lat, out) => {
    const n = D.pts.length, u = (((prog % 1) + 1) % 1) * n, i = Math.floor(u) % n, f = u - Math.floor(u), a = D.pts[i], b = D.pts[(i + 1) % n], x = b[0] - a[0], z = b[1] - a[1], l = Math.hypot(x, z) || 1;
    return out.set(a[0] + x * f - z / l * lat * HW, D.h, a[1] + z * f + x / l * lat * HW);
  };
  const dPack = new Pack(D.G, dAt), nD = tag("hot stem", "Drag me");
  let dirty = false;
  function template(id) {
    if (id === "oval") { D.c = Array.from({ length: 10 }, (_, i) => { const a = i / 10 * 2 * Math.PI; return [Math.cos(a) * 66, Math.sin(a) * 34]; }); D.mpu = 3600 / resample(curve(D.c), 100).T; street.checked = false; }
    else { const c = W.circuits.find((q) => q.id === id), o = centred(c.pts, 66); D.c = handles(o, !phone && Math.min(vw, vh) >= 600 ? 24 : id === "monaco" ? 14 : 18); D.mpu = c.km * 1000 / resample(curve(D.c), 400).T; street.checked = !!c.street; }
    D.sel = -1; D.raw = id !== "oval"; knobsFor(); redraw();
    document.querySelectorAll("[data-start]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.start === id)));
  }
  /* every edit can be taken back */
  const past = [], undo = $("f1wUndo");
  const keep = () => { past.push({ c: D.c.map((q) => q.slice()), mpu: D.mpu, s: street.checked }); if (past.length > 60) past.shift(); undo.disabled = false; };
  const edited = () => { D.raw = false; sec.classList.add("f1w-drawn"); document.querySelectorAll("[data-start]").forEach((b) => b.setAttribute("aria-pressed", "false")); };
  undo.addEventListener("click", () => { const h = past.pop(); if (!h) return; D.c = h.c; D.mpu = h.mpu; street.checked = h.s; D.sel = -1; edited(); undo.disabled = !past.length; knobsFor(); redraw(); });
  function knobsFor() {
    while (knobs.children.length > D.c.length) knobs.lastChild.remove();
    while (knobs.children.length < D.c.length) { const b = document.createElement("button"); b.type = "button"; b.className = "f1w-knob"; knobs.appendChild(b); }
    [...knobs.children].forEach((b, i) => { b.setAttribute("aria-label", `Track point ${i + 1} of ${D.c.length}. Arrow keys move it, Page Up and Page Down switch points, Delete removes it.`); b.tabIndex = i === Math.max(0, D.sel) ? 0 : -1; b.classList.toggle("on", i === D.sel); });
  }
  const BITS = [["Lap length", 0], ["Longest near-straight", 1], ["Bends per km", 2], ["Street circuit", 3]], why = $("f1wWhy");
  why.innerHTML = BITS.map(([n]) => `<li><span>${n}</span><em></em><u><i></i></u></li>`).join("");
  function redraw() {
    const line = curve(D.c), r = resample(line, 300), km = r.T * D.mpu / 1000;
    D.pts = r.o; D.m = measure(line, Math.max(1, km)); D.r = predict(W.model, D.m, street.checked);
    D.old = null; form(D.u);
    /* the cars brake for bends: speed from curvature, then a pass each way for braking and acceleration */
    const n = D.m.curve.length, v = D.m.curve.map((k) => Math.min(88, Math.sqrt(32 / Math.max(1e-4, Math.abs(k)))));
    for (let t = 0; t < 2; t++) { for (let i = 0; i < n; i++) v[(i + 1) % n] = Math.min(v[(i + 1) % n], Math.sqrt(v[i] ** 2 + 2 * 9 * 10)); for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * 38 * 10)); }
    const time = [0]; v.forEach((q, i) => time.push(time[i] + 10 / Math.max(8, q))); D.spd = time;
    readout();
  }
  /* u: 0 is the circuit from the question, 1 is the drawing. Same number of points, matched up where they lie closest */
  function form(u) {
    D.u = u;
    if (u < 1 && (!D.old || D.of !== quiz().c.id)) {
      const n = D.pts.length, q = resample(centred(quiz().c.pts, CELL * BIG), n).o; let best = Infinity;
      for (const r of [q, q.slice().reverse()]) for (let o = 0; o < n; o += 5) { let d = 0; for (let i = 0; i < n; i += 10) { const a = r[(i + o) % n], b = D.pts[i]; d += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; } if (d < best) { best = d; D.old = D.pts.map((_, i) => r[(i + o) % n]); } }
      D.of = quiz().c.id;
    }
    const pts = u < 1 ? D.pts.map((p, i) => [mix(D.old[i][0], p[0], u), mix(D.old[i][1], p[1], u)]) : D.pts, on = (v) => (((v - D.m.from + 1) % 1) < D.m.span ? sm(0.6, 1, u) : 0);
    const s = solid(pts, mix(0.85 * BIG, HW, u), on, D.s); if (s !== D.s) { D.s = s; D.mesh.geometry.dispose(); D.line.geometry.dispose(); D.mesh.geometry = s.g; D.line.geometry = s.l; }
    D.line.material.opacity = mix(0.55, 0.85, u);
  }
  const SPA = W.circuits.find((c) => c.id === "spa");
  const crosses = (p) => {
    const n = p.length, turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (!i && j === n - 1) continue; const a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n]; if (turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b)) return true; }
    return false;
  };
  function readout() {
    const { score, parts, held } = D.r, rank = W.circuits.filter((c) => c.score > score).length, up = W.circuits[rank - 1], down = W.circuits[rank];
    const lo = Math.max(0, score - W.model.q80), hi = score + W.model.q80;
    $("f1wScore").textContent = score.toFixed(2) + "×";
    const beats = score > SPA.score;
    $("f1wPlace").textContent = "the passing of a typical race. " + (!up ? "Would beat every real circuit." : !down ? "Would rank last, behind Monaco." : `Would rank ${nth(rank + 1)}, just behind ${up.name}.`) + (beats ? " That beats Spa." : "");
    sec.classList.toggle("f1w-won", beats); clearTimeout(D.tell); if (at === 4) D.tell = setTimeout(() => { $("f1wLive").textContent = $("f1wScore").textContent + " " + $("f1wPlace").textContent; }, 700);
    $("f1wRange").textContent = `Could be ${lo.toFixed(1)}× to ${hi.toFixed(1)}×. Four in five real circuits land within that margin.`;
    const vals = [D.m.km.toFixed(1) + " km", D.m.straight + " m", (D.m.bends / D.m.km).toFixed(1), street.checked ? "yes" : "no"];
    [...why.children].forEach((li, i) => { const p = parts[i], b = li.querySelector("i"); li.querySelector("em").textContent = vals[i]; b.style.width = Math.min(50, Math.abs(p) / 0.45 * 50) + "%"; b.style[p < 0 ? "right" : "left"] = "50%"; b.style[p < 0 ? "left" : "right"] = "auto"; b.className = p < 0 ? "neg" : ""; });
    const lab = { 0: "lap length", 1: "longest near-straight", 2: "number of bends" }; $("f1wHeld").textContent = crosses(resample(D.pts, 110).o) ? "The track crosses itself. Of the 28, only Suzuka does that." : held.length ? `The ${held.map((i) => lab[i]).join(", ").replace(/, ([^,]*)$/, " and $1")} ${held.length > 1 ? "are" : "is"} beyond all 28 circuits, so the score stops moving there.` : D.raw ? `Simplified to ${D.c.length} dots, so its numbers differ a little from the real circuit's.` : "";
    const scale = $("f1wScale"); scale.style.setProperty("--at", clamp(score / 2.6, 0, 1)); scale.style.setProperty("--lo", clamp(lo / 2.6, 0, 1)); scale.style.setProperty("--hi", clamp(hi / 2.6, 0, 1));
  }
  $("f1wScale").insertAdjacentHTML("afterbegin", W.circuits.map((c) => `<s style="left:${(c.score / 2.6 * 100).toFixed(1)}%"></s>`).join(""));
  document.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => { keep(); template(b.dataset.start); }));
  street.addEventListener("change", () => { street.checked = !street.checked; keep(); street.checked = !street.checked; edited(); redraw(); });
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(UP.clone(), 0), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const ground = (e) => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(ndc, camera); plane.constant = -grab.h; return ray.ray.intersectPlane(plane, hit); };
  const grab = { i: -1, h: 0, dx: 0, dz: 0 };
  const move = (i, x, z) => { const l = Math.hypot(x, z), k = l > 96 ? 96 / l : 1; D.c[i] = [x * k, z * k]; dirty = true; };
  const drop = (i) => { if (i < 0 || D.c.length <= 5) return; keep(); edited(); D.c.splice(i, 1); D.sel = -1; knobsFor(); redraw(); };
  knobs.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".f1w-knob") || e.button) return;
    /* where touch areas overlap, the nearest dot wins, not the one on top */
    let i = 0, best = 1e9; [...knobs.children].forEach((k, n) => { const r = k.getBoundingClientRect(), l = Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY); if (l < best) { best = l; i = n; } });
    const b = knobs.children[i]; e.preventDefault(); b.focus({ preventScroll: true }); keep(); edited(); grab.i = i; grab.h = D.h; D.sel = i; knobsFor(); b.setPointerCapture(e.pointerId);
    if (ground(e)) { grab.dx = D.c[i][0] - hit.x; grab.dz = D.c[i][1] - hit.z; }
  });
  knobs.addEventListener("pointermove", (e) => { if (grab.i >= 0 && ground(e)) move(grab.i, hit.x + grab.dx, hit.z + grab.dz); });
  for (const n of ["pointerup", "pointercancel"]) knobs.addEventListener(n, () => { grab.i = -1; });
  knobs.addEventListener("dblclick", (e) => { const b = e.target.closest(".f1w-knob"); if (b) drop([...knobs.children].indexOf(b)); });
  knobs.addEventListener("focusin", (e) => { D.sel = [...knobs.children].indexOf(e.target); [...knobs.children].forEach((b, i) => { b.classList.toggle("on", i === D.sel); b.tabIndex = i === D.sel ? 0 : -1; }); $("f1wDrop").disabled = D.c.length <= 5; });
  knobs.addEventListener("keydown", (e) => {
    const i = [...knobs.children].indexOf(e.target), k = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[e.key];
    if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); const n = D.c.length; knobs.children[(i + (e.key === "PageDown" ? 1 : n - 1)) % n].focus(); return; }
    if (k) { e.preventDefault(); if (!e.repeat) keep(); edited(); move(i, D.c[i][0] + k[0], D.c[i][1] + k[1]); } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); drop(i); const n = knobs.children[Math.min(i, D.c.length - 1)]; if (n) n.focus(); }
  });
  $("f1wDrop").addEventListener("click", () => drop(D.sel >= 0 ? D.sel : D.c.length - 1));
  /* a click on the circuit adds a point there */
  function addAt(x, z) {
    const line = curve(D.c); let best = 1e9, w = 0; line.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < best) { best = d; w = i; } });
    if (best > 7 || D.c.length >= 36) return false;
    const i = Math.floor(w / 16) + 1; keep(); edited(); D.c.splice(i, 0, line[w].slice()); D.sel = i; knobsFor(); redraw(); return true;
  }
  $("f1wAdd").addEventListener("click", () => { let far = 0, w = 0; D.c.forEach((q, i) => { const b = D.c[(i + 1) % D.c.length], l = Math.hypot(b[0] - q[0], b[1] - q[1]); if (l > far) { far = l; w = i; } }); const p = curve(D.c)[w * 16 + 8]; addAt(p[0], p[1]); });

  /* clicks on the world itself */
  const settled = (i) => Math.abs(lastX - i) < 0.2;
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    if (settled(2)) { const i = under(e); canvas.style.cursor = i >= 0 ? "pointer" : ""; if (i >= 0 && i !== picked) choose(i); } else canvas.style.cursor = "";
  });
  canvas.addEventListener("click", (e) => { if (settled(2)) { const i = under(e); if (i >= 0) choose(i); } else if (settled(4)) { grab.h = D.h; if (ground(e)) addAt(hit.x, hit.z); } });
  function under(e) {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = 1e9, w = -1;
    city.forEach((q, i) => { P.set(q.x, q.h, q.z).project(camera); const d = Math.hypot((P.x * 0.5 + 0.5) * vw - x, ((-P.y * 0.5 + 0.5) * vh - y) * 1.4); if (d < best) { best = d; w = i; } });
    return best < (phone ? 46 : 70) ? w : -1;
  }

  /* ---------- the preview's own bits ---------- */
  const TURN = [3, 0, 2, 1], NAMES = ["Monaco", "Hungaroring", "Spa", "Las Vegas"], STAY = 13;
  const call = pv && pv.tag("hot"), board = pv && pv.tag("f1-call", "<b>32</b><span></span>");
  if (call) css(call, "opacity", "0");
  let turn = 0, star = null, old = null, starT = 0, swap = 9, called = null, lastAz = 0, dive = 0;
  const focus = new THREE.Vector3(), aim = new THREE.Vector3();
  function follow(dt) {
    const list = vegas.list, d = vegas.d, find = (c) => list.find((q) => q.c.code === c); if (!list.length) return;
    starT -= dt; swap += dt;
    if (!star || !find(star) || starT < 0) {
      const next = d.passes.find((p) => p.t > vegas.clk && p.t < vegas.clk + vegas.rate * 7 && find(p.g)), pack = list.slice().sort((p, q) => q.p - p.p), pick = next ? next.g : pack[Math.floor(pack.length * 0.35)].c.code;
      if (pick !== star) { old = star; star = pick; swap = 0; } starT = next ? (next.t - vegas.clk) / vegas.rate + 1.8 : 2.5;
    }
    vegas.at(find(star).p + 0.004, 0, focus);
    if (old && swap < 1.5 && find(old)) { vegas.at(find(old).p + 0.004, 0, A); focus.lerp(A, 1 - sm(0, 1.5, swap)); }
    focus.multiplyScalar(vegas.size);
  }

  /* ---------- where the camera stands at each stop ----------
     w: world units across the picture box; sx, sy: where the target sits in the window */
  const panes = [...document.querySelectorAll(".f1w-c")];
  let phone = false, vw = 0, vh = 0, at = 0, boxW = 1, copyR = 0;
  function stops(t) {
    const y = Math.sin(t * 0.13), c = (vw + copyR) / 2 / vw;   /* c: the middle of the space right of the words */
    return phone ? [
      { x: 0, y: 6, z: 62, az: 0.35 + y * 0.12, el: 0.8, fov: 34, w: 230, sx: 0.5, sy: 0.36 },
      { x: eye.x, y: eye.y, z: eye.z, az: clipAz, el: 0.6, fov: 40, w: 4.8, sx: 0.5, sy: 0.36 },
      { x: 0, y: 8, z: 0, az: 0.3 + y * 0.08, el: 0.86, fov: 28, w: 215, sx: 0.5, sy: 0.37 },
      { x: 0, y: 12, z: 0, az: 0.35 + Math.sin(t * 0.16) * 0.55, el: 0.62, fov: 32, w: 205, sx: 0.5, sy: 0.36 },
      { x: 0, y: 8, z: 0, az: 0, el: 1.02, fov: 28, w: 190, sx: 0.5, sy: 0.34 }
    ] : [
      { x: 70, y: 6, z: 2, az: 0.3 + y * 0.1, el: 0.62, fov: 24, w: 306, sx: c, sy: 0.595 },
      { x: eye.x, y: eye.y, z: eye.z, az: clipAz, el: 0.56, fov: 40, w: 6.6, sx: c, sy: 0.6 },
      { x: 0, y: 14, z: 0, az: 0.42 + y * 0.1, el: 0.6, fov: 28, w: 372, sx: c, sy: 0.53 },
      { x: 0, y: 14, z: 0, az: 0.4 + Math.sin(t * 0.16) * 0.55, el: 0.5, fov: 32, w: 205, sx: c, sy: 0.57 },
      { x: 0, y: 12, z: 0, az: 0, el: 0.96, fov: 28, w: 196, sx: c, sy: 0.57 }
    ];
  }
  let room = [], tops = [];
  function fitPhone(s) {
    s.forEach((q, i) => { const top = !i && vh > 740 ? 142 : 100, h = Math.max(120, room[i] - top); q.sy = (top + h * [0.5, 0.56, 0.56, 0.6, 0.55][i]) / vh; q.w = Math.max(q.w, [262, 0, 290, 105, 128][i] * vw / h); });
    return s;
  }
  const stick = sec.querySelector(".sticky"), lead = sec.querySelector(".sheet-lead"), stack = sec.querySelector(".sheet-head .tag"), veil = document.createElement("div");
  veil.className = "f1w-veil"; sec.querySelector(".f1w-ui").prepend(veil);
  let resized = true, pressed = false, drawnAt = -1;
  const remeasure = () => { resized = true; };
  new ResizeObserver(remeasure).observe(stick); addEventListener("resize", remeasure); document.fonts.ready.then(remeasure);
  function layout() {
    resized = false; vw = stick.clientWidth; vh = stick.clientHeight || innerHeight; phone = vh > vw || (vw < 820 && vh > 500);
    tags.forEach((e) => { e.w = 0; }); canvas.style.width = vw + "px"; canvas.style.height = vh + "px";
    const copy = document.querySelector(".f1w-c"); copyR = phone ? 0 : copy.offsetLeft + copy.offsetWidth;
    boxW = phone ? vw : Math.min(vw - copyR - 24, (vh - 150) * 1.55);
    tops = panes.map((p) => p.offsetTop); room = tops.map((y) => (phone ? y + 20 : vh));
    monaco.G.position.set(phone ? 24 : 150, 0, phone ? 138 : 26); plan(); zoneOf();
  }
  function zoneOf() { knobs.style.setProperty("--touch", phone || vh < 500 ? "34px" : "26px"); }

  let shown = pv ? false : true, t = 0, clk0 = false, lastX = -1, prevK = pv ? 1 : 0, dClock = 0, quizK = 0;
  if (!pv) new IntersectionObserver((e) => { shown = e.at(-1).isIntersecting; }).observe(sec); else { shown = true; new IntersectionObserver((e) => { shown = e.at(-1).isIntersecting; }).observe(sec); }
  const V0 = new THREE.Vector3();
  /* once the first picture is up, everything the later stops need goes to the graphics card a little per frame, drawn
     too small to see, so that arriving there doesn't stall */
  let live = false, lost = false; loadTel(3).catch(() => { lost = true; });
  const queue = [() => [monaco.G], ...Array.from({ length: 14 }, (_, i) => () => [city[i * 2].o, city[i * 2 + 1].o]), () => [D.G]];
  function warm() {
    if (!queue.length) return null;
    const list = queue.shift()().filter((o) => !o.visible).map((o) => { const was = [o, o.scale.clone(), o.position.clone()], off = []; o.visible = true; o.scale.setScalar(1e-5); o.position.copy(aim); o.traverse((m) => { if (m.frustumCulled) { m.frustumCulled = false; off.push(m); } }); return [...was, off]; });
    return () => list.forEach(([o, size, place, off]) => { o.visible = false; o.scale.copy(size); o.position.copy(place); off.forEach((m) => { m.frustumCulled = true; }); });
  }
  const amt = (x, i) => sm(0.62, 0.95, 1 - Math.abs(x - i));

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (frame.t || now)) / 1000); frame.t = now;
    if (pv && (!(tel[3] || lost) || !pv.tick(now))) return;
    if (!shown && !(pv && pv.k > 0)) return;
    const k = pv ? pv.k : 0, x = window.__chapters.q(sec), step = reduce ? 0 : dt;
    const fresh = resized || pressed; pressed = false; if (resized) layout();
    t += step;
    if (k < prevK && k < 1) { vegas.setTrack(3); turn = 0; } prevK = k;
    if (k === 1 && !reduce && vegas.since > STAY) { turn = (turn + 1) % 4; vegas.setTrack(TURN[turn]); }
    if (Math.round(x) !== at || lastX < 0) {
      at = Math.round(x); sec.dataset.at = at; panes.forEach((p, i) => { p.classList.toggle("on", i === at); p.inert = i !== at; }); knobs.inert = at !== 4;
    }
    /* the words ride the scroll too: each block is gone by the time the next one starts to come in */
    const off = Math.abs(x - at), gone = sm(0.41, 0.5, off), leg = Math.min(3, Math.floor(x)), part = x - leg, swing = Math.sin(Math.PI * part) ** 2;
    const travel = phone ? 24 : clamp((tops[0] - 112) / 0.45, 20, 60);   /* never up into the title */
    panes.forEach((p, i) => { const d = x - i, a = 1 - sm(0.34, 0.45, Math.abs(d)); css(p, "opacity", a.toFixed(3)); css(p, "visibility", a > 0 ? "visible" : "hidden"); if (a > 0) css(p, "transform", `translateY(${(-d * travel).toFixed(1)}px)`); });
    css(lead, "opacity", (1 - sm(0.04, 0.18, x)).toFixed(3)); css(stack, "opacity", sm(0.3, 0.5, Math.abs(x - 1)).toFixed(3));
    /* the paper behind the words: beside the world it clears between chapters, under it it slides down */
    if (phone) { const top = mix(tops[leg], tops[leg + 1], part); css(veil, "opacity", "1"); css(veil, "transform", `translateY(${(top + (vh - top) * 0.5 * gone).toFixed(1)}px)`); }
    else { css(veil, "opacity", (1 - gone).toFixed(3)); css(veil, "transform", "none"); }
    /* stopped beside the two cars nothing moves, so the last picture stays */
    const playing = byHand && (fade < 1 || clipT < (clip ? CLIPS[1].to : REST)), still = !fresh && !playing && k === 0 && x === lastX && x > 0.5 && x < 1.3 && live && !queue.length && window.__gfx.v === drawnAt;
    lastX = x; if (still) return; drawnAt = window.__gfx.v;

    /* ---- 0 and 1: the two races ---- */
    vegas.shape(step);
    const near = x < 1.95, form1 = vegas.morph < 1 ? sm(0.4, 1, vegas.morph) : 1, home = sm(1.2, 1.66, x);
    vegas.G.visible = near; monaco.G.visible = (x < 0.8 || k > 0) && k < 0.98;
    vegas.pair = null;
    /* a clip someone played stays until its chapter is out of sight */
    if (byHand && (x < 0.02 || x > 1.98)) { byHand = false; setClip(0); fade = 1; }
    if (vegas.G.visible) {
      const cell = city[0], big = vegas.size, squat = 1 - 0.8 * sm(0.3, 0.7, x) * (1 - sm(1.3, 1.6, x)) * (1 - k);   /* the walls come down before the camera gets close */
      vegas.G.scale.set(mix(big, HOME.k, home), mix(big * squat, HOME.y, home), mix(big, HOME.k, home)); vegas.G.rotation.y = HOME.turn * home; vegas.G.position.set((cell.x + HOME.x) * home, 0, (cell.z + HOME.z) * home);
      vegas.showPit(k === 0 && clip === 1);
      dive = pv && !reduce && vegas.morph >= 1 ? sm(2.7, 5.2, vegas.since) * (1 - sm(STAY - 1.7, STAY - 0.1, vegas.since)) * k : 0;
      const race = 1 - sm(0.3, 0.5, x), d = tel[vegas.cur], close = k === 0 ? sm(0.2, 0.42, x) * (1 - sm(1.2, 1.45, x)) : 0;
      duo = k === 0 && x > 0 ? runClip(step, x) : null; duel.show(close > 0); vegas.pack.show(race > 0);
      if (duo && k === 0) vegas.pair = [duo.a, duo.b];
      /* cars are drawn larger the further away the camera is */
      if (close > 0) duel.draw(close > 0 && duo ? duo.list : [], close * Math.min(1, fade * 1.5) * Math.exp(mix(Math.log(NEAR), Math.log(CAR * 1.9), 1 - sm(0.2, 0.95, x) + sm(1.05, 1.6, x))), step, 1 - sm(1.2, 1.5, x), 1 / squat);
      if (race > 0 && d) {
        vegas.rate = d.t1 / (d.laps[1] - d.laps[0] + 1) / mix(11, 24, k);
        if (!clk0 || vegas.clk === 0) { vegas.clk = cueAt(d, vegas.rate); clk0 = true; star = old = null; }
        vegas.advance(step); vegas.list = vegas.place(vegas.clk);
        for (const q of vegas.list) if (q.pit) q.f = 0;
        if (k > 0) follow(dt);
      }
      if (race > 0) vegas.pack.draw(vegas.list, mix(CAR * 1.9, CAR, dive) * form1 * race, step, form1 * race);
      vegas.columns(step, 1 - sm(0.1, 0.45, x), mix(1, 0.55, dive), dive > 0.01 ? (v) => { const fx = v.x * vegas.size - focus.x, fz = v.z * vegas.size - focus.z; return 1 - dive * sm(-1, 1, fx * Math.sin(lastAz) + fz * Math.cos(lastAz)) * (1 - sm(7, 12, Math.hypot(fx, fz))); } : null);
    }
    if (monaco.G.visible) {
      monaco.shape(step); const d = tel[0], up = spring((1 - k) * 1.1) * (1 - sm(0.45, 0.78, x));
      monaco.G.scale.set(monaco.size, monaco.size * Math.max(0.001, up), monaco.size);
      if (d) { monaco.rate = d.t1 / (d.laps[1] - d.laps[0] + 1) / 9; if (!monaco.clk) monaco.clk = cueAt(d, monaco.rate); monaco.advance(step); monaco.list = monaco.place(monaco.clk); }
      monaco.pack.draw(monaco.list, CAR * 1.9 * clamp(up, 0, 1) * SIZE[3] / SIZE[0], step, clamp(up, 0, 1)); monaco.columns(step, clamp(up, 0, 1), 1);
    }

    /* ---- 2 and 3: the 28, then one of them on its own ---- */
    const cityOn = x > 1.34 && x < 3.02, q = quiz(), lift = sm(2.3, 2.92, x), flatten = 1 - sm(2.35, 2.9, x);
    if (g.open) g.t += dt; quizK += ((g.open ? 1 : 0) - quizK) * (reduce ? 1 : 1 - Math.exp(-dt * 5));
    city.forEach((c, i) => {
      c.o.visible = cityOn && (i > 0 || !near); if (!cityOn) return;
      const mine = c === q, order = Math.hypot(c.x - q.x, c.z - q.z) / 1400;   /* the rest go down first, nearest to the chosen one first */
      const rise = i ? spring(clamp((x - 1.5 - i * 0.006) / 0.32, 0, 1) * 1.2) : 1, real = c.c.score * HIGH;
      const tall = mine ? mix(mix(8, c.c.score * 38, g.open ? (reduce ? 1 : spring(g.t / 1.1)) : quizK), real, flatten) : real * (1 - sm(2.05 + order, 2.3 + order, x));
      const size = Math.max(0.001, (mine ? mix(1, BIG, lift) : 1 - sm(2.45 + order, 2.7 + order, x)) * (i ? sm(1.35 + i * 0.004, 1.5 + i * 0.004, x) : 1));
      c.h = Math.max(0.02, tall * rise); if (!mine && size <= 0.001) c.o.visible = false;
      c.hot += ((i === picked ? 1 : 0) - c.hot) * (reduce ? 1 : 1 - Math.exp(-dt * 12));
      const hot = Math.max(c.hot * (1 - sm(2.04, 2.24, x)) * sm(1.8, 1.95, x), mine ? sm(2.12, 2.3, x) * (1 - sm(2.62, 2.85, x)) : 0);
      c.o.position.set(mine ? mix(c.x, 0, lift) : c.x, 0, mine ? mix(c.z, 0, lift) : c.z);
      c.o.scale.set(size, c.h, size); c.mesh.material.color.setRGB(1 + 1.9 * hot, 1 - 0.1 * hot, 1 - 0.55 * hot);
    });
    const guess = sm(2.9, 3, x) * (1 - sm(3.05, 3.25, x));
    ghost.visible = guess > 0.01 && quizK > 0.02;
    if (ghost.visible) { ghost.material.opacity = 0.95 * guess; ghost.position.set(0, 0.2, 0); ghost.scale.set(BIG, Math.max(0.01, q.c.pred * 38 * quizK), BIG); }

    /* ---- 4: the drawing ---- */
    D.G.visible = x >= 3.02;
    if (D.G.visible) {
      const u = sm(3.06, 3.86, x), up = sm(3.8, 3.98, x);
      if (dirty) { dirty = false; D.u = u; redraw(); } else if (u !== D.u || (u < 1 && D.of !== q.c.id)) form(u);
      const goal = mix(q.h, D.r.score * TALL, u); D.h = Math.max(0.02, reduce || x < 3.98 ? goal : D.h + (goal - D.h) * (1 - Math.exp(-dt * 9)));
      D.mesh.scale.y = D.line.scale.y = D.h;
      dClock += step * 3.4; const L = D.spd[D.spd.length - 1], list = [];
      for (let i = 0; i < 8; i++) { const s = (dClock + i * 1.15) % L; let lo = 0, hi = D.spd.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (D.spd[m] < s) lo = m + 1; else hi = m; } list.push({ p: lo ? (lo - 1 + (s - D.spd[lo - 1]) / (D.spd[lo] - D.spd[lo - 1])) / (D.spd.length - 1) : 0, side: i % 2 ? 0.3 : -0.3, f: 0 }); }
      dPack.draw(list, CAR * 1.7 * up, step, up);
    }

    /* ---- camera ---- */
    const s = phone ? fitPhone(stops(t)) : stops(t), i0 = Math.min(3, Math.floor(x)), f = x - i0, a = s[i0], b = s[i0 + 1], L = (n) => mix(a[n], b[n], f);
    /* between a wide and a close shot the camera stays wide for longer, moves in on its target, and looks down from higher
       up, so that no wall ever fills the window */
    const zoom = i0 === 0 ? f ** (phone ? 4 : 3) : i0 === 1 ? 1 - (1 - f) ** 3 : f, w = Math.exp(mix(Math.log(a.w), Math.log(b.w), zoom)), way = i0 < 2 ? (a.w - w) / (a.w - b.w) : f;
    let az = L("az"), el = L("el") + (i0 === 0 ? 0.45 * sm(0, 0.5, f) * sm(0, 0.25, 1 - f) : i0 === 1 ? 0.45 * sm(0, 0.25, f) * sm(0, 0.5, 1 - f) : i0 === 2 ? 0.12 * swing : 0), fov = L("fov"), ppu = boxW / w, sx = mix(L("sx"), 0.5, phone ? 0 : swing * 0.7) * vw, sy = (L("sy") + (phone ? 0.06 * gone : 0)) * vh;
    { let d = b.az - a.az; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; az = a.az + d * f; }
    aim.set(mix(a.x, b.x, way), mix(a.y, b.y, way), mix(a.z, b.z, way));
    if (phone && i0 < 2) aim.lerp(B.set(vegas.G.position.x, aim.y, vegas.G.position.z), swing * 0.75);   /* a narrow window keeps the whole of Las Vegas in it */
    if (k > 0) {
      const o = pv.shot(), small = o.x === 0, arrive = Math.pow(1 - clamp(pv.t / 2.4, 0, 1), 3), wideEl = 0.52 + Math.sin(pv.t * 0.19) * 0.06 - arrive * 0.2;
      const az1 = 0.62 + Math.sin(pv.t * 0.13) * 0.42 + arrive * 0.9 + pv.mx * 0.08, el1 = mix(wideEl, 0.6, dive) - pv.my * 0.05, near = o.w / (small ? 34 : 40) / vegas.size, wide = o.w / (small ? 176 : 150);
      az = mix(az, az1, k); el = mix(el, el1, k); fov = mix(fov, mix(38, 46, dive), k); ppu = Math.exp(mix(Math.log(ppu), mix(Math.log(wide), Math.log(near), dive), k));
      sx = mix(sx, o.x + o.w * (small ? 0.5 : mix(0.54, 0.6, dive)), k); sy = mix(sy, o.y + o.h * mix(small ? 0.68 : 0.6, small ? 0.78 : 0.62, dive), k);
      A.set(0, BASE * vegas.size * 0.6, 0).lerp(focus, dive); aim.lerp(A, k);
    }
    lastAz = az;
    const dist = vh / ppu / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    camera.fov = fov; camera.near = Math.max(0.5, dist * 0.08); camera.far = dist * 5 + 900; scene.fog.near = dist * 1.25; scene.fog.far = dist * 3.1;
    camera.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist).add(aim); camera.lookAt(aim);
    camera.setViewOffset(vw, vh, vw / 2 - sx, vh / 2 - sy, vw, vh); camera.updateMatrixWorld();
    grid.trim(); const put = live ? warm() : null;
    window.__gfx.fit(renderer, vw, vh); renderer.render(scene, camera); if (put) put();

    /* ---- words pinned to the world ---- */
    const open = 1 - sm(0, 0.2, k), z0 = (1 - sm(0.03, 0.2, x)) * open;
    pin(tA, phone ? V0.set(-128, 0, 12) : V0.set(0, 24, -58), z0); pin(tB, V0.copy(monaco.G.position).add(phone ? A.set(56, 0, 34) : A.set(10, 26, -74)), z0);
    const pr = vegas.pair, z1 = near ? amt(x, 1) * fade : 0;
    if (pr && z1 > 0.01) {
      const hi = pr[0], lo = pr[1]; word(nA, CLIPS[clip].names[0]); word(nB, CLIPS[clip].names[1]);
      const put = (e, q, dy) => { vegas.at(q.p, duel.lat[duo.list.indexOf(q)], V0); V0.y += 0.3; vegas.toWorld(V0); pin(e, V0, z1, dy); };
      put(nA, hi, -34); put(nB, lo, 34 + sizeOf(nB).h); nA.classList.toggle("hot", !clip);
    } else { pin(nA, V0, 0); pin(nB, V0, 0); }
    const c = city[picked]; pin(nP, V0.set(c.x, c.h + 2, c.z), amt(x, 2) * open, -4);
    pin(nQ, V0.set(q.o.position.x, q.h + 2, q.o.position.z), sm(2.2, 2.34, x) * (1 - sm(2.6, 2.74, x)), -4);
    const zg = ghost.visible ? amt(x, 3) * quizK : 0; pin(nG, V0.set(q.c.score > q.c.pred ? 62 : -62, q.c.pred * 38, 40), zg);
    const z4 = sm(3.86, 3.98, x); css(knobs, "opacity", z4.toFixed(2)); css(knobs, "visibility", z4 > 0.01 ? "visible" : "hidden");
    if (z4 > 0.01 && D.pts) D.c.forEach((q, i) => { P.set(q[0], D.h, q[1]).project(camera); css(knobs.children[i], "transform", `translate(${((P.x * 0.5 + 0.5) * vw).toFixed(1)}px, ${((-P.y * 0.5 + 0.5) * vh).toFixed(1)}px) translate(-50%, -50%)`); });

    if (D.c.length) { let h = 0; if (z4 > 0.01) D.c.forEach((q, i) => { if (q[1] < D.c[h][1]) h = i; }); const q = D.c[h]; pin(nD, V0.set(q[0], D.h, q[1]), sec.classList.contains("f1w-drawn") ? 0 : sm(0.9, 1, z4), -36 + (reduce ? 0 : Math.sin(t * 5) * 3)); }

    if (pv) {
      const d = tel[vegas.cur], hero = vegas.list.find((q) => q.c.code === star && q.f > 0.02), show = hero ? hero.f * sm(0.6, 0.95, dive) : 0;
      word(board.firstChild, String(Math.round(W.passes[vegas.cur] * sm(1, 3.2, vegas.since)))); word(board.lastChild, `on-track passes · ${NAMES[vegas.cur]} ${d ? d.year : ""}`);
      css(board, "opacity", (sm(0.85, 1, k) * (vegas.morph < 1 ? 1 - sm(0, 0.3, vegas.morph) : sm(0.1, 0.6, vegas.since - 1.1)) * (1 - sm(0.05, 0.35, dive))).toFixed(3));
      if (show > 0) {
        vegas.at(hero.p, vegas.pack.lat[vegas.list.indexOf(hero)], P); P.y += 1.2; P.multiplyScalar(vegas.size).project(camera);
        if (called !== hero.pass) { called = hero.pass; call.textContent = `${called.g} passes ${called.l}`; }
        css(call, "transform", `translate(${((P.x * 0.5 + 0.5) * vw).toFixed(1)}px, ${((-P.y * 0.5 + 0.5) * vh - 26).toFixed(1)}px) translate(-50%, -100%)`);
      }
      css(call, "opacity", show.toFixed(3));
    }
    if (!live && (tel[3] || lost)) { live = true; sec.classList.add("f1w-live"); if (pv) pv.ready(); }
  }
  /* going home: the preview starts its round again from Las Vegas */
  if (pv) { const close = pv.close; pv.close = (instant) => { turn = 0; vegas.setTrack(3); vegas.since = 0; clk0 = false; return close(instant); }; }
  window.__f1w = { template, D, choose, setClip: (i) => { byHand = true; setClip(i); }, deal, frame };
  /* the shaders compile in the background; a driver that never answers doesn't hold the page up */
  await rest(); layout(); await rest(); template("monaco"); await rest();
  await Promise.race([renderer.compileAsync(scene, camera).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  /* a material's first use is slow, so the opening's parts are each drawn once, too small to see, before the first picture */
  const parts = vegas.G.children.filter((o) => o.visible), size = vegas.G.scale.clone();
  grid.visible = monaco.G.visible = false; vegas.G.scale.setScalar(1e-5);
  for (const o of parts) { parts.forEach((q) => { q.visible = q === o; }); window.__gfx.fit(renderer, vw, vh); renderer.render(scene, camera); await rest(); }
  parts.forEach((o) => { o.visible = true; }); vegas.G.scale.copy(size); grid.visible = true;
  requestAnimationFrame(frame);
}
