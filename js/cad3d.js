/* DWG 005, CAD models: one scene, one blade. Scrolling draws the speaker, takes it apart and cuts it in half, then moves
   along the bench to the devkit, where the visitor tries to pack the box before seeing how it was solved. */
import * as THREE from "three";
import "./ink.js?v=2612261155";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const $ = (id) => document.getElementById(id);
const section = $("cad"), sticky = section.querySelector(".sticky"), stage = $("cadStage"), canvas = $("cadCanvas");
const tagsEl = $("cxTags"), svg = $("cxLines"), statusEl = $("cadStatus"), caps = [...section.querySelectorAll(".cx-cap")];
const countEl = $("cxCount"), chipsEl = $("cxChips"), blade = $("cxBlade"), apart = $("cxApart");
const lens = $("cxLens"), grip = $("cxGrip"), note = $("cxNote"), nowEl = $("cxNow");
const pv = window.__pv || null, gfx = window.__gfx;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (pv) pv.ms = 1900;

const TAP = window.matchMedia("(pointer: coarse)").matches ? "Tap" : "Click", HOW = `Drag or ${TAP.toLowerCase()} a part to put it in. ${TAP} it again to turn it.`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, u) => a + (b - a) * u;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeIO = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
/* the site's rubber band: past the mark, then back */
const spring = (u) => (u <= 0 ? 0 : u >= 1.6 ? 1 : 1 - Math.exp(-5.2 * u) * Math.cos(9.5 * u));

