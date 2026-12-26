import * as THREE from "three";
import "./ink.js?v=2612261155";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* DWG 004, act one: a car cabin at night, seen from between the front seats.
   The page opens in the seat the home preview was riding in, already inside one album. Everything after that is a function
   of the scroll (js/chapters.js): 1 another cover alone in a dead cabin, 2 its colours have become the cabin's light,
   3 the beat is held, the cabin is a night line drawing and its light has gathered into one strip. js/rave-page.js
   carries the strip on from there. Only the music, and the light that follows it, runs on a clock.
   Right-hand drive. Flip RHD to mirror the whole cabin. */
{
  const RHD = true;
  const S = RHD ? 1 : -1; /* +1: driver sits on +x */

  const section = document.getElementById("rave");
  const canvas = document.getElementById("car");
  const capW = document.getElementById("carCapW");
  const flowCv = document.getElementById("raveFlow");
  const edgeEl = document.getElementById("raveEdge");
  const coverFig = document.getElementById("raveCover");
  const coverImg = coverFig.querySelector("img");
  const coverTitle = coverFig.querySelector("b"), coverArtist = coverFig.querySelector("span");
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bus = () => window.__rave;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch (err) {
    section.classList.add("no-car");
    throw err;
  }
  window.__carActive = true;
  section.classList.add("has-car");
  const mobile = window.matchMedia("(max-width: 760px)").matches;
  section.classList.add("car-lite");   /* plain blending for the glow layers over the canvas */
  /* setup runs in short pieces so that the page around it never stops responding */
  const breathe = () => new Promise((r) => setTimeout(r, 0));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  /* the home page's preview: the same cabin, already lit and on the move (js/pv.js) */
  const pv = window.__pv || null;
  const drive = [];          /* things outside that go past: { o, len }, each one a pattern that repeats every len metres */
  if (pv) { pv.ms = 2200; pv.startAt = 0; }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#050507");
  scene.fog = new THREE.FogExp2("#050507", 0.011);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.02, 200);
  camera.rotation.order = "YXZ";

  /* ---------------- materials ---------------- */
  /* diamond quilting with stitch lines, as a colour map and a bump map */
  function quiltTexture(cells = 6) {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d"), step = 512 / cells;
    g.fillStyle = "#808080"; g.fillRect(0, 0, 512, 512);
    for (let i = -cells; i <= cells * 2; i++) {
      for (const dir of [1, -1]) {
        g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 7;
        g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step + dir * 512, 512); g.stroke();
        g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 2; g.setLineDash([7, 6]);
        g.beginPath(); g.moveTo(i * step + 6, 0); g.lineTo(i * step + 6 + dir * 512, 512); g.stroke();
        g.setLineDash([]);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  /* one quilted material; each panel's repeat goes into its own texture coordinates */
  const quilt = new THREE.MeshStandardMaterial({ color: "#d8d0c2", roughness: 0.62, bumpMap: quiltTexture(), bumpScale: 2.2 });
  const M = {
    leather: new THREE.MeshStandardMaterial({ color: "#1b1816", roughness: 0.72 }),
    cream: new THREE.MeshStandardMaterial({ color: "#cfc6b6", roughness: 0.6 }),
    grille: new THREE.MeshStandardMaterial({ color: "#6d6f73", roughness: 0.4, metalness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ color: "#131316", roughness: 0.55 }),
    metal: new THREE.MeshStandardMaterial({ color: "#8d8f94", roughness: 0.28, metalness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: "#2a1d16", roughness: 0.35, metalness: 0.1 }),
    glass: new THREE.MeshStandardMaterial({ color: "#060608", roughness: 0.12, metalness: 0.4 }),
    carpet: new THREE.MeshLambertMaterial({ color: "#0b0b0c" }),
    headliner: new THREE.MeshLambertMaterial({ color: "#3a3937" }),
    paint: new THREE.MeshStandardMaterial({ color: "#0e1116", roughness: 0.3, metalness: 0.75 }),
    tyre: new THREE.MeshStandardMaterial({ color: "#0a0a0a", roughness: 0.9 })
  };

  const car = new THREE.Group();
  scene.add(car);
  const box = (w, h, d, mat, x, y, z, r = 0.02, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.userData.box = [w, h, d];
    car.add(m);
    return m;
  };
  const quilted = (rep, ...at) => { const m = box(at[0], at[1], at[2], quilt, ...at.slice(3)); m.userData.rep = rep; return m; };
  const deg = THREE.MathUtils.degToRad;

  /* floor, roof, firewall, rear */
  box(1.7, 0.04, 2.7, M.carpet, 0, 0.1, 0.25, 0.01);
  box(1.72, 0.04, 2.0, M.headliner, 0, 1.37, 0.45, 0.02);
  box(1.66, 0.6, 0.05, M.trim, 0, 0.42, -1.02, 0.02);
  box(1.66, 0.75, 0.06, M.trim, 0, 0.95, 1.5, 0.03);

  /* dashboard: lower body, upper cowl, glass display, knee panel, wood band */
  box(1.62, 0.3, 0.46, M.trim, 0, 0.8, -0.8, 0.06);
  box(1.62, 0.07, 0.4, M.leather, 0, 0.975, -0.84, 0.03);
  box(1.6, 0.26, 0.22, M.trim, 0, 0.55, -0.66, 0.05);
  box(1.56, 0.035, 0.02, M.wood, 0, 0.86, -0.565, 0.008);
  /* slim vents */
  const ventM = new THREE.MeshStandardMaterial({ color: "#3a3b3f", roughness: 0.55, metalness: 0.6 });
  for (const vx of [-0.5, -0.18, 0.18, 0.5]) box(0.2, 0.026, 0.018, ventM, vx, 0.915, -0.566, 0.008);

  /* centre screen: a modest panel set into a housing that grows out of the cowl */
  /* stands just proud of the cowl's front edge, clear of the dash body, on a short foot into the cowl */
  box(0.12, 0.04, 0.06, M.trim, 0, 0.972, -0.648, 0.01);
  const glass = box(0.39, 0.165, 0.012, M.glass, 0, 1.052, -0.618, 0.006, deg(-14));
  const scr = document.createElement("canvas");
  /* drawn in 1200 × 504 units, stored at the size it is seen */
  const SW = 1200, SH = 504;
  scr.width = 512; scr.height = 215;
  const sx = scr.getContext("2d");
  sx.scale(512 / SW, 215 / SH);
  const scrTex = new THREE.CanvasTexture(scr);
  scrTex.colorSpace = THREE.SRGBColorSpace;
  scrTex.generateMipmaps = false; scrTex.minFilter = THREE.LinearFilter;
  /* kept below the bloom threshold so the display stays crisp */
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.375, 0.1575), new THREE.MeshBasicMaterial({ map: scrTex, toneMapped: false, color: new THREE.Color(0.6, 0.6, 0.6) }));
  screen.position.set(0, 0, 0.0065);
  glass.add(screen);

  /* driver's cluster in its own hooded binnacle behind the wheel */
  /* gauge pod sitting on the steering column, seen through the top of the wheel */
  box(0.07, 0.07, 0.1, M.trim, S * 0.37, 0.905, -0.47, 0.02);
  box(0.27, 0.105, 0.06, M.trim, S * 0.37, 0.965, -0.5, 0.03, deg(-16));
  box(0.28, 0.018, 0.08, M.leather, S * 0.37, 1.022, -0.495, 0.008, deg(-16));
  const cglass = box(0.24, 0.09, 0.01, M.glass, S * 0.37, 0.965, -0.468, 0.005, deg(-16));
  const clu = document.createElement("canvas");
  const CW = 1000, CH = 372;
  clu.width = 400; clu.height = 149;
  const cx = clu.getContext("2d");
  cx.scale(400 / CW, 149 / CH);
  const cluTex = new THREE.CanvasTexture(clu);
  cluTex.colorSpace = THREE.SRGBColorSpace;
  cluTex.generateMipmaps = false; cluTex.minFilter = THREE.LinearFilter;
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.232, 0.0863), new THREE.MeshBasicMaterial({ map: cluTex, toneMapped: false, color: new THREE.Color(0.6, 0.6, 0.6) }));
  cluster.position.set(0, 0, 0.0055);
  cglass.add(cluster);

  /* centre console + armrest + wood inlay */
  box(0.28, 0.42, 1.0, M.trim, 0, 0.36, -0.2, 0.05);
  box(0.3, 0.07, 0.46, M.leather, 0, 0.6, 0.16, 0.035);
  box(0.2, 0.012, 0.42, M.wood, 0, 0.575, -0.38, 0.005);
  box(0.06, 0.03, 0.06, M.metal, 0, 0.6, -0.5, 0.015);

  /* steering wheel on the driver side */
  const wheel = new THREE.Group();
  wheel.position.set(S * 0.37, 0.86, -0.27);
  wheel.rotation.x = deg(-24);
  car.add(wheel);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.019, 14, 60), M.leather);
  wheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 32), M.trim);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (const a of [0, 180, 270]) {
    const sp = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.035, 0.02, 2, 0.008), M.metal);
    sp.position.set(Math.cos(deg(a)) * 0.1, Math.sin(deg(a)) * 0.1, 0);
    sp.rotation.z = deg(a);
    wheel.add(sp);
  }
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.3, 16), M.trim);
  column.position.set(S * 0.37, 0.8, -0.45);
  column.rotation.x = deg(62);
  column.scale.y = 1.25;
  car.add(column);

  await breathe();

  /* seats */
  function seat(x, z, w = 0.54) {
    box(w, 0.15, 0.54, M.cream, x, 0.42, z, 0.07);
    quilted([1.6, 1.6], w * 0.6, 0.025, 0.42, x, 0.5, z - 0.02, 0.012);
    box(0.09, 0.08, 0.5, M.cream, x - w / 2 + 0.045, 0.52, z, 0.04);
    box(0.09, 0.08, 0.5, M.cream, x + w / 2 - 0.045, 0.52, z, 0.04);
    const back = box(w, 0.72, 0.16, M.cream, x, 0.83, z + 0.29, 0.075, deg(-12));
    quilted([1.6, 2.2], w * 0.58, 0.52, 0.02, x, 0.82, z + 0.205, 0.01, deg(-12));
    box(0.1, 0.56, 0.2, M.cream, x - w / 2 + 0.05, 0.8, z + 0.26, 0.05, deg(-12));
    box(0.1, 0.56, 0.2, M.cream, x + w / 2 - 0.05, 0.8, z + 0.26, 0.05, deg(-12));
    box(0.3, 0.2, 0.12, M.cream, x, 1.25, z + 0.38, 0.06, deg(-8));
    box(0.24, 0.12, 0.05, M.leather, x, 1.24, z + 0.32, 0.025, deg(-8));
    return back;
  }
  seat(-0.37, 0.05);
  seat(0.37, 0.05);
  box(1.42, 0.15, 0.52, M.cream, 0, 0.42, 1.0, 0.06);
  box(1.42, 0.64, 0.16, M.cream, 0, 0.8, 1.3, 0.07, deg(-10));
  quilted([4, 1.8], 1.2, 0.46, 0.02, 0, 0.8, 1.215, 0.01, deg(-10));

  /* doors (inner panel, armrest, outer skin) and the window frame */
  const doorZ0 = -0.92, doorZ1 = 1.4;
  for (const side of [-1, 1]) {
    box(0.08, 0.86, doorZ1 - doorZ0, M.trim, side * 0.82, 0.57, (doorZ0 + doorZ1) / 2, 0.03);
    box(0.11, 0.05, 0.95, M.cream, side * 0.765, 0.72, -0.02, 0.025);
    quilted([4, 0.8], 0.012, 0.26, 1.5, side * 0.779, 0.98 - 0.13 - 0.07, 0.15, 0.004);
    box(0.06, 0.1, 0.7, M.trim, side * 0.775, 0.36, -0.12, 0.02);
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 40), M.grille);
    sp.rotation.z = Math.PI / 2; sp.position.set(side * 0.776, 0.5, -0.62); car.add(sp);
    box(0.03, 0.025, 0.16, M.metal, side * 0.74, 0.755, -0.3, 0.008);
    box(0.03, 0.9, doorZ1 - doorZ0 + 0.2, M.paint, side * 0.9, 0.55, (doorZ0 + doorZ1) / 2, 0.012);
    box(0.06, 0.03, 2.5, M.paint, side * 0.86, 1.35, 0.3, 0.015);
    box(0.07, 0.4, 0.1, M.paint, side * 0.84, 1.16, 0.62, 0.02);
    const aP = box(0.07, 0.54, 0.08, M.paint, side * 0.83, 1.16, -0.68, 0.02, deg(-48));
    aP.position.z = -0.72;
    box(0.07, 0.4, 0.1, M.paint, side * 0.84, 1.16, 1.42, 0.02);
  }

  /* rear-view mirror and door mirrors */
  box(0.26, 0.07, 0.025, M.trim, 0, 1.26, -0.42, 0.02);
  box(0.02, 0.06, 0.02, M.trim, 0, 1.32, -0.4, 0.008);
  for (const side of [-1, 1]) box(0.08, 0.13, 0.2, M.paint, side * 1.0, 1.05, -0.78, 0.04, 0, side * 0.3);

  await breathe();

  /* outside: road, a few wheels under the sills for the fall, city bokeh */
  const roadTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#1a1b1e"; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5000; i++) { const v = 18 + Math.random() * 34; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    return c;
  })();
  const asphalt = new THREE.CanvasTexture(roadTex);
  asphalt.colorSpace = THREE.SRGBColorSpace;
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(40, 40);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ map: asphalt, color: "#7a7c82" }));
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.38;
  scene.add(road);
  /* everything along the street is one repeating pattern per kind: drawn twice end to end and slid along as a whole */
  const plain = (geo, x, y, z) => { const g = geo.index ? geo.toNonIndexed() : geo; g.translate(x, y, z); return g; };
  function street(geos, mat, len) {
    const g = new THREE.Group(), geo = mergeGeometries(geos), a = new THREE.Mesh(geo, mat); g.add(a);
    if (pv && len > 20) { const b = new THREE.Mesh(geo, mat); b.position.z = -len; g.add(b); }
    scene.add(g); if (pv) drive.push({ o: g, len }); return g;
  }
  const dashes = [];
  for (let z = -40; z < 40; z += 6) dashes.push(plain(new THREE.PlaneGeometry(0.14, 3).rotateX(-Math.PI / 2), -2.7 * S, -0.375, z));
  street(dashes, new THREE.MeshLambertMaterial({ color: "#c9c6bb" }), 84);
  scene.add(new THREE.Mesh(mergeGeometries([-1, 1].map((side) => plain(new THREE.BoxGeometry(0.3, 0.16, 90), side * 4.4, -0.3, 0))), new THREE.MeshLambertMaterial({ color: "#3a3a3d" })));
  for (const [wx, wz] of [[-0.86, -1.25], [0.86, -1.25], [-0.86, 1.8], [0.86, 1.8]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 32), M.tyre);
    t.rotation.z = Math.PI / 2;
    t.position.set(wx, -0.04, wz);
    car.add(t);
  }
  const lower = box(1.86, 0.36, 4.6, M.paint, 0, -0.08, 0.3, 0.1);
  lower.material = M.paint;

  const dot = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  {
    const N = 380, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    const tones = [[1, 0.72, 0.42], [1, 0.86, 0.66], [0.55, 0.75, 1], [1, 0.42, 0.32], [0.9, 0.9, 1]];
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 60;
      pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = -0.25 + Math.pow(Math.random(), 2.6) * 6; pos[i * 3 + 2] = Math.sin(a) * r;
      const t = tones[(Math.random() * tones.length) | 0], k = 0.45 + Math.random() * 0.7;
      col[i * 3] = t[0] * k; col[i * 3 + 1] = t[1] * k; col[i * 3 + 2] = t[2] * k;
    }
    const gpts = new THREE.BufferGeometry();
    gpts.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    gpts.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (pv) {
      for (let i = 0; i < N; i++) { const s = i & 1 ? 1 : -1; pos[i * 3] = s * (6 + Math.random() * 38); pos[i * 3 + 2] = -170 + Math.random() * 190; }
    }
    const glow = new THREE.Points(gpts, new THREE.PointsMaterial({ size: 0.38, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    const glows = new THREE.Group(); glows.add(glow); scene.add(glows);
    if (pv) { const far = glow.clone(); far.position.z = -190; glows.add(far); drive.push({ o: glows, len: 190 }); }

    /* buildings with lit windows */
    const win = document.createElement("canvas"); win.width = 128; win.height = 256;
    const wg = win.getContext("2d");
    wg.fillStyle = "#07080b"; wg.fillRect(0, 0, 128, 256);
    for (let y = 4; y < 252; y += 8) for (let x = 4; x < 126; x += 6) {
      if (Math.random() < 0.2) { const w = Math.random(); wg.fillStyle = w < 0.72 ? "rgba(255,190,115,.85)" : w < 0.93 ? "rgba(190,210,255,.75)" : "rgba(255,120,90,.7)"; wg.fillRect(x, y, 3, 4); }
    }
    const winTex = new THREE.CanvasTexture(win);
    winTex.colorSpace = THREE.SRGBColorSpace;
    winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
    const blocks = [], turn = new THREE.Object3D();
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = 48 + Math.random() * 55;
      const w = 10 + Math.random() * 14, h = 14 + Math.random() * 50, d = 10 + Math.random() * 12;
      const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed(), uv = geo.attributes.uv, u0 = Math.random(), v0 = Math.random();
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w / 12 + u0, uv.getY(k) * h / 18 + v0);
      /* on the move they line the street instead of ringing the car */
      if (pv) geo.translate((i & 1 ? 1 : -1) * (w / 2 + 9 + Math.random() * 16), h / 2 - 0.4, -190 + (i / 40) * 220);
      else { turn.position.set(Math.cos(a) * r, h / 2 - 0.4, Math.sin(a) * r); turn.lookAt(0, h / 2 - 0.4, 0); turn.updateMatrix(); geo.applyMatrix4(turn.matrix); }
      blocks.push(geo);
    }
    /* only their windows can be seen at night, so they need no lighting */
    street(blocks, new THREE.MeshBasicMaterial({ map: winTex, color: new THREE.Color(0.38, 0.38, 0.38) }), 220);
    /* street lamps along the kerb */
    const poles = [], heads = [];
    for (let z = pv ? -144 : -14; z <= 16; z += 10) for (const side of [-1, 1]) {
      poles.push(plain(new THREE.CylinderGeometry(0.05, 0.07, 6, 6), side * 5.2, 2.6, z));
      heads.push(plain(new THREE.SphereGeometry(0.16, 8, 6), side * 4.7, 5.6, z));
    }
    street(poles, new THREE.MeshBasicMaterial({ color: "#15110d" }), 10);
    street(heads, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 1.0), toneMapped: false }), 10);
  }
  await breathe();

  /* ---------------- the four light zones (LED order = the real strip) ----------------
     seg 0 (73): dash sweep · seg 1 (34): driver door · seg 2 (56): console, both sides · seg 3 (34): passenger door */
  const zones = [];
  function lightLine(points, idx, radius = 0.0045, ends = 0) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    /* a flat ribbon down the middle of the line, two corners at each step; the shader turns it to face the camera.
       led runs from the line's first LED to its last, so it reads its colour straight out of the strip. With ends, the line
       has faded out by that share of the way from its middle to its tips, before the curve of the dash can cut it off. */
    const n = Math.max(24, idx.length * 2), at = [], dir = [], side = [], led = [], index = [];
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), fade = ends ? 1 - smooth(ends * 0.3, ends, Math.abs(i / n * 2 - 1)) : 1;
      for (const q of [-1, 1]) { at.push(p.x, p.y, p.z); dir.push(t.x, t.y, t.z); side.push(q, radius); led.push((idx[0] + 0.5 + i / n * (idx.length - 1)) / 197, fade, smooth(0, 0.16, Math.min(i, n - i) / n)); }
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const geo = new THREE.BufferGeometry().setIndex(index);
    for (const [k, v, w] of [["position", at, 3], ["dir", dir, 3], ["side", side, 2], ["led", led, 3]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(v, w));
    zones.push({ geo, idx, curve });
  }
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const D = S; /* driver side sign */
  lightLine([[-0.79, 0.9, -0.63], [-0.5, 0.895, -0.581], [0, 0.893, -0.571], [0.5, 0.895, -0.581], [0.79, 0.9, -0.63]].map(([x, y, z]) => [x * (RHD ? 1 : -1), y, z]), range(0, 73), 0.0019, 0.42);
  lightLine([[D * 0.776, 0.905, -0.66], [D * 0.774, 0.92, 0.0], [D * 0.774, 0.915, 0.72], [D * 0.776, 0.9, 1.25]], range(73, 107));
  lightLine([[-0.142, 0.585, -0.66], [-0.142, 0.585, 0.38]], range(107, 135), 0.0038);
  lightLine([[0.142, 0.585, -0.66], [0.142, 0.585, 0.38]], range(135, 163), 0.0038);
  lightLine([[-D * 0.776, 0.905, -0.66], [-D * 0.774, 0.92, 0.0], [-D * 0.774, 0.915, 0.72], [-D * 0.776, 0.9, 1.25]], range(163, 197));

  /* roof rails echo the door zones; door-pocket lines too */
  lightLine([[D * 0.7, 1.345, -0.3], [D * 0.71, 1.35, 0.5], [D * 0.7, 1.345, 1.2]], range(73, 107), 0.004);
  lightLine([[-D * 0.7, 1.345, -0.3], [-D * 0.71, 1.35, 0.5], [-D * 0.7, 1.345, 1.2]], range(163, 197), 0.004);
  lightLine([[D * 0.742, 0.415, -0.46], [D * 0.742, 0.415, 0.22]], range(73, 107), 0.0035);
  lightLine([[-D * 0.742, 0.415, -0.46], [-D * 0.742, 0.415, 0.22]], range(163, 197), 0.0035);

  /* the four zones again, as seams in the passenger-side dash face */
  /* each one runs the full width of the dash, following its contour: cowl seam, wood band, knee seam */
  [[0, 73, 0.948, -0.62], [73, 107, 0.877, -0.567], [107, 163, 0.842, -0.567], [163, 197, 0.68, -0.552]].forEach(([a, b, y, z]) => {
    lightLine([[-0.79, y, z - 0.05], [-0.45, y, z - 0.005], [0, y, z + 0.008], [0.45, y, z - 0.005], [0.79, y, z - 0.05]], range(a, b), 0.0019, 0.62);
  });

  /* the strip itself: 197 pixels, sent once a frame, drawn by every line in one go */
  const strip = new Uint8Array(197 * 4).fill(255), stripTex = new THREE.DataTexture(strip, 197, 1);
  stripTex.colorSpace = THREE.SRGBColorSpace; stripTex.minFilter = stripTex.magFilter = THREE.LinearFilter; stripTex.needsUpdate = true;
  /* These lines are far brighter than anything beside them and often only a pixel wide, so multisampling can't smooth them:
     even a sliver of one fills its pixel. Each fades out across its own edge instead, and never gets thinner than a pixel.
     They sit in seams, so their depth is taken a little nearer, or the dash would cut them into steps. */
  const glow = { strip: { value: stripTex }, gain: { value: 1 }, rows: { value: 1 } };
  const ribbon = (halo) => new THREE.ShaderMaterial({
    uniforms: glow, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    defines: halo ? { HALO: "" } : {}, blending: halo ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute vec3 dir; attribute vec2 side; attribute vec3 led; uniform float rows; varying vec3 vLed; varying float vOff, vHalf;
      void main() {
        vec4 c = modelViewMatrix * vec4(position, 1.0);
        vec3 t = (modelViewMatrix * vec4(dir, 0.0)).xyz, across = cross(t, c.xyz);
        float px = 2.0 * max(-c.z, 0.02) / (projectionMatrix[1][1] * rows), wide = max(side.y, 0.85 * px);
        float reach = wide + px, lift = side.y + 0.002;
        vLed = led; vHalf = wide / px; vOff = side.x * (vHalf + 1.0);
        #ifdef HALO
          reach = 0.018 + 9.0 * side.y + 5.0 * px; lift = 0.03; vOff = side.x;
        #endif
        c.xyz += across / max(length(across), 1e-5) * side.x * reach;
        gl_Position = projectionMatrix * c;
        vec4 near = projectionMatrix * vec4(c.xyz * (1.0 - min(0.5, lift / length(c.xyz))), 1.0);
        gl_Position.z = near.z / near.w * gl_Position.w;
      }`,
    fragmentShader: `
      uniform sampler2D strip; uniform float gain; varying vec3 vLed; varying float vOff, vHalf;
      void main() {
        vec3 led = texture2D(strip, vec2(vLed.x, 0.5)).rgb;
        #ifdef HALO
          float d = 1.0 - abs(vOff);
          gl_FragColor = vec4(led * gain * (0.17 * d * d * d + 0.75 * pow(d, 9.0)), vLed.y * vLed.z);
        #else
          float a = clamp((vHalf + 1.0 - abs(vOff)) * 0.5, 0.0, 1.0);
          /* a lit strip is hottest down its middle, where it nears white */
          led = mix(led, vec3(max(led.r, max(led.g, led.b))), 0.14 * a);
          gl_FragColor = vec4(led * gain * 2.0, a * a * a * vLed.y);
        #endif
      }`
  });
  /* the lines, and round them their own glow. It costs next to nothing, so unlike the bloom it is there at every level */
  const lines = new THREE.Mesh(mergeGeometries(zones.map((z) => z.geo)), ribbon(false)), halo = new THREE.Mesh(lines.geometry, ribbon(true));
  lines.frustumCulled = halo.frustumCulled = false; lines.renderOrder = 1; car.add(halo, lines);

  /* light spill onto the cabin: the dash, a door each side, the footwells */
  const spill = [
    { light: new THREE.PointLight(0xffffff, 0, 2.2, 1.6), at: [0, 1.0, -0.15], idx: range(0, 73), k: 0.9 },
    { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.6), at: [D * 0.62, 0.95, 0.15], idx: range(73, 107), k: 1.2 },
    { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.6), at: [-D * 0.62, 0.95, 0.15], idx: range(163, 197), k: 1.2 },
    { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.4), at: [0, 0.25, -0.5], idx: range(107, 163), k: 2.4 }
  ];
  spill.forEach((s) => { s.light.position.set(...s.at); car.add(s.light); });
  const hemi = new THREE.HemisphereLight(0x3a3f55, 0x050505, 0.18);
  scene.add(hemi);
  /* the dead cabin is lit by one plain dome light, as if the doors had just shut; it shares the first of the world lights */
  const domeLens = box(0.16, 0.012, 0.07, new THREE.MeshBasicMaterial({ color: 0xfff1dc, toneMapped: false }), 0, 1.348, 0.25, 0.004);
  /* the album's world: three wide lights in the cover's colours, filling headliner, dash and footwells */
  const worldLights = [
    { light: new THREE.PointLight(0xffffff, 0, 3.4, 1.2), at: [0, 1.28, 0.55], c: 0, k: 1.5 },
    { light: new THREE.PointLight(0xffffff, 0, 3.0, 1.2), at: [0, 0.95, -0.35], c: 1, k: 1.3 },
    { light: new THREE.PointLight(0xffffff, 0, 2.6, 1.3), at: [0, 0.3, 0.05], c: 2, k: 1.6 }
  ];
  worldLights.forEach((w) => { w.light.position.set(...w.at); car.add(w.light); });
  const moon = new THREE.DirectionalLight(0x8090b0, 0.25);
  moon.position.set(-3, 6, 2);
  scene.add(moon);

  /* ---------------- one mesh per material ----------------
     The cabin is about a hundred parts that never move. Their shapes are kept for the line drawing, then joined up. */
  await breathe();
  const partsOf = [];
  {
    car.updateMatrixWorld(true);
    const live = new Set([lines, halo, screen, cluster, domeLens]), groups = new Map(), gone = [];
    car.traverse((o) => {
      if (!o.isMesh || o === lines || o === halo || o === screen || o === cluster) return;
      partsOf.push({ box: o.userData.box, geo: o.geometry, at: o.matrixWorld.clone() });
      if (live.has(o)) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), rep = o.userData.rep;
      if (rep) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep[0], uv.getY(i) * rep[1]); }
      g.clearGroups(); g.applyMatrix4(o.matrixWorld);
      if (!groups.has(o.material)) groups.set(o.material, []);
      groups.get(o.material).push(g); gone.push(o);
    });
    for (const m of [screen, cluster]) car.attach(m);
    for (const o of gone) o.parent.remove(o);
    for (const [mat, list] of groups) car.add(new THREE.Mesh(mergeGeometries(list), mat));
  }
  await breathe();

  /* ---------------- post: bloom on the light lines ---------------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.38, 0.3, 0.72);
  /* one bad pixel (a glancing highlight dividing by nothing) would otherwise be blurred into a black square */
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace(/vec4 texel = texture2D\( tDiffuse, vUv \);/, "vec4 texel = texture2D( tDiffuse, vUv ); if ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 ); texel = min( texel, vec4( 24.0 ) );");
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  /* the cabin is always drawn into the same buffer, so only that one needs smooth edges */
  composer.passes[2].needsSwap = false; composer.renderTarget2.samples = 4;

  let baseFov = 76, holdFov = 1;
  let cw = 0, ch = 0;   /* the canvas's size on the page */
  function resize() {
    if (pv && pv.k > 0) return;
    cw = canvas.clientWidth; ch = canvas.clientHeight;
    if (!cw || !ch) return;
    camera.aspect = cw / ch;
    baseFov = cw / ch < 0.8 ? 96 : cw / ch < 1.2 ? 86 : 76;
    camera.fov = baseFov + 14 * holdFov;
    camera.updateProjectionMatrix();
  }
  /* the shared governor picks the pixel ratio and says when the buffers have to follow */
  function fitBuffers(w, h) {
    if (!w || !h) return false;
    const changed = window.__gfx.fit(renderer, w, h, 0.5);
    if (changed) {
      composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
      glow.rows.value = composer.renderTarget2.height;
      /* the glow is a blur, so it is worked out on a smaller picture: it was half the cost of a frame */
      const k = Math.min(1, 0.75 / renderer.getPixelRatio()); bloom.setSize(composer.renderTarget2.width * k, composer.renderTarget2.height * k);
    }
    bloom.enabled = window.__gfx.level < window.__gfx.last;
    return changed;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* between the front seats, looking out over the dash */
  const SEAT = { x: 0, y: 1.1, z: 0.26, pitch: -3 };

  /* ---------------- the freeze ----------------
     Fog in the page's own colour takes every surface to black while the edges, which ignore fog, stay: what is left is
     the cabin as a night drawing with its light still burning. */
  let edgeMat = null;
  let edges = null;
  function drawEdges() {
    if (edges) return;
    edgeMat = new THREE.LineBasicMaterial({ color: 0xece9e0, transparent: true, opacity: 0, fog: false, depthWrite: false });
    const geos = partsOf.map((q) => new THREE.EdgesGeometry(q.box ? new THREE.BoxGeometry(...q.box) : q.geo, q.box ? 1 : 32).applyMatrix4(q.at)).filter((g) => g.attributes.position.count);
    /* a torus has no hard edges, so the wheel's rim is drawn as the two circles a draughtsman would use */
    for (const r of [0.166, 0.204]) {
      const pts = []; for (let i = 0; i < 72; i++) for (const q of [i, i + 1]) { const a = q / 72 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
      geos.push(new THREE.BufferGeometry().setFromPoints(pts).applyMatrix4(wheel.matrixWorld));
    }
    edges = new THREE.LineSegments(mergeGeometries(geos), edgeMat); edges.visible = false; car.add(edges); partsOf.length = 0;
  }
  let frozen = false, fz = 0, lift = 0;
  /* the light the cabin shows: the engine's live frame, sliding over to the held beat as the freeze comes in */
  const frameOf = () => ({ rs: new Float32Array(197), gs: new Float32Array(197), bs: new Float32Array(197), bass: 0 });
  const show = frameOf(), livef = frameOf();
  function takeFrame(E, dt, hold) {
    if (hold < 1) {
      const k = reduceMotion ? 1 - Math.exp(-dt / 0.9) : 1;   /* asked for less motion: the light drifts instead of beating */
      for (const c of ["rs", "gs", "bs"]) for (let i = 0; i < 197; i++) livef[c][i] += (E[c][i] - livef[c][i]) * k;
      livef.bass += ((E.liveBass || 0) - livef.bass) * k;
    }
    const beat = hold > 0 && window.__beat && window.__beat.leds;   /* the exact beat act two follows, once it is analysed */
    ["rs", "gs", "bs"].forEach((c, n) => { for (let i = 0; i < 197; i++) { const v = livef[c][i]; show[c][i] = beat ? v + (beat[i * 3 + n] - v) * hold : v; } });
    show.bass = livef.bass + (0.6 - livef.bass) * hold;
  }

  /* ---------------- the screen: passenger | phone projection | cluster ---------------- */
  const coverCache = { src: "", img: null, soft: null };
  /* the blurred backdrop, made once per cover: shrunk to a few pixels and stretched back */
  function softCover(img) {
    const c = document.createElement("canvas"); c.width = c.height = 12;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, 12, 12); return c;
  }
  let screenKey = "", clusterKey = "";
  function rgbCss(c, a = 1) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  const hits = [];
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  const font = (w, px) => `${w} ${px}px 'Segoe UI', system-ui, -apple-system, sans-serif`;
  function drawScreen() {
    const R = bus();
    const W = SW, H = SH;
    const on = !!(R && R.on), [cur, dur] = R && R.time ? R.time() : [0, 0];
    const cover = R && R.coverSrc;
    if (cover && cover !== coverCache.src) { coverCache.src = cover; coverCache.soft = null; coverCache.img = new Image(); coverCache.img.src = cover; }
    const art = coverCache.img && coverCache.img.complete && coverCache.img.naturalWidth ? coverCache.img : null;
    /* the picture changes when the song, the button or the clock does, so that is when it is drawn and sent */
    const key = [R && R.title, R && R.artist, art ? coverCache.src : "", on, Math.floor(cur), Math.floor(dur)].join("|");
    if (key === screenKey) return;
    screenKey = key;
    hits.length = 0;
    const pal = R ? R.engine.cur : [[30, 20, 50], [255, 60, 170], [70, 200, 255]];
    sx.fillStyle = "#0c0c10"; sx.fillRect(0, 0, W, H);
    if (art) {
      coverCache.soft = coverCache.soft || softCover(art);
      sx.globalAlpha = 0.35; sx.drawImage(coverCache.soft, -100, -300, W + 200, W + 200); sx.globalAlpha = 1;
      sx.fillStyle = "rgba(6,6,9,.45)"; sx.fillRect(0, 0, W, H);
    }
    const cs = H - 80, cx0 = 40, cy0 = 40;
    sx.fillStyle = rgbCss(pal[1], 0.35);
    sx.beginPath(); sx.roundRect(cx0, cy0, cs, cs, 22); sx.fill();
    if (art) { sx.save(); sx.beginPath(); sx.roundRect(cx0, cy0, cs, cs, 22); sx.clip(); sx.drawImage(art, cx0, cy0, cs, cs); sx.restore(); }
    const tx = cx0 + cs + 44, tw = W - tx - 44;
    sx.fillStyle = "#fff"; sx.font = font(700, 50);
    sx.fillText(fit((R && R.title) || "Rave Mode", tw), tx, 112);
    sx.fillStyle = "rgba(255,255,255,.66)"; sx.font = font(500, 30);
    sx.fillText(fit((R && R.artist) || "Tap play", tw), tx, 158);
    const prog = dur ? cur / dur : 0;
    sx.fillStyle = "rgba(255,255,255,.18)"; sx.beginPath(); sx.roundRect(tx, 204, tw, 7, 3.5); sx.fill();
    sx.fillStyle = "#fff"; sx.beginPath(); sx.roundRect(tx, 204, Math.max(7, tw * prog), 7, 3.5); sx.fill();
    sx.fillStyle = "rgba(255,255,255,.5)"; sx.font = font(500, 22);
    sx.fillText(mmss(cur), tx, 244);
    sx.textAlign = "right"; sx.fillText(dur ? mmss(dur) : "--:--", tx + tw, 244); sx.textAlign = "left";
    /* previous · play/pause · next */
    const by = 370, mid = tx + tw / 2;
    sx.fillStyle = "#fff";
    const tri = (x, dir, h) => { sx.beginPath(); sx.moveTo(x, by - h); sx.lineTo(x + dir * h * 1.3, by); sx.lineTo(x, by + h); sx.closePath(); sx.fill(); };
    const px0 = mid - 180;
    sx.fillRect(px0 - 4, by - 24, 8, 48); tri(px0 + 42, -1, 24);
    hits.push({ x: px0 - 40, y: by - 60, w: 120, h: 120, act: () => R.prev() });
    sx.beginPath(); sx.arc(mid, by, 56, 0, Math.PI * 2); sx.fillStyle = "rgba(255,255,255,.95)"; sx.fill();
    sx.fillStyle = "#0c0c10";
    if (on) { sx.fillRect(mid - 19, by - 24, 13, 48); sx.fillRect(mid + 6, by - 24, 13, 48); }
    else { sx.beginPath(); sx.moveTo(mid - 15, by - 26); sx.lineTo(mid + 27, by); sx.lineTo(mid - 15, by + 26); sx.closePath(); sx.fill(); }
    hits.push({ x: mid - 66, y: by - 66, w: 132, h: 132, act: () => R.toggle() });
    sx.fillStyle = "#fff";
    const nx0 = mid + 140;
    tri(nx0, 1, 24); sx.fillRect(nx0 + 33, by - 24, 8, 48);
    hits.push({ x: nx0 - 30, y: by - 60, w: 120, h: 120, act: () => R.next() });
    scrTex.needsUpdate = true;
  }

  /* the cluster: a normal pair of dials, sized for the binnacle */
  function drawCluster() {
    const W = CW, H = CH, d = new Date(), key = d.getHours() * 60 + d.getMinutes();
    if (key === clusterKey) return;
    clusterKey = key;
    cx.fillStyle = "#050507"; cx.fillRect(0, 0, W, H);
    const dial = (x, y, r, value, unit, ticks) => {
      const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      cx.lineCap = "round"; cx.strokeStyle = "rgba(255,255,255,.16)"; cx.lineWidth = 7;
      cx.beginPath(); cx.arc(x, y, r, a0, a1); cx.stroke();
      cx.fillStyle = "rgba(255,255,255,.5)"; cx.font = font(500, 17); cx.textAlign = "center";
      ticks.forEach((t, i) => { const a = a0 + (a1 - a0) * (i / (ticks.length - 1)); cx.fillText(t, x + Math.cos(a) * (r - 28), y + Math.sin(a) * (r - 28) + 6); });
      const an = a0 + 0.04;
      cx.strokeStyle = "#ff5a2a"; cx.lineWidth = 5; cx.lineCap = "round";
      cx.beginPath(); cx.moveTo(x + Math.cos(an) * 36, y + Math.sin(an) * 36); cx.lineTo(x + Math.cos(an) * (r - 12), y + Math.sin(an) * (r - 12)); cx.stroke();
      cx.fillStyle = "#fff"; cx.font = font(300, 64); cx.fillText(value, x, y + 18);
      cx.fillStyle = "rgba(255,255,255,.5)"; cx.font = font(600, 17); cx.fillText(unit, x, y + 46);
      cx.textAlign = "left"; cx.lineCap = "butt";
    };
    dial(250, 178, 140, "0", "km/h", ["0", "60", "120", "180", "240"]);
    dial(750, 178, 140, "P", "READY", ["0", "", "50", "", "100"]);
    cx.fillStyle = "rgba(255,255,255,.7)"; cx.font = font(600, 22); cx.textAlign = "center";
    cx.fillText(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`, 500, 60);
    cx.fillStyle = "rgba(255,255,255,.45)"; cx.font = font(500, 18);
    cx.fillText("22°C  ·  412 km", 500, 352);
    cx.textAlign = "left";
    cluTex.needsUpdate = true;
  }

  /* clicks on the display → the same controls as the hidden HTML player */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitAt(ev) {
    if (holdNow < 0.5) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const it = ray.intersectObject(screen)[0];
    if (!it || !it.uv) return null;
    const u = RHD ? it.uv.x : 1 - it.uv.x;
    const x = u * SW, y = (1 - it.uv.y) * SH;
    return hits.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) || null;
  }
  canvas.addEventListener("click", (ev) => {
    const h = hitAt(ev);
    if (h) { h.act(); setTimeout(drawScreen, 60); } else if (bus() && bus().wake) bus().wake();
  });
  canvas.addEventListener("pointermove", (ev) => { canvas.style.cursor = hitAt(ev) ? "pointer" : ""; });

  function fit(text, max) {
    if (sx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && sx.measureText(t + "…").width > max) t = t.slice(0, -1);
    return t + "…";
  }

  /* ---------------- drive the lights from the engine ---------------- */
  /* LED values are sRGB PWM. Vertex colours and light colours are linear, so they have to be decoded first,
     otherwise every colour gets lifted toward grey. A little extra saturation makes up for what the LEDs'
     own diffusion adds in the real strip. */
  const SAT = 1.45, LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function saturate(r, g, b, out, o) {
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let rr = l + (r - l) * SAT, gg = l + (g - l) * SAT, bb = l + (b - l) * SAT;
    const lo = Math.min(rr, gg, bb);
    if (lo < 0) { rr -= lo; gg -= lo; bb -= lo; }
    const hi = Math.max(rr, gg, bb), keep = Math.max(r, g, b);
    const k = hi > 0 ? keep / hi : 0;
    out[o] = Math.min(255, Math.round(rr * k)); out[o + 1] = Math.min(255, Math.round(gg * k)); out[o + 2] = Math.min(255, Math.round(bb * k));
  }
  function saturateLin(r, g, b, out) { saturate(r, g, b, out, 0); for (let i = 0; i < 3; i++) out[i] = LIN[out[i]]; }
  const tmpLin = new Float32Array(3);
  let domeOn = 0, liveBass = 0;
  function updateLights() {
    const R = bus();
    if (!R) return;
    const E = R.engine;
    const boost = (1.9 + 3.2 * fz) * world * (1 - lift); /* linear, so this is gentler than it looks; lines still cross the bloom threshold on hits */
    for (let i = 0; i < 197; i++) saturate(show.rs[i], show.gs[i], show.bs[i], strip, i * 4);   /* the texture is sRGB, so the GPU decodes it */
    stripTex.needsUpdate = true; glow.gain.value = boost;
    for (const s of spill) {
      let r0 = 0, g0 = 0, b0 = 0;
      for (const i of s.idx) { r0 += show.rs[i]; g0 += show.gs[i]; b0 += show.bs[i]; }
      const n = s.idx.length;
      r0 /= n; g0 /= n; b0 /= n;
      const lum = Math.max(r0, g0, b0) / 255;
      saturateLin(r0, g0, b0, tmpLin);
      const m = Math.max(tmpLin[0], tmpLin[1], tmpLin[2]) || 1;
      s.light.color.setRGB(tmpLin[0] / m, tmpLin[1] / m, tmpLin[2] / m);
      s.light.intensity = lum * s.k * 0.9 * world;
    }
    /* the cover's colours fill the cabin; the bass swells them */
    const bass = show.bass;
    const domeI = (1 - world) * 1.15 * domeOn;
    for (const w of worldLights) {
      const c = E.cur[w.c] || E.cur[0];
      saturateLin(c[0], c[1], c[2], tmpLin);
      const m = Math.max(tmpLin[0], tmpLin[1], tmpLin[2]) || 1;
      const k = world * w.k * (0.55 + 0.9 * bass) / m, d = w.c === 0 ? domeI : 0, g = w.c === 1 ? 0.25 : 0;   /* plus the dome light, and the screen's own glow */
      w.light.color.setRGB(tmpLin[0] * (k + g) + d, tmpLin[1] * (k + g) + d * 0.88, tmpLin[2] * (k + g) + d * 0.72);
      w.light.intensity = 1;
    }
    domeLens.material.color.setRGB(1, 0.95, 0.86).multiplyScalar(0.15 + 0.85 * (1 - world) * domeOn);
    hemi.intensity = 0.18 + 0.2 * world;
    liveBass = bass;
  }

  /* ---------------- inside the album ----------------
     The cover appears alone in a dead cabin. Then it breaks into its own pixels and they stream into the cabin's light
     lines; each line lights as its colour lands. How far the stream has come is a time t, which the scroll sets. */
  const fx = flowCv.getContext("2d");
  const FLOW_SCALE = mobile ? 0.5 : 0.6;
  let flowW = 0, flowH = 0, burstT = -1, flowKey = "", flowAt = -1;
  const parts = [];
  function sizeFlow() {
    const r = flowCv.getBoundingClientRect();
    flowW = Math.max(1, Math.round(r.width * FLOW_SCALE)); flowH = Math.max(1, Math.round(r.height * FLOW_SCALE));
    if (flowCv.width !== flowW || flowCv.height !== flowH) { flowCv.width = flowW; flowCv.height = flowH; }
  }
  new ResizeObserver(() => { sizeFlow(); flowKey = ""; flowAt = -1; }).observe(flowCv);
  /* landing points along every light line, in world space */
  const landing = [];
  scene.updateMatrixWorld(true);
  for (const z of zones) for (let i = 0; i <= 24; i++) landing.push(z.curve.getPointAt(i / 24));
  const vtmp = new THREE.Vector3();
  const toScreen = (v) => { vtmp.copy(v).project(camera); return [(vtmp.x + 1) / 2 * flowW, (1 - vtmp.y) / 2 * flowH, vtmp.z < 1]; };
  const sample = document.createElement("canvas");
  const G = 26;
  sample.width = sample.height = G;
  const sx2 = sample.getContext("2d", { willReadFrequently: true });
  /* the cover's pixels, where they start and where they land. `scale` is what the cover is drawn at right now */
  function breakUp(scale = 1) {
    sizeFlow();
    const host = flowCv.getBoundingClientRect(), f = coverFig.getBoundingClientRect(), q = coverImg.getBoundingClientRect();
    const mx = f.left + f.width / 2, my = f.top + f.height / 2, r = { left: mx + (q.left - mx) / scale, top: my + (q.top - my) / scale, width: q.width / scale, height: q.height / scale };
    parts.length = 0;
    if (!coverImg.naturalWidth || !r.width) return;
    sx2.drawImage(coverImg, 0, 0, G, G);
    const px = sx2.getImageData(0, 0, G, G).data;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const o = (j * G + i) * 4;
      let R0 = px[o], G0 = px[o + 1], B0 = px[o + 2];
      if (Math.max(R0, G0, B0) < 30) continue; /* a cover's black is the absence of light */
      const l = (R0 + G0 + B0) / 3;
      R0 = l + (R0 - l) * 1.4; G0 = l + (G0 - l) * 1.4; B0 = l + (B0 - l) * 1.4;
      const k = Math.min(1.5, 255 / Math.max(1, R0, G0, B0));
      parts.push({
        sx: (r.left - host.left + (i + 0.5) / G * r.width) * FLOW_SCALE,
        sy: (r.top - host.top + (j + 0.5) / G * r.height) * FLOW_SCALE,
        to: landing[(Math.random() * landing.length) | 0],
        delay: Math.random() * 0.35 + (Math.hypot(i - G / 2, j - G / 2) / G) * 0.3,
        dur: 0.85 + Math.random() * 0.6,
        bend: (Math.random() - 0.5) * 0.9,
        c: `${Math.min(255, R0 * k) | 0},${Math.min(255, G0 * k) | 0},${Math.min(255, B0 * k) | 0}`
      });
    }
    for (const p of parts) p.c = `rgb(${p.c})`;
  }
  const ease3 = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const FLOW_S = 2.35;   /* seconds from the first pixel leaving to the last one landed */
  const arrivedAt = (t) => { if (t >= FLOW_S - 0.25 || !parts.length) return smooth(0, FLOW_S - 0.25, t); let n = 0; for (const p of parts) if (t >= p.delay + p.dur) n++; return n / parts.length; };
  /* the stream as it stands at time t, drawn from nothing every time, so it runs backwards as well as forwards */
  function drawFlow(t) {
    if (t === flowAt) return;
    flowAt = t; fx.clearRect(0, 0, flowW, flowH);
    if (t <= 0 || t >= FLOW_S) return;
    fx.globalCompositeOperation = "lighter";
    const size = FLOW_SCALE / 0.6;
    for (const p of parts) {
      const u = (t - p.delay) / p.dur;
      if (u <= 0) continue;
      const [tx, ty] = toScreen(p.to);
      fx.fillStyle = p.c;
      if (u >= 1) {
        const f = (t - p.delay - p.dur) / 0.25; if (f >= 1) continue;
        const q = 5.6 * size; fx.globalAlpha = 0.5 * (1 - f); fx.fillRect(tx - q / 2, ty - q / 2, q, q); continue;
      }
      /* a curved stream: the control point swings off the straight line, so the colour swirls in. Two echoes make its tail */
      const mx = (p.sx + tx) / 2 - (ty - p.sy) * p.bend, my = (p.sy + ty) / 2 + (tx - p.sx) * p.bend;
      for (let k = 0; k < 3; k++) {
        const v = u - k * 0.035; if (v <= 0) break;
        const e = ease3(v), x = (1 - e) * (1 - e) * p.sx + 2 * (1 - e) * e * mx + e * e * tx, y = (1 - e) * (1 - e) * p.sy + 2 * (1 - e) * e * my + e * e * ty;
        const q = (1.4 + 1.2 * (1 - e)) * size * (2.8 - k * 0.5); fx.globalAlpha = 0.6 - k * 0.2; fx.fillRect(x - q / 2, y - q / 2, q, q);
      }
    }
    fx.globalAlpha = 1; fx.globalCompositeOperation = "source-over";
  }

  /* two albums: the one you arrive in and the one that takes over, drawn from the pairs whose covers look nothing alike:
     contrast = hue distance (0–1) + 1.5 × saturation difference, kept if ≥ 0.5. The second one gets taken apart in act two,
     so it comes from the songs where every part of the engine has something to show. */
  const ALBUMS = [0, 3], FOLLOW = [1, 3];
  function pickPair(first) {
    const T = bus().tracks, pairs = [];
    for (let a = 0; a < T.length; a++) for (let b = 0; b < T.length; b++) {
      if (a === b || !FOLLOW.includes(b) || (first >= 0 && a !== first)) continue;
      const dh = Math.abs(T[a].hue - T[b].hue), hd = Math.min(dh, 360 - dh) / 180;
      if (hd + 1.5 * Math.abs(T[a].sat - T[b].sat) >= 0.5) pairs.push([a, b]);
    }
    [ALBUMS[0], ALBUMS[1]] = pairs[(Math.random() * pairs.length) | 0] || [first >= 0 ? first : 0, first === 3 ? 0 : 3];
  }
  let playing = -1, filt = 1;
  window.__raveFilter = filt;
  /* the preview shows its covers on a timer; on the page the scroll does it */
  function showCover(i, on) {
    const t = bus() && bus().tracks ? bus().tracks[i] : null;
    if (on && t) {
      if (!coverImg.src.endsWith(t.cover)) coverImg.src = t.cover;
      coverTitle.textContent = t.title; coverArtist.textContent = t.artist;
      coverFig.classList.remove("burst"); coverFig.classList.add("show");
    } else coverFig.classList.remove("show");
  }
  const dropOf = (i) => { const R = bus(); return (R && R.tracks && R.tracks[i] && R.tracks[i].drop) || 6; };
  /* the recording drives the light; the song rides on top of it once the visitor asks for sound */
  function cue(i, at) {
    const R = bus();
    R.setLoop(true); R.play(i, at);
    if (!R.on) R.ghostPlay(i);
  }
  let at = 0;
  const inOut = (q, a, b, c, d) => Math.min(smooth(a, b, q), 1 - smooth(c, d, q));
  const LINES = [["Every album has a world.", 0.6, 0.86, 1.08, 1.3, 1], ["Rave Mode puts you in it.", 1.68, 1.88, 2.12, 2.32, 2], ["Hold that beat.", 2.56, 2.78, 9, 10, 3]];
  let line = null, world = 1;
  /* the page at q: 0 the cabin, 1 the cover, 2 the drop, 3 the freeze */
  function pose(q) {
    const R = bus();
    if (!R || !R.tracks) return;
    if (playing < 0) {
      pickPair(R.ghost && act0 >= 0 ? act : -1);
      const t = R.tracks[ALBUMS[1]]; coverImg.src = t.cover; coverTitle.textContent = t.title; coverArtist.textContent = t.artist;
      window.__cabin.track = ALBUMS[1]; coverFig.style.transition = "none"; coverFig.classList.remove("burst", "show");
      playing = ALBUMS[0]; if (!R.ghost) cue(playing, dropOf(playing)); else R.play(playing, dropOf(playing));
    }
    /* sound: the songs change over while the cabin is dark, and the new one jumps to its drop as its cover breaks up */
    const want = ALBUMS[q < 0.7 ? 0 : 1];
    if (want !== playing) { playing = want; cue(want, Math.max(0, dropOf(want) - (q > 0.7 && q < 1.3 ? 5 : 0))); }
    if (at < 1.3 && q >= 1.3 && R.on && R.time()[0] < dropOf(playing) - 0.1) R.play(playing, dropOf(playing) - 0.08);
    frozen = R.hold = q >= 2.4;   /* js/main.js pauses the music for the freeze and eases it back afterwards */
    if (!R.on && !R.ghost && !frozen) R.ghostPlay(playing);
    at = q;

    /* the opening words leave, the cover comes and goes */
    const lead = 1 - smooth(0.06, 0.34, q), veil = inOut(q, 0.4, 0.85, 1.08, 1.46), cover = inOut(q, 0.42, 0.8, 1.1, 1.44);
    put(section, "--lead", lead.toFixed(3)); put(section, "--veil", veil.toFixed(3)); put(section, "--snd", (1 - smooth(2.2, 2.45, q)).toFixed(3));
    if (goRow.inert !== lead < 0.5) goRow.inert = lead < 0.5;
    const scale = q < 1 ? 0.92 + 0.08 * smooth(0.42, 0.9, q) : 1 + 0.16 * smooth(1.08, 1.44, q);
    put(coverFig, "opacity", cover.toFixed(3)); put(coverFig, "scale", scale.toFixed(4)); put(coverFig, "visibility", cover > 0 ? "visible" : "hidden");
    if (q > 1.02 && q < 2) {
      const key = playing + "|" + flowW + "|" + flowH + "|" + coverImg.naturalWidth + "|" + document.body.classList.contains("sound-on");
      if (key !== flowKey) { breakUp(scale); flowKey = key; flowAt = -1; }
    }
    const t = FLOW_S * Math.max(0, Math.min(1, (q - 1.08) / 0.8));
    put(flowCv, "visibility", t > 0 && t < FLOW_S ? "visible" : "hidden"); drawFlow(t);
    world = q <= 1 ? 1 - smooth(0.2, 0.62, q) : arrivedAt(t);

    let l = null, a = 0; for (const c of LINES) { const v = inOut(q, c[1], c[2], c[3], c[4]); if (v > a) { a = v; l = c; } }
    if (l && l !== line) { line = l; capW.textContent = l[0]; section.dataset.stage = l[5]; }
    put(capW, "opacity", a.toFixed(3)); put(capW, "visibility", a > 0 ? "visible" : "hidden");
    if (l) put(capW, "translate", `0 ${((l[5] - q) * 70).toFixed(1)}px`);

    /* the freeze: the beat holds, the surfaces go, then the light lets go of the car */
    fz = Math.max(0, Math.min(1, (q - 2.2) / 0.52)); lift = liftOf(q);
    if (q > 1.4) drawEdges();
  }
  const liftOf = (q) => Math.max(0, Math.min(1, (q - 2.68) / 0.3));
  const goRow = section.querySelector(".rv-go");

  /* ---------------- the preview on the home page ----------------
     Driving through the city with the cabin lit by the recorded frames. Every nine seconds another cover appears, breaks
     into the cabin and becomes its light. Opening the project slows the car to a stop and leans in to the page's seat. */
  const HOLD = 9, COVER = 1.5;
  let speed = 0, act = 0, actT = COVER, act0 = -1, waved = false, inPv = !!pv;
  const inPv0 = !!pv;
  const nextCover = () => { const T = bus().tracks; let i = act; while (T.length > 1 && i === act) i = (i + 1) % T.length; return i; };
  function stepPreview(now, dt) {
    const R = bus();
    if (!R || !R.tracks) return;
    if (act0 < 0) { act0 = 0; act = 3; R.ghostPlay(act); actT = COVER; world = 1; waved = true; }
    speed += (15 * pv.k * pv.k - speed) * (1 - Math.exp(-dt * 6));
    for (const q of drive) q.o.position.z = (q.o.position.z + speed * dt) % q.len;
    if (pv.k === 1 && pv.on) actT += dt;
    if (actT > HOLD && pv.k === 1) { act = nextCover(); actT = 0; waved = false; showCover(act, true); }
    if (!waved && (actT > COVER || pv.k < 1)) { waved = true; breakUp(); burstT = now; flowAt = -1; coverFig.classList.add("burst"); coverFig.classList.remove("show"); R.ghostPlay(act); }
  }

  /* ---------------- scroll + render loop ---------------- */
  let visible = false, frameN = 0;
  new IntersectionObserver((e) => { visible = e.at(-1).isIntersecting; if (visible) resize(); }, { rootMargin: "200px 0px" }).observe(section);
  /* where the stage sits on the page, read once and again only after something moved it */
  let stageRect = null;
  const moved = () => { stageRect = null; };
  new ResizeObserver(moved).observe(section); addEventListener("resize", moved); addEventListener("scroll", moved, { passive: true });
  const stageEl = canvas.parentElement, stageNow = { getBoundingClientRect: () => stageRect || (stageRect = stageEl.getBoundingClientRect()) };
  /* styles are written only when their value is new */
  const styled = new Map();
  const put = (el, prop, v) => { const k = el.id + prop; if (styled.get(k) !== v) { styled.set(k, v); el.style.setProperty(prop, v); } };

  /* where every LED of the strip sits on screen right now, for the lift */
  const ledAt = [];
  for (const z of zones.slice(0, 5)) z.idx.forEach((id, i) => { ledAt[id] = z.curve.getPointAt((i + 0.5) / z.idx.length); });
  const v2 = new THREE.Vector3();
  window.__cabin = {
    track: 0, show, liftOf,
    leds: () => { const r = canvas.getBoundingClientRect(); return ledAt.map((p) => { v2.copy(p).project(camera); return [r.left + (v2.x + 1) / 2 * r.width, r.top + (1 - v2.y) / 2 * r.height]; }); }
  };
  if (window.requestIdleCallback) requestIdleCallback(() => { if (!pv || pv.k < 1) drawEdges(); }, { timeout: 4000 });

  let parked = false, vw0 = 0, vh0 = 0, drawn = false;
  let last = 0, holdNow = 0, rested = false;
  const PAPER = new THREE.Color("#ebe8de"), NIGHT = new THREE.Color("#060608");
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.25, (now - last) / 1000) : 0.016;
    last = now;
    if (pv && !pv.tick(now)) return;
    if (pv && pv.k > 0) {
      if (!inPv) { inPv = true; act0 = -1; playing = -1; at = 0; frozen = false; fz = lift = 0; burstT = -1; drawFlow(0);
        for (const [k, v] of [["--lead", "1"], ["--veil", "0"], ["--snd", "1"]]) put(section, k, v);
        put(capW, "opacity", "0"); goRow.inert = false;
        for (const k of ["opacity", "scale", "visibility", "transition"]) { coverFig.style.removeProperty(k); styled.delete(coverFig.id + k); }
        showCover(0, false); }
      if (!parked) { parked = true; pv.park(); world = 1; }
      visible = true;
    }
    if (!visible) return;
    const inside = !(pv && pv.k > 0), q = inside ? window.__chapters.q(section) : 0;
    if (inside) pose(q);
    window.__carShown = 0.5;
    const cold = smooth(0, 1, fz);
    camera.position.set(SEAT.x, SEAT.y, SEAT.z);
    camera.rotation.set(THREE.MathUtils.degToRad(SEAT.pitch), 0, 0);

    /* the cabin's sky follows the page colour, so nothing reads as an edge on the way in or out */
    if (pv && pv.k > 0) {
      const b = pv.box(stageNow), k = pv.k, sway = k * (pv.reduce ? 0 : 1);
      pv.take(canvas, b);
      if (vw0 !== b.vw || vh0 !== b.vh) { vw0 = b.vw; vh0 = b.vh; sizeFlow(); }
      const pageFov = (b.stage.width / b.stage.height < 0.8 ? 96 : b.stage.width / b.stage.height < 1.2 ? 86 : 76) + 14;
      camera.fov = pageFov + (78 - pageFov) * k;
      camera.position.x += -0.1 * S * k + (Math.sin(pv.t * 0.31) * 0.05 + pv.mx * 0.06) * sway;
      camera.position.y += (0.03 + Math.sin(pv.t * 7.1) * 0.0016 + Math.sin(pv.t * 0.47) * 0.012) * sway;
      camera.position.z += -0.14 * k;
      camera.rotation.y += -0.16 * S * k + (Math.sin(pv.t * 0.23) * 0.1 - pv.mx * 0.09) * sway;
      camera.rotation.x += -0.035 * k - pv.my * 0.05 * sway;
      camera.rotation.z = Math.sin(pv.t * 0.41) * 0.008 * sway;
      pv.lens(camera, b);
      coverFig.style.left = b.x + b.w / 2 + "px"; coverFig.style.top = b.y + b.h * 0.52 + "px";
      stepPreview(now, dt);
    } else if (inPv) {
      inPv = false; parked = false; vw0 = 0; pv.give(canvas); camera.clearViewOffset(); coverFig.style.left = coverFig.style.top = ""; holdFov = 1; resize();
    }
    const dk = parseFloat(document.documentElement.style.getPropertyValue("--dk")) || 0;
    scene.background.copy(PAPER).lerp(NIGHT, dk);
    scene.fog.color.copy(scene.background);
    scene.fog.density = 0.011 + 9 * cold ** 3 + 70 * cold ** 8; /* the last push reaches the seats at the visitor's elbows */
    if (edgeMat) { edgeMat.opacity = 0.55 * cold * (1 - 0.72 * lift); edges.visible = cold > 0.01; }
    holdNow = 1 - cold;
    put(section, "--hold", (pv && pv.k > 0 ? 1 : 1 - cold).toFixed(3));
    if (section.classList.contains("holding") !== cold < 0.98) section.classList.toggle("holding");
    if (bus()) takeFrame(bus().engine, dt, inside ? smooth(2.12, 2.38, q) : 0);
    if (!inside) {
      const t = burstT < 0 ? FLOW_S : (now - burstT) / 1000;
      if (t >= FLOW_S) burstT = -1;
      put(flowCv, "visibility", burstT >= 0 ? "visible" : "hidden"); drawFlow(Math.min(t, FLOW_S));
      const wt = waved ? (burstT >= 0 ? arrivedAt(t) : 1) : 0;   /* the cabin lights as the colour lands, and dims before the next cover */
      world += (wt - world) * (1 - Math.exp(-dt * (waved ? 5 : 3.2)));
    }
    domeOn += (1 - domeOn) * (1 - Math.exp(-dt * 3));
    /* the song is muffled while its cover waits, wide open once it has broken into the cabin, and gone at the freeze */
    filt += ((frozen ? 0 : inside ? 1 - 0.7 * inOut(q, 0.2, 0.6, 1.1, 1.4) : waved ? 1 : 0.3) - filt) * (1 - Math.exp(-dt * 12));
    window.__raveFilter = filt;
    const leave = 1 - cold;
    put(flowCv, "opacity", (Math.min(1, dk * 1.4) * leave).toFixed(2));
    put(edgeEl, "opacity", (world * leave * Math.min(1, dk * 1.4) * (0.3 + 0.4 * liveBass)).toFixed(2));
    if ((frameN & 7) === 0 && bus()) {
      const c = bus().engine.cur, css = (q) => `rgb(${q[0] | 0},${q[1] | 0},${q[2] | 0})`;
      put(edgeEl, "--g1", css(c[0])); put(edgeEl, "--g2", css(c[1])); put(edgeEl, "--g3", css(c[2]));
    }
    if (!(pv && pv.k > 0) && holdFov !== 1) { holdFov = 1; camera.fov = baseFov + 14; camera.updateProjectionMatrix(); }

    updateLights();
    if (frameN++ % 6 === 0) { drawScreen(); drawCluster(); }
    const resized = pv && pv.k > 0 ? fitBuffers(vw0, vh0) : fitBuffers(cw, ch), still = lift === 1 && fz === 1;
    if (!still || !rested || resized) composer.render();   /* once the light has left, the line drawing doesn't change */
    rested = still;
    if (pv && (frameN > 1) && (!bus() || bus().lit || !("DecompressionStream" in window))) pv.ready();
    if (!drawn && frameN > 1 && (!pv || !bus() || bus().lit || !("DecompressionStream" in window))) { drawn = true; dispatchEvent(new Event("cabin")); }   /* the rest of the page loads behind the first frame */
  }

  /* every shader is compiled in the background before the first frame is drawn */
  drawScreen(); drawCluster(); updateLights();
  fitBuffers(cw || innerWidth, ch || innerHeight);
  /* starts compiling everything in a scene for the buffer it will be drawn into; the promise settles when the GPU is done */
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const ahead = (sc, cam, target) => { renderer.setRenderTarget(target); const job = renderer.compileAsync(sc, cam); renderer.setRenderTarget(null); return job; };
  const quads = (mats) => { const sc = new THREE.Scene(), g = new THREE.PlaneGeometry(2, 2); for (const m of mats) sc.add(new THREE.Mesh(g, m)); return sc; };
  try {
    const out = composer.passes[2];
    out._outputColorSpace = renderer.outputColorSpace; out._toneMapping = renderer.toneMapping; out.material.defines = { SRGB_TRANSFER: "", ACES_FILMIC_TONE_MAPPING: "" };
    await breathe();
    const jobs = [ahead(scene, camera, composer.renderTarget2)];
    await breathe();
    jobs.push(ahead(quads([bloom.materialHighPassFilter, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial]), eye, composer.renderTarget2));
    await breathe();
    jobs.push(ahead(quads([out.material]), eye, null));
    await Promise.all(jobs);
    for (const t of [quilt.bumpMap, asphalt, scrTex, cluTex, dot]) { renderer.initTexture(t); await breathe(); }
  } catch (err) { console.warn("Rave Mode: shaders will compile as they are used", err); }
  requestAnimationFrame(frame);
}