/* ---------- renderer ---------- */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: "high-performance" }); }
catch (err) {
  section.classList.add("no-webgl"); section.style.setProperty("--h", "100vh"); statusEl.textContent = "3D isn't available in this browser, so here are the renders.";
  if (pv) pv.ready();
  throw err;
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.debug.checkShaderErrors = false;   /* asking for the log makes the browser wait for the compiler */
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.8;
const key = new THREE.DirectionalLight(0xffffff, 1.5);
key.position.set(1.5, 2.5, 2);
scene.add(key);
const camera = new THREE.PerspectiveCamera(28, 1, 10, 9000);

const PAPER = new THREE.Color("#ebe8de"), INK = new THREE.Color("#17160f"), ORANGE = new THREE.Color("#ff4a1c");
const shadowTex = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(23,22,15,.34)"); r.addColorStop(1, "rgba(23,22,15,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

/* ---------- section faces ----------
   Where the blade passes through a part, the cut face is filled and hatched the way a drawing does it: neighbouring
   parts lean different ways. Orange is modelled by Arsh, grey was brought in. */
const TILE = 3.8;
function hatch(mine) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"); g.fillStyle = mine ? "#ff4a1c" : "#c9c5b8"; g.fillRect(0, 0, 64, 64);
  g.fillStyle = mine ? "#a82a08" : "#4a483e"; g.fillRect(0, 0, 64, mine ? 9 : 8);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const HATCH = [hatch(false), hatch(true)], LEAN = [0.785, -0.785, 0.26, 1.31, -0.26, -1.31, 1.05, -1.05, 0.52, -0.52];
const CAP = 460, capGeo = new THREE.PlaneGeometry(CAP, CAP);

/* ---------- materials ----------
   A part is one mesh, however many materials it was made with: each corner carries its own colour, roughness and metal.
   Every material comes in two versions, whole and cut. Only the parts the blade is passing through use the second, because
   throwing pixels away is slow on tablets. */
const LED = new THREE.Color("#ffb45e").multiplyScalar(1.4);
function patch(mat, use, cut, solid) {
  if (cut) mat.defines = { ...mat.defines, CUT: "" };
  const ink = mat.isLineBasicMaterial ? mat.onBeforeCompile : null;   /* the line weight from js/ink.js */
  mat.customProgramCacheKey = () => (solid ? "cad-solid" : ink ? "cad-ink" : "cad") + (cut ? "-cut" : "");
  mat.onBeforeCompile = (sh) => {
    if (ink) ink(sh);
    Object.assign(sh.uniforms, use);
    const v = [], f = [];
    if (cut) {
      v.push("uniform vec4 uPlane; varying float vCut;"); f.push("varying float vCut;");
      sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvCut = dot((modelMatrix * vec4(transformed, 1.0)).xyz, uPlane.xyz) + uPlane.w;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <clipping_planes_fragment>", "if (vCut < 0.0) discard;");
    }
    if (solid) {
      v.push("attribute vec4 tone; attribute vec4 surf; varying vec4 vTone; varying vec3 vSurf;");
      f.push("uniform float uFill; uniform float uRun; uniform vec3 uPaper; uniform vec3 uLed; varying vec4 vTone; varying vec3 vSurf;");
      sh.vertexShader = sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = vec4(mix(tone.rgb / 12.92, pow((tone.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, tone.rgb)), tone.a); vSurf = surf.xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <color_fragment>", "if (vSurf.z > uRun) discard;\ndiffuseColor.rgb = mix(uPaper, vTone.rgb, uFill);")
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurf.x;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y * uFill;")
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += uLed * (vTone.a * uFill);");
      if (!mat.userData.runs) sh.fragmentShader = sh.fragmentShader.replace("if (vSurf.z > uRun) discard;", "");
    }
    sh.vertexShader = v.join("\n") + "\n" + sh.vertexShader; sh.fragmentShader = f.join("\n") + "\n" + sh.fragmentShader;
  };
  return mat;
}
/* both versions of a material, sharing what they are told */
const pair = (make, use, solid) => [false, true].map((cut) => patch(make(), use, cut, solid));
const counter = (side, op, use) => patch(new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op }), use, true, false);

/* ---------- models ---------- */
const DX = 680;   /* the devkit sits this far along the bench */
/* apart: how each part comes out, as moves of [from, to, x, y, z]: which stretch of "taken apart" (0 to 1) it takes and how
   many mm it goes. The shell always opens first, and what was inside only moves once it is clear of the walls. */
const SPEC = {
  speaker: {
    file: "assets/models/speaker.bin?v=2", x: 0,
    mine: ["Grilles", "Face plate", "Volume knob", "Power button", "Enclosure left", "Enclosure right"],
    apart: {
      "Grilles": [[0, 0.24, 0, 0, 178]], "Power button": [[0.02, 0.28, 0, 34, 168]], "Volume knob": [[0.02, 0.28, 0, 34, 168]], "Face plate": [[0.05, 0.32, 0, 0, 122]],
      /* the shell splits down the middle and spreads until its halves are clear of everything inside */
      "Enclosure left": [[0.26, 0.56, -80, 0, 0]], "Enclosure right": [[0.26, 0.56, 80, 0, 0]],
      "Woofer": [[0.55, 0.8, 0, 0, 62]], "Tweeter": [[0.57, 0.82, 0, 0, 62]], "Battery": [[0.6, 0.82, 0, 0, 46], [0.8, 1, 54, 0, 0]], "Control board": [[0.6, 0.94, 41, 0, 6]], "Amp board": [[0.6, 0.82, 0, 0, -52], [0.8, 1, -56, 0, 0]]
    }
  },
  devkit: {
    file: "assets/models/devkit.bin", x: DX,
    mine: ["Top cover", "Mount plate", "Bottom cover"],
    say: { "iPhone 17 Pro Max": "Phone", "Jetson dev kit": "Jetson dev kit", "Intel D415 depth camera": "Depth camera", "XT60 → USB 5 V": "5 V converter", "LiPo pack": "LiPo battery" },
    apart: {
      "Top cover": [[0, 0.42, 0, 128, 0]], "Bottom cover": [[0.04, 0.44, 0, -112, 0]], "Threaded insert": [[0.04, 0.44, 0, -112, 0]],
      "LiPo pack": [[0.42, 0.78, 0, 62, 0], [0.62, 0.92, 0, 0, -34]], "Jetson dev kit": [[0.46, 0.82, 0, 62, 0], [0.66, 0.96, 0, 0, 24]], "XT60 → USB 5 V": [[0.5, 0.86, 0, 40, 0], [0.7, 1, 0, 0, -8]],
      /* the camera looks out through the wall, so it draws back before the base drops away */
      "Intel D415 depth camera": [[0, 0.05, 4, 0, 0], [0.46, 0.78, 0, -56, 0], [0.7, 0.98, -66, 0, 0]], "iPhone 17 Pro Max": [[0.5, 0.82, 0, -56, 0], [0.74, 1, 30, 0, 0]]
    }
  }
};
/* the packing puzzle, in mm. Sizes are the real parts lying flat, cables left out. spot = where each waits on the bench, r = quarter turns */
const FLOOR = 165;
const PACK = {
  "iPhone 17 Pro Max": { c: [40.3, 0.3], w: 78, d: 163.4, y: 12.9, spot: [-142, 6], r: 0 },
  "Jetson dev kit": { c: [-4.6, 44], w: 100, d: 81, y: 32.9, spot: [146, -52], r: 0 },
  "LiPo pack": { c: [0.4, -55.8], w: 137.4, d: 42.2, y: 32.3, spot: [-6, -124], r: 2 },
  "XT60 → USB 5 V": { c: [0.2, -13.8], w: 103.6, d: 19.8, y: 33.6, spot: [147, 26], r: 0 },
  "Intel D415 depth camera": { c: [-74.2, -1.4], w: 20.9, d: 99, y: 3.2, spot: [146, 62], r: 1 }
};
/* order and timing (0…1 of the move) in which the box goes together */
const BUILD = { "Bottom cover": [0, 0.2], "Threaded insert": [0, 0.2], "iPhone 17 Pro Max": [0.12, 0.42], "Intel D415 depth camera": [0.2, 0.48], "Mount plate": [0.38, 0.55], "LiPo pack": [0.5, 0.76], "XT60 → USB 5 V": [0.56, 0.8], "Jetson dev kit": [0.62, 0.86], "Top cover": [0.8, 1] };
const HIDE = { "Bottom cover": [0, -6, 0], "Threaded insert": [0, -6, 0], "Mount plate": [0, 190, 0], "Top cover": [0, 230, 0] };

const models = {};
/* long jobs hand the thread back whenever they have held it for a few milliseconds, so scrolling never waits for them */
const SLICE = 6, turn0 = new MessageChannel(), queue = [];
turn0.port1.onmessage = () => queue.shift()();
let held0 = performance.now();
const breathe = () => (performance.now() - held0 < SLICE ? null : new Promise((go) => { queue.push(() => { held0 = performance.now(); go(); }); turn0.port2.postMessage(0); }));

/* the model files are made by tools/bake (see its note): a list of parts, then their packed buffers */
async function unpack(buf) {
  const n = new DataView(buf).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
  await MeshoptDecoder.ready; held0 = performance.now();
  const open = ([o, len, count, stride, mode]) => { const out = new Uint8Array(count * stride); MeshoptDecoder.decodeGltfBuffer(out, count, stride, new Uint8Array(buf, at + o, len), mode); return out; };
  const place = (raw, count, step, q) => { const from = new Int16Array(raw.buffer), out = new Float32Array(count * 3), w = step / 2; for (let i = 0, j = 0, k = 0; i < count; i++, j += w, k += 3) for (let d = 0; d < 3; d++) out[k + d] = (from[j + d] / 32767) * q.h[d] + q.c[d] - q.b[d]; return new THREE.BufferAttribute(out, 3); };
  const index = ([, , count, stride], raw) => new THREE.BufferAttribute(stride === 4 ? new Uint32Array(raw.buffer) : new Uint16Array(raw.buffer), 1);
  for (const q of list) {
    const pk = PACK[q.id], box = new THREE.Box3(new THREE.Vector3(...q.min), new THREE.Vector3(...q.max));
    q.box = box; q.b = pk ? [pk.c[0], 0, pk.c[1]] : box.getCenter(new THREE.Vector3()).toArray();   /* the point the part is placed and turned by */
    const round = box.getBoundingSphere(new THREE.Sphere()); round.center.sub(new THREE.Vector3(...q.b));
    const raw = open(q.v), count = q.v[2], some = (off) => { const out = new Uint8Array(count * 4), src = new Uint32Array(raw.buffer), dst = new Uint32Array(out.buffer); for (let i = 0, j = off / 4; i < count; i++, j += 5) dst[i] = src[j]; return out; };
    await breathe();
    const g = q.solid = new THREE.BufferGeometry(); g.boundingSphere = round;
    g.setAttribute("position", place(raw, count, 20, q)); g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(some(8).buffer), 4, true));
    g.setAttribute("tone", new THREE.BufferAttribute(some(12), 4, true)); g.setAttribute("surf", new THREE.BufferAttribute(some(16), 4, true)); g.setIndex(index(q.i, open(q.i)));
    await breathe();
    if (q.li) { const l = q.outline = new THREE.BufferGeometry(); l.boundingSphere = round; l.setAttribute("position", place(open(q.lv), q.lv[2], 8, q)); l.setIndex(index(q.li, open(q.li))); await breathe(); }
    if (q.bi) { const b = q.block = new THREE.BufferGeometry(); b.boundingSphere = round; b.setAttribute("position", place(open(q.bv), q.bv[2], 8, q)); b.setIndex(index(q.bi, open(q.bi))); }
    for (const k of q.skins) {
      const f = k.face = new THREE.BufferGeometry(); f.setAttribute("position", new THREE.Float32BufferAttribute(k.p.map((x, i) => x - q.b[i % 3]), 3)); f.setAttribute("normal", new THREE.Float32BufferAttribute(k.p.map((_, i) => k.n[i % 3]), 3)); f.setAttribute("uv", new THREE.Float32BufferAttribute(k.uv, 2)); f.setIndex(k.i);
      const t = k.map = new THREE.Texture(await new Promise((ok, no) => { const im = new Image(); im.onload = () => (im.decode ? im.decode().then(() => ok(im), () => ok(im)) : ok(im)); im.onerror = no; im.src = k.img; })); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
      held0 = performance.now();
    }
  }
  return list;
}
async function prepare(id, buf) {
  const cfg = SPEC[id], home = new THREE.Group(), plane = new THREE.Vector4(-1, 0, 0, 1e4), uPlane = { value: plane };
  const list = await unpack(buf), caps = new THREE.Group(), parts = [];
  home.position.x = cfg.x; home.visible = caps.visible = false;
  for (const [n, q] of list.entries()) {
    const mine = cfg.mine.includes(q.id), wrap = new THREE.Group(), base = new THREE.Vector3(...q.b), use = { uPlane, uFill: { value: 1 }, uRun: { value: 1 }, uPaper: { value: PAPER }, uLed: { value: LED } };
    wrap.position.copy(base); home.add(wrap);
    const part = { id: q.id, name: (cfg.say && cfg.say[q.id]) || (q.id === "Grilles" ? "Grille" : q.id), mine, wrap, base, box: q.box, mid: q.box.getCenter(new THREE.Vector3()).sub(base), moves: cfg.apart[q.id] || [], off: new THREE.Vector3(), pk: PACK[q.id], n, use, wires: q.id === "Wiring", looks: [], skins: [] };
    const show = (o, mats) => { wrap.add(o); part.looks.push([o, mats]); return o; };
    const solid = pair(() => { const m = new THREE.MeshStandardMaterial({ side: part.wires ? THREE.DoubleSide : THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }); m.userData.runs = part.wires; return m; }, use, true);
    if (part.wires) solid.forEach((m, i) => { m.customProgramCacheKey = () => "cad-wires" + (i ? "-cut" : ""); });
    show(new THREE.Mesh(q.solid, solid[0]), solid);
    if (q.outline) { part.ink = pair(() => new THREE.LineBasicMaterial({ color: INK, transparent: true }), use); show(new THREE.LineSegments(q.outline, part.ink[0]), part.ink); }
    for (const k of q.skins) { const mats = pair(() => new THREE.MeshStandardMaterial({ map: k.map, roughness: 0.5, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 1 }), use); part.skins.push(show(new THREE.Mesh(k.face, mats[0]), mats)); }
    if (!part.wires) {
      const inside = q.block || q.solid, a = new THREE.Mesh(inside, counter(THREE.BackSide, THREE.IncrementWrapStencilOp, use)), b = new THREE.Mesh(inside, counter(THREE.FrontSide, THREE.DecrementWrapStencilOp, use));
      a.renderOrder = b.renderOrder = 10 + n * 2; a.visible = b.visible = false; wrap.add(a, b);
      const tex = HATCH[+mine].clone(); tex.repeat.set(CAP / TILE, CAP / TILE); tex.rotation = LEAN[(q.id === "Enclosure right" ? n - 1 : n) % LEAN.length]; tex.needsUpdate = true;
      const face = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ZeroStencilOp, stencilZFail: THREE.ZeroStencilOp, stencilZPass: THREE.ZeroStencilOp }));
      face.renderOrder = 11 + n * 2; face.visible = false; caps.add(face); part.count = [a, b]; part.face = face;
    }
    parts.push(part);
    await breathe();
  }
  const box = new THREE.Box3(); parts.forEach((p) => box.union(p.box));
  const size = box.getSize(new THREE.Vector3());
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.7, size.z * 1.7 + 30), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, -0.4, 0); shadow.renderOrder = -1; home.add(shadow);
  /* the blade itself: a thin outlined sheet, a little larger than what it cuts */
  const knife = new THREE.Group(), sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  const rim = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, 0))), new THREE.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, toneMapped: false }));
  sheet.renderOrder = rim.renderOrder = 90; knife.add(sheet, rim); knife.visible = false;
  await warm(home, caps, knife, parts, !!pv || id === "speaker");
  scene.add(home, caps, knife);
  return (models[id] = { id, cfg, home, parts, plane, caps, box, now: box.clone(), size, shadow, knife, sheet, rim, by: Object.fromEntries(parts.map((p) => [p.id, p])) });
}

/* Everything a model will ever need is compiled before it is first drawn, a few materials at a time. While nothing is on
   screen yet, each piece is then drawn once into a single pixel, so its buffers and pictures are on the graphics chip too
   and the first real frame is as quick as any other. */
async function warm(home, caps, knife, parts, unseen) {
  const jobs = [], add = (o, mats) => { for (const m of [].concat(mats)) { const c = new o.constructor(o.geometry, m); c.frustumCulled = false; c.visible = false; jobs.push(c); } };
  for (const p of parts) { for (const [o, mats] of p.looks) add(o, mats); if (p.count) { p.count.forEach((o) => add(o, o.material)); add(p.face, p.face.material); } }
  home.children.filter((o) => o.isMesh).forEach((o) => add(o, o.material)); knife.children.forEach((o) => add(o, o.material)); tray.children.forEach((o) => add(o, o.material));
  for (const o of jobs) { renderer.compile(o, camera, scene); await breathe(); }
  const all = new THREE.Group(); all.add(...jobs);
  if (renderer.extensions.has("KHR_parallel_shader_compile")) await Promise.race([renderer.compileAsync(all, camera, scene), new Promise((go) => setTimeout(go, 4000))]);
  held0 = performance.now();
  if (!unseen) return;
  const rest = scene.children.filter((o) => o.visible && !o.isLight); rest.forEach((o) => { o.visible = false; }); scene.add(all);
  renderer.setScissor(0, 0, 1, 1); renderer.setScissorTest(true);
  for (const o of jobs) { o.visible = true; renderer.render(scene, camera); o.visible = false; await breathe(); }
  renderer.setScissorTest(false); scene.remove(all); rest.forEach((o) => { o.visible = true; });
}

/* the empty floor of the puzzle: the inside of the box, drawn at true size */
const tray = new THREE.Group(); tray.position.x = DX; scene.add(tray);
const loop = (w, d, mat) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => new THREE.Vector3(x, 0, z))), mat);
const trayInk = new THREE.LineBasicMaterial({ color: INK, transparent: true }), trayFill = new THREE.MeshBasicMaterial({ color: "#fbf9f2", transparent: true, toneMapped: false, depthWrite: false });
const trayFloor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR, FLOOR).rotateX(-Math.PI / 2), trayFill); trayFloor.position.y = -0.8; trayFloor.renderOrder = -2;
tray.add(trayFloor, loop(FLOOR, FLOOR, trayInk), loop(FLOOR + 10, FLOOR + 10, trayInk));

const fetching = {};
const get = (id) => fetching[id] || (fetching[id] = fetch(SPEC[id].file).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }));
async function fetchModel(id) {
  try { await prepare(id, await get(id)); if (id === "devkit") initPack(); return true; }
  catch (err) { statusEl.hidden = false; statusEl.textContent = "The model couldn't load, so here are the renders."; section.classList.add("no-webgl"); section.style.setProperty("--h", "100vh"); return false; }
}

/* ---------- the eight chapters ----------
   js/chapters.js turns the scroll into q: 0 is the first chapter, 1 the second, 1.4 part way to the third. Everything on
   screen is worked out from q alone, so any point can be stopped at and the same q always gives the same picture.
   Here is the camera at each chapter. hw/hh: how many mm to keep in view either side of (x, y, z). pad: extra room on a
   narrow screen. sway: how much the camera drifts while it rests there. */
const MID = -0.6;   /* the blade stops a hair past the middle, so it never lies in the seam between the shell's halves */
const OUT = 130, S = [
  { x: 0, y: 122, z: 0, yaw: 0, pitch: 0, fov: 7, hw: 84, hh: 152, pad: 1.12, sway: 0 },
  { x: -4, y: 126, z: 45, yaw: 0.82, pitch: 0.22, fov: 20, hw: 214, hh: 158, pad: 1.32, sway: 1 },
  { x: -8, y: 118, z: 0, yaw: 1.08, pitch: 0.15, fov: 22, hw: 92, hh: 134, pad: 1.12, sway: 1 },
  { x: DX + 16, y: 0, z: -26, yaw: 0, pitch: 1.12, fov: 20, hw: 214, hh: 150, pad: 1.12, sway: 0 },
  { x: DX, y: 40, z: 0, yaw: 0.3, pitch: 0.3, fov: 24, hw: 126, hh: 92, pad: 1.12, sway: 1 },
  { x: DX - 5, y: 59, z: 20, yaw: -0.24, pitch: 0.36, fov: 24, hw: 46, hh: 46, pad: 1.12, sway: 1 },
  { x: DX, y: 38, z: 0, yaw: -0.74, pitch: 0.24, fov: 24, hw: 162, hh: 92, pad: 1.32, sway: 1 },
  { x: DX, y: 38, z: 0, yaw: 0.62, pitch: 0.46, fov: 24, hw: 134, hh: 100, pad: 1.12, sway: 0 }
];
const N = S.length, KEYS = Object.keys(S[0]), SPK = { ...S[N - 1], x: 0, y: 122, hw: 110, hh: 150 };
/* half way along the bench the camera stands back at an angle, with the speaker and the devkit both in the shot */
const BENCH = { x: 345, y: 100, z: 0, yaw: 0.45, pitch: 0.32, fov: 22, hw: 410, hh: 200, pad: 1.05, sway: 0 };
/* the stretch between two chapters in which the camera travels, where that isn't all of it, and what it passes on the way */
const LEG = { 1: { win: [0, 0.86] }, 2: { win: [0.1, 0.6], via: BENCH }, 3: { win: [0, 0.8], via: { ...S[3], pitch: 0.75, yaw: 0.2, y: 34, z: -16, hw: 236, hh: 172 } },
  4: { win: [0, 1], via: { ...S[4], yaw: 0, y: 48, z: 8, hw: 112 } }, 5: { win: [0, 1], via: { ...S[6], yaw: -0.5, y: 46, z: 8, pitch: 0.32, hw: 136 } } };
const win = (a, b, f) => clamp((f - a) / (b - a), 0, 1);
function blend(out, a, b, g, via) { for (const k of KEYS) out[k] = mix(a[k], b[k], g) + (via ? (via[k] - (a[k] + b[k]) / 2) * 4 * g * (1 - g) : 0); return out; }
const now = { ...S[0], fill: 0, ex: 0, cs: OUT, cd: OUT, place: 1, tray: 0, det: 0 };
/* the blade only comes in once a model is whole, and is out again before anything opens */
function shot(q) {
  const i = Math.min(N - 2, Math.floor(q)), f = q - i, leg = LEG[i];
  blend(now, S[i], S[i + 1], leg ? smooth(...leg.win, f) : f, leg && leg.via);
  now.fill = i ? 1 : smooth(0, 0.45, f);
  now.ex = i === 0 ? win(0.12, 0.95, f) : i === 1 ? 1 - win(0.05, 0.5, f) : 0;
  now.cs = i === 1 && f > 0.5 ? mix(50, MID, win(0.5, 0.92, f)) : i === 2 && f < 0.34 ? mix(MID, 50, win(0.06, 0.34, f)) : OUT;
  now.place = i < 2 || i > 3 ? 1 : i === 2 ? 0 : win(0.04, 0.7, f);
  now.tray = i === 2 ? smooth(0.12, 0.4, f) : i === 3 ? 1 - smooth(0.04, 0.3, f) : 0;
  now.cd = i === 3 && f > 0.7 ? mix(92, 20, win(0.7, 0.93, f)) : i === 4 ? mix(20, 25, f) : i === 5 && f < 0.5 ? mix(25, 92, win(0.05, 0.5, f)) : OUT;
  now.det = i === 4 ? smooth(0.46, 0.95, f) : i === 5 ? 1 - smooth(0.05, 0.6, f) : 0;
}
const chapters = window.__chapters;
let q = 0, state = -1, near = 0;   /* state: the nearest chapter. near: how far q is from it, 0 to 0.5 */
const put = (el, key, v) => { if (el["_" + key] !== v) { el["_" + key] = v; el.style[key] = v; } };
const lead = section.querySelector(".sheet-head .sheet-lead");
function read(to) {
  if (to === q && state >= 0) return;
  q = to; const s = Math.round(q); near = Math.abs(q - s); shot(q);
  /* the words hold, slide off with the scroll and are gone before the next ones come in */
  caps.forEach((c, i) => {
    const d = q - i, a = 1 - smooth(0.36, 0.495, Math.abs(d));
    put(c, "opacity", a.toFixed(3)); put(c, "visibility", a > 0 ? "visible" : "hidden"); put(c, "translate", a > 0 && d ? `0 ${(-d * 90).toFixed(1)}px` : "none");
    if (!i) put(lead, "opacity", a.toFixed(3));
  });
  if (s === state) return;
  state = s; section.dataset.state = String(s); if (s !== 3) canvas.style.cursor = s ? "" : "default"; nowEl.textContent = s < 3 ? "1 of 2 · CMF Speaker M" : s < N - 1 ? "2 of 2 · Jetson devkit box" : "";
  caps.forEach((c, i) => { c.classList.toggle("on", i === s); c.inert = i !== s; });
  canvas.style.cursor = "";
}
/* turning a model by hand belongs to the chapter it was done in: it fades as the scroll leaves and is there on the way back */
const turned = { at: -1, yaw: 0, pitch: 0, back: false };
const holdTurn = () => (turned.at < 0 ? 0 : 1 - smooth(0.12, 0.6, Math.abs(q - turned.at)));

/* ---------- free play ---------- */
const AXES = { side: [new THREE.Vector3(-1, 0, 0), "x"], front: [new THREE.Vector3(0, 0, -1), "z"], top: [new THREE.Vector3(0, -1, 0), "y"] };
const REST = 0.36;   /* the blade is left standing in the model until someone takes it */
const play = {
  model: "devkit", axis: "front", cut: REST, ex: 0, c: 0, e: 0, m: 0, touched: false, set: false,
  reset() { play.axis = "front"; play.cut = REST; play.ex = 0; play.touched = play.set = false; blade.value = REST * 100; apart.value = 0; paintPlay(); }
};
function paintPlay() {
  section.querySelectorAll("[data-model]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.model === play.model)));
  section.querySelectorAll("[data-axis]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.axis === play.axis)));
}
section.querySelectorAll("[data-model]").forEach((b) => b.addEventListener("click", () => {
  if (play.model === b.dataset.model) return;
  turned.back = true; play.model = b.dataset.model; play.reset();
}));
section.querySelectorAll("[data-axis]").forEach((b) => b.addEventListener("click", () => { play.touched = play.set = true; play.axis = b.dataset.axis; play.c = 0; if (!play.cut) { play.cut = 0.5; blade.value = 50; } paintPlay(); }));
blade.addEventListener("input", () => { play.touched = play.set = true; play.cut = blade.value / 100; });
/* nobody has cut yet: the blade steps out of the way, so every part comes out whole */
apart.addEventListener("input", () => { play.touched = true; if (!play.set) { play.cut = 0; blade.value = 0; } play.ex = apart.value / 100; });
/* the blade carries a handle, so it can be pulled through the model where it stands */
let pull = null;
/* where the handle would stand on the screen with the blade at c, from the front of the model (0) to the back (1) */
const standAt = (c) => {
  const m = models[play.model], q = AXES[play.axis][1], pos = (k) => bladeAt(m, play.axis, k);
  m.knife.updateMatrixWorld(true); m.knife.localToWorld(v1.set(play.axis === "front" ? -0.5 : 0.5, 0.5, 0)); v1[q] += pos(c) - pos(play.c);
  return px(v1, W, H);
};
grip.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); play.touched = play.set = true; const [hx, hy] = standAt(play.c); pull = { dx: hx - e.clientX, dy: hy - e.clientY }; grip.setPointerCapture(e.pointerId); });
grip.addEventListener("pointermove", (e) => {
  if (!pull) return;
  /* the blade goes to the place on its path that is nearest to the pointer */
  const x = e.clientX + pull.dx, y = e.clientY + pull.dy, off = (c) => { const [a, b] = standAt(c); return Math.hypot(a - x, b - y); };
  let best = 0, d = 1e9; for (let c = 0; c <= 1; c += 0.04) { const k = off(c); if (k < d) { d = k; best = c; } }
  for (let step = 0.02; step > 0.001; step /= 2) for (const c of [best - step, best + step]) if (c >= 0 && c <= 1) { const k = off(c); if (k < d) { d = k; best = c; } }
  play.cut = best; blade.value = Math.round(best * 100);
});
for (const n of ["pointerup", "pointercancel"]) grip.addEventListener(n, () => { pull = null; });
paintPlay(); blade.value = REST * 100;
let noteAt = "";
function drawHints() {
  const calm = !(pv && pv.k > 0) && models.devkit, see = calm ? 1 - smooth(0.03, 0.12, near) : 0;
  let spot = null, words = "", above = false;
  const m = models[play.model], hold = state === N - 1 && see > 0 && settled() && m && m.knife.visible;
  grip.classList.toggle("on", !!hold); put(grip, "opacity", hold ? see.toFixed(2) : "0");
  if (hold) {
    m.knife.updateMatrixWorld(true); const corner = play.axis === "front" ? -0.5 : 0.5;
    const [x, y] = px(m.knife.localToWorld(v1.set(corner, 0.5, 0)), W, H); spot = [clamp(x, 26, W - 26), clamp(y, 84, H - 80)];
    const [ax, ay] = standAt(0.3), [bx, by] = standAt(0.7);   /* its arrows point the way the blade really moves */
    grip.style.setProperty("--way", `${(Math.atan((by - ay) / (Math.abs(bx - ax) < 0.01 ? 0.01 : bx - ax)) * 180 / Math.PI).toFixed(1)}deg`);
    put(grip, "transform", `translate(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px)`);
    if (!play.touched) { words = "pull the blade"; above = spot[1] > 180; if (!above) spot[1] += 24; }
  }
  if (state === 3 && see > 0 && !packed) { spot = px(v1.set(DX - 140, 0, 100), W, H); words = "drag these in"; }
  if (words) { if (words + above !== noteAt) { noteAt = words + above; note.firstElementChild.textContent = words; note.classList.toggle("right", above); } put(note, "transform", `translate(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px)`); }
  put(note, "opacity", words ? see.toFixed(2) : "0");
}
/* along the bench to the model that was picked, and back to the devkit as the scroll leaves the last chapter */
const settled = () => Math.abs(play.m - (play.model === "speaker" ? 1 : 0)) < 0.002;
function freePlay(dt) {
  const to = play.model === "speaker" ? 1 : 0, f = clamp(q - (N - 2), 0, 1);
  play.m = reduce || !f ? to : play.m + clamp(to - play.m, -dt / 1.3, dt / 1.3);
  const m = easeIO(play.m) * smooth(0.36, 0.84, f);
  if (m > 0) { benchFrom = { ...now }; blend(now, benchFrom, SPK, m, BENCH); }
  const w = play.model === "speaker" ? smooth(0.84, 0.97, f) : smooth(0.45, 0.96, f), on = settled() ? w : 0, quick = reduce ? 1 : 1 - Math.exp(-dt * 16);
  play.c += (play.cut * on - play.c) * (pull ? 1 : quick); play.e += (play.ex * on - play.e) * quick;
  if (Math.abs(play.cut * on - play.c) < 0.0005) play.c = play.cut * on;
  if (Math.abs(play.ex * on - play.e) < 0.0005) play.e = play.ex * on;
}
let benchFrom = null;

/* ---------- the packing puzzle ---------- */
const pack = []; let packed = false, idle = 0, held = null, pick = null, best = 0;
function initPack() {
  Object.entries(PACK).forEach(([id, d]) => {
    const part = models.devkit.by[id], ink = new THREE.LineBasicMaterial({ color: INK, transparent: true });
    const it = { id, part, w: d.w, d: d.d, x: d.spot[0], z: d.spot[1], r: d.r, X: d.spot[0], Z: d.spot[1], R: d.r, lift: 0, up: 0, in: false, ink, rim: loop(d.w, d.d, ink) };
    tray.add(it.rim); pack.push(it); part.it = it;
    const b = document.createElement("button"); b.type = "button"; b.textContent = part.name; b.title = "Click to put it in or turn it. Arrow keys move it, Delete takes it out";
    b.addEventListener("click", () => { packed = true; turn(it); pick = it; markChips(); });
    b.addEventListener("focus", () => { pick = it; markChips(); });
    b.addEventListener("keydown", (e) => {
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); refused = false; sendHome(it); tally(); return; }
      const q = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!q) return;
      e.preventDefault(); if (!it.in) { turn(it); return; } nudge(it, q);
    });
    chipsEl.appendChild(b); it.chip = b;
  });
  tally();
}
const span = (it) => (it.r % 2 ? [it.d, it.w] : [it.w, it.d]);
const markChips = () => pack.forEach((it) => { it.chip.classList.toggle("in", it.in); it.chip.classList.toggle("on", it === pick); });
/* Where a part can lie: against a wall, against a neighbour, or right where it was let go. The nearest free place wins, and a
   part that only fits the other way round is turned. If there is no room, it goes back to its place on the bench. */
const HALF = FLOOR / 2, REACH = 70;
function room(it, x, z, reach) {
  const others = pack.filter((o) => o !== it && o.in); let top = null;
  for (const flip of [0, 1]) {
    const [w, d] = (it.r + flip) % 2 ? [it.d, it.w] : [it.w, it.d], lx = HALF - w / 2, lz = HALF - d / 2, xs = [-lx, lx, clamp(x, -lx, lx)], zs = [-lz, lz, clamp(z, -lz, lz)];
    for (const o of others) { const [ow, od] = span(o); xs.push(o.x - (ow + w) / 2 - 0.01, o.x + (ow + w) / 2 + 0.01); zs.push(o.z - (od + d) / 2 - 0.01, o.z + (od + d) / 2 + 0.01); }
    for (const a of xs) for (const b of zs) {
      if (Math.abs(a) > lx + 0.001 || Math.abs(b) > lz + 0.001) continue;
      if (others.some((o) => { const [ow, od] = span(o); return Math.abs(a - o.x) < (ow + w) / 2 && Math.abs(b - o.z) < (od + d) / 2; })) continue;
      const far = Math.hypot(a - x, b - z); if (far > reach) continue;
      /* lying flush against something beats floating in the open, so gaps don't eat the floor */
      const cost = far + flip * 34 + (a === xs[2] && Math.abs(a) < lx ? 18 : 0) + (b === zs[2] && Math.abs(b) < lz ? 18 : 0);
      if (!top || cost < top.cost) top = { x: a, z: b, r: it.r + flip, cost };
    }
  }
  return top;
}
function sendHome(it) { const d = PACK[it.id]; it.x = d.spot[0]; it.z = d.spot[1]; it.r = d.r; it.in = false; }
let refused = false;
/* an arrow key slides a part until it meets a wall or a neighbour */
function nudge(it, [a, b]) {
  for (let n = 0; n < 12; n++) {
    const x = it.x + a, z = it.z + b, [w, d] = span(it);
    if (Math.abs(x) + w / 2 > HALF + 0.001 || Math.abs(z) + d / 2 > HALF + 0.001 || pack.some((o) => { const [ow, od] = span(o); return o !== it && o.in && Math.abs(x - o.x) < (ow + w) / 2 && Math.abs(z - o.z) < (od + d) / 2; })) break;
    it.x = x; it.z = z;
  }
}
function drop(it, x, z, reach = REACH) {
  const [w, d] = span(it), over = Math.abs(x) < HALF + w * 0.3 && Math.abs(z) < HALF + d * 0.3; it.in = false;
  const q = over || reach > REACH ? room(it, x, z, reach) : null;
  refused = !q && (over || reach > REACH);
  if (q) { it.x = q.x; it.z = q.z; it.r = q.r; it.in = true; } else sendHome(it);
  tally();
}
/* turning keeps a part near where it lies if it can, and otherwise leaves it as it was */
function turn(it) {
  if (!it.in) { drop(it, -HALF, -HALF, 1e4); return; }   /* a click packs from the far corner */
  const old = { x: it.x, z: it.z, r: it.r }; it.r = (it.r + 1) % 4; it.in = false; const q = room(it, it.x, it.z, REACH);
  it.in = true; if (q && q.r === it.r) { it.x = q.x; it.z = q.z; refused = false; } else { Object.assign(it, old); refused = true; }
  tally();
}
function tally() {
  const n = pack.filter((it) => it.in).length; best = Math.max(best, n);
  countEl.innerHTML = `<b>${n}</b>of 5 in`;
  $("cxHint").textContent = n >= 4 ? "Four in, and nowhere left for the fifth. Scroll to see what I did." : best >= 4 ? "Four is as far as one floor goes. Scroll to see what I did." : refused ? "It doesn't fit there. Try moving the others." : HOW;
  markChips();
}

/* ---------- pointer ---------- */
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -8), hit = new THREE.Vector3(), nd = new THREE.Vector2();
function onFloor(e) {
  const r = canvas.getBoundingClientRect(); nd.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(nd, camera); if (!ray.ray.intersectPlane(ground, hit)) return null;
  return [hit.x - DX, hit.z];
}
function under(e) {
  if (state !== 3 || near > 0.12 || !pack.length) return null;
  const q = onFloor(e); if (!q) return null;
  const slack = e.pointerType === "mouse" ? 2 : 10;
  return pack.filter((it) => { const [w, d] = span(it); return Math.abs(q[0] - it.x) < w / 2 + slack && Math.abs(q[1] - it.z) < d / 2 + slack; }).sort((a, b) => a.w * a.d - b.w * b.d)[0] || null;
}
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  const it = under(e); if (it) packed = true;
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, it };
  if (it) { const q = onFloor(e); drag.dx = it.x - q[0]; drag.dz = it.z - q[1]; held = pick = it; it.lift = 1; markChips(); }
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag) { if (state === 3) canvas.style.cursor = under(e) ? "grab" : "default"; return; }
  if (drag.it) { const q = onFloor(e); if (q) { drag.it.x = clamp(q[0] + drag.dx, -210, 210); drag.it.z = clamp(q[1] + drag.dz, -170, 140); } canvas.style.cursor = "grabbing"; return; }
  if (state !== 3 && state !== 0) {
    if (turned.at !== state) { turned.at = state; turned.yaw = turned.pitch = 0; }
    turned.back = false; turned.yaw -= (e.clientX - drag.x) * 0.008;
    if (e.pointerType !== "touch") turned.pitch = clamp(turned.pitch + (e.clientY - drag.y) * 0.004, -0.6, 0.8);   /* up and down belongs to the page there */
  }
  drag.x = e.clientX; drag.y = e.clientY;
});
const release = (e) => {
  if (!drag) return;
  const it = drag.it, still = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5; drag = null;
  if (it) { held = null; it.lift = 0; if (still && e.type === "pointerup") turn(it); else drop(it, it.x, it.z); canvas.style.cursor = "grab"; }
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
/* on a touch screen the page still scrolls under a finger, unless the finger landed on a part */
canvas.addEventListener("touchstart", (e) => { const t = e.touches[0]; if (e.touches.length === 1 && under({ clientX: t.clientX, clientY: t.clientY, pointerType: "touch" })) e.preventDefault(); }, { passive: false });

/* ---------- tags with leader lines ---------- */
const at = (m, id, dx = 0, dy = 0, dz = 0) => () => { const p = models[m] && models[m].by[id]; return p ? p.wrap.localToWorld(v1.copy(p.mid).add(v2.set(dx, dy, dz))) : null; };
const fixed = (x, y, z) => () => v1.set(x, y, z);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
/* row: on a phone the tags stand above (-1) or below (1) the model, never on it; tags without one are left out there */
const spk = (id, side, ...d) => ({ text: id === "Grilles" ? "Grille" : id, mine: SPEC.speaker.mine.includes(id), side, at: at("speaker", id, ...d) });
const TAGS = [
  [],
  [{ ...spk("Grilles", -1, 0, 30, 0), row: 1 }, spk("Volume knob", -1), spk("Power button", -1), { ...spk("Face plate", -1, 0, -32, 0), row: -1 }, { ...spk("Woofer", 1, 10, -14, 0), row: 1 }, spk("Tweeter", 1), spk("Control board", 1, 20, 0, 0), spk("Battery", 1, 24, 0, 0), { ...spk("Amp board", 1, 20, 14, 0), row: -1 }, { ...spk("Enclosure right", 1, 10, 24, 0), text: "Enclosure", row: 1 }],
  [{ text: "5 mm wall", mine: 1, side: 1, at: fixed(0, 112, -25) }, { text: "Amp board", side: 1, at: fixed(0, 152, -18) }, { text: "Battery", side: 1, at: fixed(0, 97, -12) }, { text: "Magnet", side: 1, at: fixed(0, 58, -10) }, { text: "Control board", side: -1, at: fixed(0, 183, 7) }, { text: "Tweeter", side: -1, at: fixed(0, 135, 19) }, { text: "Woofer cone", minor: 1, side: -1, at: fixed(0, 64, 15) }, { text: "Face plate", mine: 1, side: -1, at: fixed(0, 90, 26) }],
  [],
  [{ text: "Jetson", row: -1, side: 1, at: fixed(DX + 30, 41, 20) }, { text: "Phone", row: 1, side: 1, at: fixed(DX + 62, 20, 20) }, { text: "Battery", row: -1, side: 1, at: fixed(DX + 60, 48, -34) }, { text: "Depth camera", row: 1, side: -1, at: fixed(DX - 74, 14, 20) }, { text: "Second floor", row: -1, mine: 1, side: -1, at: fixed(DX - 68, 30, 20) }, { text: "Threaded insert", side: -1, at: fixed(DX - 4, 8, 4) }],
  [{ text: "Vent holes", mine: 1, side: 1, at: fixed(DX + 12, 74.6, 8) }, { text: "40 mm fan", side: 1, at: fixed(DX + 12, 68, 25) }, { text: "Heatsink", side: -1, at: fixed(DX - 28, 56, 25) }],
  [{ text: "Vents", row: -1, mine: 1, side: -1, at: fixed(DX - 87.6, 56, -30) }, { text: "Camera window", row: 1, mine: 1, side: -1, at: fixed(DX - 87.6, 24.5, 0) }, { text: "Jetson ports", row: 1, side: 1, at: fixed(DX + 2, 44, 85) }],
  []
];
const measure = () => { told = ""; tagEls.forEach((q) => { q.w = q.el.offsetWidth || q.w; }); };
if (document.fonts) document.fonts.addEventListener("loadingdone", measure);
/* the phone layout: model above, words below. Upright tablets get it too, as in the home preview */
const phone = () => (pv ? pv.shot().x === 0 : innerWidth < 820 || innerHeight > innerWidth * 1.15);
let tagSet = -1, tagU = 0, tagEls = [];
const SVGNS = "http://www.w3.org/2000/svg", mk = (n, a) => { const e = document.createElementNS(SVGNS, n); for (const q in a) e.setAttribute(q, a[q]); return e; };
function setTags(s) {
  tagSet = s; tagU = 0; tagsEl.textContent = ""; svg.textContent = "";
  tagEls = TAGS[s].map((t, i) => {
    const el = document.createElement("span"); el.className = "cx-tag" + (t.mine ? " mine" : ""); el.textContent = t.text; tagsEl.appendChild(el);
    const halo = mk("line", { class: "halo" }), line = mk("line", {}), dot = mk("circle", { r: 3 }); svg.append(halo, line, dot);
    return { t, el, line, halo, dot, w: 0 };
  });
  measure();
  if (s === 0) dims([[[-45, -13, 27.5], [45, -13, 27.5], "90", 0], [[58, 0, 0], [58, 244.9, 0], "245", 1]]);
  if (s === 3) dims([[[DX - 82.5, 0, 96], [DX + 82.5, 0, 96], "165", 0]]);
}
let dimEls = [];
function dims(list) {
  dimEls = list.map(([a, b, text, up]) => {
    const g = mk("g", { class: "cx-dim" }), line = mk("path", {}), label = mk("text", {}); label.textContent = text + " mm"; g.append(line, label); svg.append(g);
    return { a: new THREE.Vector3(...a), b: new THREE.Vector3(...b), up, line, label, g };
  });
}
const px = (v, W, H) => { v.project(camera); return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H]; };
function drawTags(dt, box, W, H) {
  const to = pv && pv.k > 0 ? 0 : 1.6 * (1 - smooth(0.03, 0.12, near));
  if (to > 0 && tagSet !== state) setTags(state);
  tagU = tagSet !== state ? 0 : reduce || Math.abs(to - tagU) < 0.004 ? to : tagU + (to - tagU) * (1 - Math.exp(-dt * 18));
  put(tagsEl, "opacity", tagU > 0 ? "1" : "0"); put(svg, "opacity", tagU > 0 ? "1" : "0");
  if (!tagU && tagSet !== state && tagEls.length) { tagEls = []; tagsEl.textContent = svg.textContent = ""; dimEls = []; tagSet = -1; }
  if (tagSet < 0 || !tagU) return;
  const narrow = phone(), rows = narrow && TAGS[tagSet].some((t) => t.row), gap = narrow ? 25 : 34, pts = tagEls.map((q, i) => { const off = rows ? !q.t.row : narrow && W < 600 && q.t.minor; q.el.hidden = off; q.halo.style.display = q.line.style.display = q.dot.style.display = off ? "none" : ""; if (off) return null; const p = q.t.at(); if (!p) return null; const [x, y] = px(p, W, H); return { q, i, x, y, ly: y }; }).filter(Boolean);
  if (state === 1) {   /* taken apart: each tag goes to the side its part is on */
    const order = pts.slice().sort((a, b) => a.x - b.x); order.forEach((p, i) => { p.q.t.side = i < order.length / 2 ? -1 : 1; });
  }
  if (rows) for (const row of [-1, 1]) {
    const line = pts.filter((p) => p.q.t.row === row).sort((a, b) => a.x - b.x); let left = 15;
    for (const p of line) { p.lx = Math.max(left, p.x - p.q.w / 2); left = p.lx + p.q.w + 8; p.ly = row < 0 ? box.y + 14 : box.y + box.h - 12; }
    for (let i = line.length - 1, right = W - 15; i >= 0; i--) { line[i].lx = Math.min(line[i].lx, right - line[i].q.w); right = line[i].lx - 8; }
  }
  else for (const side of [-1, 1]) {
    const col = pts.filter((p) => p.q.t.side === side).sort((a, b) => a.y - b.y);
    const lo = box.y + 22, hi = box.y + box.h - 24;
    col.forEach((p, i) => { p.ly = Math.max(p.y, i ? col[i - 1].ly + gap : lo); });
    for (let i = col.length - 1, top = hi; i >= 0; i--) { col[i].ly = Math.min(col[i].ly, top); top = col[i].ly - gap; }
  }
  for (const p of pts) {
    const a = spring((tagU - p.i * 0.045) * 1.1), side = p.q.t.side, edge = side < 0 ? box.x + (narrow ? 15 : 6) : box.x + box.w - (narrow ? 15 : 22);
    const lx = rows ? p.lx : side < 0 ? edge : edge - p.q.w, near = rows ? lx + p.q.w / 2 : side < 0 ? lx + p.q.w : lx, end = rows ? p.ly - p.q.t.row * 12 : p.ly;
    p.q.el.style.transform = `translate(${lx.toFixed(1)}px, ${(p.ly - 13).toFixed(1)}px) scale(${Math.max(0, a).toFixed(3)})`;
    p.q.el.style.transformOrigin = (side < 0) === narrow ? "0 50%" : "100% 50%";
    const e = clamp(a, 0, 1);
    for (const l of [p.q.halo, p.q.line]) { l.setAttribute("x1", p.x); l.setAttribute("y1", p.y); l.setAttribute("x2", mix(p.x, near, e)); l.setAttribute("y2", mix(p.y, end, e)); }
    p.q.dot.setAttribute("cx", p.x); p.q.dot.setAttribute("cy", p.y); p.q.dot.setAttribute("r", 3.2 * e);
  }
  for (const d of dimEls) {
    const e = easeIO(clamp(tagU, 0, 1)), [ax, ay] = px(v1.copy(d.a), W, H), [bx, by] = px(v1.copy(d.b), W, H), cx = (ax + bx) / 2, cy = (ay + by) / 2;
    const x1 = mix(cx, ax, e), y1 = mix(cy, ay, e), x2 = mix(cx, bx, e), y2 = mix(cy, by, e), t = 7;
    d.line.setAttribute("d", `M${x1} ${y1}L${x2} ${y2}` + (d.up ? `M${x1 - t} ${y1}h${t * 2}M${x2 - t} ${y2}h${t * 2}` : `M${x1} ${y1 - t}v${t * 2}M${x2} ${y2 - t}v${t * 2}`));
    d.label.setAttribute("x", cx); d.label.setAttribute("y", cy);
    d.label.setAttribute("transform", d.up ? `rotate(-90 ${cx} ${cy})` : ""); d.g.style.opacity = e;
  }
}

/* ---------- the home page's preview ----------
   The speaker comes apart, its parts are called out one by one, it snaps shut and the blade runs through it. Then the camera
   moves along the bench and the devkit does the same. Opening the page brings the camera back to the speaker. */
const CYCLE = 13, OPEN = 0.9, SHUT = 7.4, CUT = 8.9;
const PV = { speaker: { x: 0, y: 124, z: 0, hw: 128, hh: 138 }, devkit: { x: DX, y: 42, z: 0, hw: 150, hh: 126 } };
const CALL = { speaker: ["Grilles", "Face plate", "Woofer", "Tweeter", "Battery", "Amp board"], devkit: ["Top cover", "Jetson dev kit", "LiPo pack", "Mount plate", "iPhone 17 Pro Max", "Intel D415 depth camera"] };
let cyc = 0, who = "speaker", swing = 0, call = null;
const show = { ex: 0, cut: OUT };
function stepPreview(dt) {
  if (pv.k === 1 && pv.on && !pv.reduce) cyc += dt;
  if (cyc > CYCLE) { cyc = 0; who = who === "speaker" && models.devkit ? "devkit" : "speaker"; }
  const goal = who === "devkit" ? 1 : 0; swing += clamp(goal - swing, -dt / 1.5, dt / 1.5);
  if (pv.reduce) { show.ex = 1; return; }
  show.ex = cyc < SHUT ? clamp((cyc - OPEN) / 1.9, 0, 1) : 1 - clamp((cyc - SHUT) / 1.0, 0, 1);
  const c = cyc < CUT ? 0 : cyc < CUT + 1.3 ? easeIO((cyc - CUT) / 1.3) : cyc < CYCLE - 1.3 ? 1 : 1 - easeIO(clamp((cyc - CYCLE + 1.3) / 1.1, 0, 1));
  show.cut = c;
}
function drawCall(W, H, dt) {
  const list = CALL[who], n = Math.floor((cyc - OPEN - 1.7) / 0.78), id = pv.k === 1 && !pv.reduce && n >= 0 && n < list.length && cyc < SHUT - 0.1 ? list[n] : null;
  if (!call) { call = { el: pv.tag("hot"), lead: document.createElement("i"), id: null, u: 0 }; call.lead.className = "pv-lead"; pv.layer().appendChild(call.lead); }
  if (id && id !== call.id) { call.id = id; call.u = 0; call.who = who; call.el.textContent = models[who].by[id].name; }
  call.u = id ? Math.min(1, call.u + dt * 4) : Math.max(0, call.u - dt * 6);
  const part = call.id && models[call.who].by[call.id]; if (!part) return;
  const [x, y] = px(part.wrap.localToWorld(v1.copy(part.mid)), W, H), w = call.el.offsetWidth, lx = clamp(x + 46, 12, W - w - 40), ly = Math.max(84, y - 78), see = (call.u * smooth(0.86, 1, pv.k)).toFixed(3);
  call.el.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px) scale(${(0.7 + 0.3 * spring(call.u)).toFixed(3)})`; call.el.style.opacity = call.lead.style.opacity = see;
  const dx = lx + 8 - x, dy = ly + 14 - y;
  call.lead.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad)`; call.lead.style.width = (Math.hypot(dx, dy) * call.u).toFixed(1) + "px";
}

/* ---------- posing ---------- */
/* where every part is at ex (0 together, 1 taken apart), and the box around them all: the blade runs from one end of it to the other */
const settle = (u) => 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2;   /* a little past the mark and back, for the home preview */
function spread(m, ex, snap) {
  m.now.makeEmpty();
  for (const p of m.parts) {
    p.off.set(0, 0, 0);
    for (const [a, b, x, y, z] of p.moves) { const u = win(a, b, ex), e = snap && u > 0 ? settle(u) : smooth(0, 1, u); p.off.x += x * e; p.off.y += y * e; p.off.z += z * e; }
    if (!p.wires) { m.now.expandByPoint(v1.copy(p.box.min).add(p.off)); m.now.expandByPoint(v1.copy(p.box.max).add(p.off)); }
  }
}
/* the blade's place at c: 0 stands just in front of everything, 1 leaves the last few mm */
const bladeAt = (m, axis, c) => { const q = AXES[axis][1]; return mix(m.now.max[q] + 2, m.now.min[q] + 4, c); };
function setCut(m, axis, pos, act, parked) {
  const [n, q] = AXES[axis], live = act && pos < m.now.max[q] + 1;
  m.at = act ? pos + (q === "x" ? m.cfg.x : 0) : 1e5; m.plane.set(n.x, n.y, n.z, m.at);
  m.parts.forEach((p) => {
    /* a part on the near side of the blade is gone, one on the far side is whole, and only one it runs through is cut */
    let on = live && p.wrap.visible;
    if (on) { const c = p.wrap.position[q] - p.base[q]; on = pos < p.box.max[q] + c + 0.5; if (pos < p.box.min[q] + c - 0.5) { on = false; p.gone = true; } }
    if (p.gone) { p.gone = false; p.wrap.visible = false; }
    if (p.cut !== on) { p.cut = on; for (const [o, mats] of p.looks) o.material = mats[+on]; }
    if (!p.face) return;
    p.count[0].visible = p.count[1].visible = p.face.visible = on;
    if (on) { p.face.position.set(m.cfg.x + p.off.x, m.size.y / 2 + p.off.y, p.off.z); p.face.position[q] = pos + (q === "x" ? m.cfg.x : 0); p.face.quaternion.setFromUnitVectors(v1.set(0, 0, 1), v2.copy(n).negate()); }
  });
  m.knife.visible = live || parked;
  if (m.knife.visible) {
    m.now.getCenter(v1); m.knife.position.set(m.cfg.x + v1.x, v1.y, v1.z); m.knife.position[q] = pos + (q === "x" ? m.cfg.x : 0) + 0.3;
    m.knife.quaternion.setFromUnitVectors(v1.set(0, 0, 1), v2.copy(n).negate());
    const s = m.now.getSize(v2); m.knife.scale.set((q === "x" ? s.z : s.x) + 26, (q === "y" ? s.z : s.y) + 26, 1);
  }
}
function pose(m, fill, ex, hot, hotU, snap) {
  spread(m, ex, snap);
  m.parts.forEach((p) => {
    p.wrap.position.copy(p.base).add(p.off); p.wrap.rotation.set(0, 0, 0); p.wrap.scale.setScalar(1); p.wrap.visible = p.mine || m.id !== "speaker" || fill > 0.02;
    if (p.wires) { const g = 1 - win(0.1, 0.3, ex); p.wrap.visible = g > 0 && fill > 0.02; p.use.uRun.value = g; }
    const glow = p.id === hot ? hotU : 0;
    if (p.fill === fill && p.glow === glow) return;
    p.fill = fill; p.glow = glow; p.use.uFill.value = fill;
    for (const o of p.skins) o.visible = fill > 0.5;
    if (p.ink) for (const l of p.ink) { l.opacity = clamp(1 - fill * 0.84 + glow * 0.8, 0, 1); l.color.copy(INK).lerp(ORANGE, glow); }
  });
}
/* the devkit between "scattered on the bench" (0) and "in the box" (1) */
function poseKit(m, place, dt) {
  /* until someone touches a part, the phone leans towards the floor now and then */
  idle = state === 3 && near < 0.02 && !packed ? idle + dt : 0;
  const beat = (idle - 1) % 3.6, beck = reduce || idle < 1 || beat > 1.3 ? 0 : Math.sin((beat / 1.3) * Math.PI) ** 2;
  tray.visible = now.tray > 0.01; trayInk.opacity = now.tray; trayFill.opacity = now.tray * 0.9;
  pack.forEach((it) => {
    const k = held === it ? 1 : 1 - Math.exp(-dt * 16); it.X += (it.x - it.X) * k; it.Z += (it.z - it.Z) * k;
    let d = it.r - it.R; d -= Math.round(d / 4) * 4; it.R += d * (1 - Math.exp(-dt * 14)); it.up += (it.lift - it.up) * (1 - Math.exp(-dt * 14));
    const [w, dd] = [it.w, it.d]; it.rim.position.set(it.X, 0.2, it.Z); it.rim.rotation.y = (it.R * Math.PI) / 2; it.rim.visible = place < 0.05; it.ink.opacity = now.tray * (it.in ? 1 : 0.4); it.ink.color.copy(it.in && held !== it ? ORANGE : INK);
  });
  m.shadow.material.opacity = smooth(0.1, 0.4, place);
  if (place >= 1) return;
  m.parts.forEach((p) => {
    const [a, b] = BUILD[p.id], raw = clamp((place - a) / (b - a), 0, 1), e = easeIO(raw), h = HIDE[p.id];
    if (h) {
      p.wrap.visible = raw > 0; p.wrap.position.set(p.base.x + h[0] * (1 - e), p.base.y + h[1] * (1 - e), p.base.z + h[2] * (1 - e));
      const s = p.id === "Bottom cover" ? Math.max(0.001, spring(raw * 1.6)) : 1; p.wrap.scale.set(s, s, s); return;
    }
    /* up, across, then straight down, so nothing cuts through a wall */
    const it = p.it, turnBy = it.R - Math.round(it.R / 4) * 4, side = easeIO(clamp(raw / 0.74, 0, 1)), arc = 74 * (smooth(0, 0.3, raw) - smooth(0.7, 1, raw));
    const nudge = p.id === "iPhone 17 Pro Max" && beck ? beck : 0;
    p.wrap.position.set(mix(it.X + nudge * 24, p.base.x, side), mix(-p.pk.y + it.up * 16 + nudge * 12, 0, smooth(0.7, 1, raw)) + arc, mix(it.Z, p.base.z, side));
    p.wrap.rotation.y = turnBy * (Math.PI / 2) * (1 - side);
  });
}

/* ---------- frame ---------- */
let W = 0, H = 0, last = 0, seen = false, wide = 0;
let fresh = false; const rest = { x: 0, y: 0, w: 0, h: 0 };
new ResizeObserver(() => { fresh = false; }).observe(canvas); new ResizeObserver(() => { fresh = false; }).observe(stage);
function size() {
  if (fresh) return;
  const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
  const s = stage.getBoundingClientRect(), o = sticky.getBoundingClientRect(); rest.x = s.left - o.left; rest.y = s.top - o.top; rest.w = s.width; rest.h = s.height; fresh = true;
  if (w === W && h === H) return;
  W = w; H = h; lens.parentNode.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
}
new IntersectionObserver((e) => { seen = e.at(-1).isIntersecting; }, { rootMargin: "100px 0px" }).observe(section);
function region() {
  if (!pv || pv.k <= 0) return rest;
  const b = pv.box(stage); return { x: b.x, y: b.y, w: b.w, h: b.h };
}
let drawn = "", told = "", frames = 0, warmed = false;
function frame(t) {
  requestAnimationFrame(frame);
  const gap = last ? (t - last) / 1000 : 0, dt = Math.min(0.1, gap); last = t;
  if (pv && !pv.tick(t)) return;
  if (!models.speaker || (!seen && frames > 2)) return;
  frames++;
  size(); if (!W) return;
  const k = pv ? pv.k : 0, box = region();
  read(k > 0 || !chapters ? 0 : chapters.q(section)); shot(q); freePlay(dt);
  if (turned.back) { const g = reduce ? 0 : Math.exp(-dt * 7); turned.yaw *= g; turned.pitch *= g; if (Math.abs(turned.yaw) + Math.abs(turned.pitch) < 0.001) { turned.yaw = turned.pitch = 0; turned.back = false; } }
  const cam = {}, mine = holdTurn(), sway = reduce || gfx.level > 1 ? 0 : Math.sin(t * 0.0005) * 0.045;
  for (const key of KEYS) cam[key] = now[key];
  cam.yaw += turned.yaw * mine + sway * now.sway; cam.pitch += turned.pitch * mine; delete cam.sway;
  let sEx = now.ex, dEx = 0, fill = now.fill, hot = null;
  const s = models.speaker, d = models.devkit;

  const parked = !k && q > N - 1.12 && settled() ? play.model : "";   /* at rest in front of the model the blade still shows, ready to be pulled */
  let sCut = now.cs, sAxis = "side", dCut = now.cd, dAxis = "front", sAct = now.cs < OUT - 1, dAct = now.cd < OUT - 1;
  if (q > N - 2 && !k) {
    const m = models[play.model], act = play.c > 0.004, wide = smooth(0, 0.44, play.e); if (m) spread(m, play.e); const pos = m ? bladeAt(m, play.axis, play.c) : 0;
    if (play.model === "speaker") { sEx = play.e; sAct = act; sAxis = play.axis; sCut = pos; cam.hw *= 1 + wide * 1.15; cam.hh *= 1 + wide * 0.25; cam.z += 45 * wide; cam.yaw += 0.18 * wide; }
    else { dEx = play.e; if (act || q > N - 1.2) { dAct = act; dAxis = play.axis; dCut = pos; } cam.hh *= 1 + wide * 1.05; cam.hw *= 1 + wide * 0.3; cam.y += 6 * wide; }
  }
  if (k > 0) {
    stepPreview(dt);
    const g = smooth(0.05, 0.95, k), a = easeIO(swing), P = PV.speaker, Q = PV.devkit, T = pv.t, o = show.ex, on = who === "speaker";
    const w = { fov: 24, yaw: (on ? mix(0.66, 1, show.cut) : 0.33) + Math.sin(T * 0.33) * 0.16 - pv.mx * 0.16, pitch: 0.26 + (on ? 0 : 0.12) + Math.sin(T * 0.21) * 0.05 + pv.my * 0.08 };
    for (const q of ["x", "y", "z", "hw", "hh"]) w[q] = mix(P[q], Q[q], a);
    const wide = smooth(0, 0.45, o);   /* the shot widens and follows the parts, so they stay inside the window */
    w.hh *= 1 + wide * (on ? 0.7 : 1.6); w.hw *= 1 + wide * (on ? 0.8 : 0.5);
    if (on) { w.x -= 10 * wide; w.y -= 20 * wide; w.z += 60 * wide; }
    stepPreview.yaw = stepPreview.yaw === undefined ? w.yaw : stepPreview.yaw + (w.yaw - stepPreview.yaw) * (1 - Math.exp(-dt * 3.2)); w.yaw = stepPreview.yaw;
    stepPreview.o = w;
    for (const key in w) cam[key] = mix(cam[key], w[key], g);
    fill = mix(fill, 1, smooth(0, 0.7, k));
    if (on) sEx = mix(sEx, o, g); else dEx = o * g;
    const c = show.cut * g; if (c > 0.003) { if (on) { sAct = true; sCut = mix(50, MID, c); } else { dAct = true; dCut = mix(90, 20, c); } }
    hot = call && call.who === who ? call.id : null;
  } else if (call && call.el.style.opacity !== "0") call.el.style.opacity = call.lead.style.opacity = 0;

  /* the model that is out of the shot rests */
  const seeS = Math.abs(cam.x) < 640, seeD = !!d && Math.abs(cam.x - DX) < 640;
  s.home.visible = s.caps.visible = seeS; s.knife.visible = false;
  if (seeS) { pose(s, fill, sEx, hot, hot ? call.u : 0, k > 0); setCut(s, sAxis, sCut, sAct, parked === "speaker"); s.shadow.material.opacity = (0.35 + 0.65 * fill) * (1 - sEx * 0.75); }
  if (d) {
    d.home.visible = d.caps.visible = seeD; d.knife.visible = false; tray.visible = false;
    if (seeD) { pose(d, 1, dEx, hot, hot ? call.u : 0, k > 0); poseKit(d, k > 0 ? 1 : now.place, dt); setCut(d, dAxis, dCut, dAct, parked === "devkit"); if (dEx) d.shadow.material.opacity *= 1 - dEx; }
  }
  for (const m of [s, d]) if (m && m.knife.visible) { const v = clamp(Math.abs((m.was === undefined ? 0 : m.was) - m.at) / Math.max(dt, 0.004) / 60, 0, 1); m.heat = Math.max(v, (m.heat || 0) - dt * 6); m.was = m.at; m.sheet.material.opacity = m.at < 1e4 ? 0.05 + 0.16 * m.heat : 0; m.rim.material.opacity = 0.35 + 0.65 * m.heat; }

  /* camera: far enough back that hw × hh mm fit the region, whatever its shape */
  const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), asp = box.w / box.h, inset = box.w < 700 ? cam.pad : 1;
  const dist = Math.max(cam.hh / tan, (cam.hw * inset) / (tan * asp)) + 40, cp = Math.cos(clamp(cam.pitch, -1.3, 1.45));
  camera.fov = cam.fov; camera.aspect = asp;
  camera.near = Math.max(10, dist - 700); camera.far = dist + 900;
  camera.setViewOffset(box.w, box.h, -box.x, -box.y, W, H);
  camera.position.set(cam.x + dist * cp * Math.sin(cam.yaw), cam.y + dist * Math.sin(clamp(cam.pitch, -1.3, 1.45)), cam.z + dist * cp * Math.cos(cam.yaw));
  camera.lookAt(cam.x, cam.y, cam.z); camera.updateMatrixWorld();
  /* nothing moved since the last frame: leave the picture as it is */
  let sig = `${W},${H},${gfx.v},${fill},${sEx},${dEx},${sCut},${sAxis},${dCut},${dAxis},${now.place},${now.tray},${parked},${hot},${hot ? call.u : 0},${!!d}`;
  for (const q in cam) sig += "," + cam[q].toFixed(4);
  for (const q of ["x", "y", "w", "h"]) sig += "," + box[q].toFixed(1);
  for (const m of [s, d]) if (m && m.knife.visible) sig += "," + m.heat.toFixed(2);
  if (state === 3) { sig += "," + (idle > 1); for (const p of pack) sig += `,${p.X.toFixed(2)},${p.Z.toFixed(2)},${p.R.toFixed(3)},${p.up.toFixed(3)},${p.in}`; if (idle > 1) sig += t; }
  const still = sig === drawn && frames >= 8;
  if (!still) { drawn = sig; gfx.fit(renderer, W, H); renderer.render(scene, camera); }

  /* a detail view, the way a drawing shows one: everything outside the circle is left out */
  const det = k > 0 ? 0 : now.det;
  if (det > 0.001) {
    const R = mix(Math.hypot(W, H), (phone() ? Math.min(box.w - 24, box.h) / 2 - 6 : Math.min(box.w / 2 - 92, box.h / 2 - 6)), 1 - Math.pow(1 - det, 3)), cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    canvas.style.clipPath = `circle(${R.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px)`;
    lens.setAttribute("cx", cx); lens.setAttribute("cy", cy); lens.setAttribute("r", R); lens.style.opacity = smooth(0, 0.4, det);
  } else if (canvas.style.clipPath) { canvas.style.clipPath = ""; lens.style.opacity = 0; }
  const said = `${state},${near},${play.model},${play.axis},${play.touched},${packed},${settled()},${tagU},${k > 0},${phone()}`;
  if (!still || said !== told) { drawTags(dt, box, W, H); drawHints(); told = said; }
  if (k > 0) drawCall(W, H, dt);
  statusEl.hidden = !(state >= 3 && !d) || section.classList.contains("no-webgl");
  if (pv && warmed) pv.ready();
}
svg.style.opacity = 0;
statusEl.textContent = "Loading the devkit…";
(async () => {
  get("devkit").catch(() => {});   /* both files come down side by side */
  if (!(await fetchModel("speaker"))) { if (pv) pv.ready(); return; }
  if (!pv) requestAnimationFrame(frame);
  const both = await fetchModel("devkit");
  warmed = true;
  if (!pv) return;
  requestAnimationFrame(frame);
  if (!both) pv.ready();   /* the canvas is hidden then, so no frame will say so */
})();
