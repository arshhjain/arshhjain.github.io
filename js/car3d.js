import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

/* DWG 004: Rave Mode in the place it was built for, a car cabin at night.
   The camera backs in through the driver's window and settles between the front seats. There, three
   detents each put one album in the dark cabin: the cover sits alone under a plain dome light with the
   music filtered, and when the song drops the cover's colours pour out of the artwork and become the
   cabin. Then it drops out of the passenger window.
   Right-hand drive. Flip RHD to mirror the whole cabin. */
{
  const RHD = true;
  const S = RHD ? 1 : -1; /* +1: driver sits on +x */

  const section = document.getElementById("rave");
  const canvas = document.getElementById("car");
  const capA = document.getElementById("carCapA");
  const capB = document.getElementById("carCapB");
  const capW = document.getElementById("carCapW");
  const capE = document.getElementById("carCapE");
  const flowCv = document.getElementById("raveFlow");
  const edgeEl = document.getElementById("raveEdge");
  const coverFig = document.getElementById("raveCover");
  const coverImg = coverFig.querySelector("img");
  const coverTitle = coverFig.querySelector("b"), coverArtist = coverFig.querySelector("span");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bus = () => window.__rave;
  /* latch: true once x reaches `on`, false again only once x drops below on − HYST */
  const HYST = 0.006, latches = new Map();
  const latch = (k, x, on) => {
    let st = latches.get(k) || false;
    if (!st && x >= on) st = true; else if (st && x < on - HYST) st = false;
    latches.set(k, st); return st;
  };
  const band = (k, x, a, b) => latch(k + "<", x, a) && !latch(k + ">", x, b);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch (err) {
    section.classList.add("no-car");
    throw err;
  }
  window.__carActive = true;
  section.classList.add("has-car");
  const mobile = window.matchMedia("(max-width: 760px)").matches;
  /* touch-first devices (phones, iPads) get the light build: fewer lights, lower render density, plain blending */
  const lite = mobile || window.matchMedia("(pointer: coarse)").matches;
  let dprCap = Math.min(window.devicePixelRatio || 1, lite ? 1.15 : 1.6);
  renderer.setPixelRatio(dprCap);
  document.getElementById("rave").classList.toggle("car-lite", lite);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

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
  const quiltBump = quiltTexture();
  const quiltCol = quiltTexture(); quiltCol.colorSpace = THREE.SRGBColorSpace;
  const quilted = (rx, ry) => {
    const b = quiltBump.clone(); b.needsUpdate = true; b.repeat.set(rx, ry);
    return new THREE.MeshStandardMaterial({ color: "#d8d0c2", roughness: 0.62, bumpMap: b, bumpScale: 2.2 });
  };
  const M = {
    leather: new THREE.MeshStandardMaterial({ color: "#1b1816", roughness: 0.72 }),
    cream: new THREE.MeshStandardMaterial({ color: "#cfc6b6", roughness: 0.6 }),
    insert: new THREE.MeshStandardMaterial({ color: "#2c2622", roughness: 0.82 }),
    grille: new THREE.MeshStandardMaterial({ color: "#6d6f73", roughness: 0.4, metalness: 0.85 }),
    trim: new THREE.MeshStandardMaterial({ color: "#131316", roughness: 0.55 }),
    metal: new THREE.MeshStandardMaterial({ color: "#8d8f94", roughness: 0.28, metalness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: "#2a1d16", roughness: 0.35, metalness: 0.1 }),
    glass: new THREE.MeshStandardMaterial({ color: "#060608", roughness: 0.12, metalness: 0.4 }),
    carpet: new THREE.MeshStandardMaterial({ color: "#0b0b0c", roughness: 1 }),
    headliner: new THREE.MeshStandardMaterial({ color: "#3a3937", roughness: 0.95 }),
    paint: new THREE.MeshStandardMaterial({ color: "#0e1116", roughness: 0.3, metalness: 0.75 }),
    tyre: new THREE.MeshStandardMaterial({ color: "#0a0a0a", roughness: 0.9 })
  };

  const car = new THREE.Group();
  scene.add(car);
  const box = (w, h, d, mat, x, y, z, r = 0.02, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    car.add(m);
    return m;
  };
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
  scr.width = 1200; scr.height = 504;
  const sx = scr.getContext("2d");
  const scrTex = new THREE.CanvasTexture(scr);
  scrTex.colorSpace = THREE.SRGBColorSpace;
  scrTex.anisotropy = 4;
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
  clu.width = 1000; clu.height = 372;
  const cx = clu.getContext("2d");
  const cluTex = new THREE.CanvasTexture(clu);
  cluTex.colorSpace = THREE.SRGBColorSpace;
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

  /* seats */
  const seatQuilt = quilted(1.6, 1.6), backQuilt = quilted(1.6, 2.2);
  function seat(x, z, w = 0.54) {
    box(w, 0.15, 0.54, M.cream, x, 0.42, z, 0.07);
    box(w * 0.6, 0.025, 0.42, seatQuilt, x, 0.5, z - 0.02, 0.012);
    box(0.09, 0.08, 0.5, M.cream, x - w / 2 + 0.045, 0.52, z, 0.04);
    box(0.09, 0.08, 0.5, M.cream, x + w / 2 - 0.045, 0.52, z, 0.04);
    const back = box(w, 0.72, 0.16, M.cream, x, 0.83, z + 0.29, 0.075, deg(-12));
    box(w * 0.58, 0.52, 0.02, backQuilt, x, 0.82, z + 0.205, 0.01, deg(-12));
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
  box(1.2, 0.46, 0.02, quilted(4, 1.8), 0, 0.8, 1.215, 0.01, deg(-10));

  /* doors (inner panel, armrest, outer skin) and the window frame */
  const doorZ0 = -0.92, doorZ1 = 1.4;
  for (const side of [-1, 1]) {
    box(0.08, 0.86, doorZ1 - doorZ0, M.trim, side * 0.82, 0.57, (doorZ0 + doorZ1) / 2, 0.03);
    box(0.11, 0.05, 0.95, M.cream, side * 0.765, 0.72, -0.02, 0.025);
    box(0.012, 0.26, 1.5, quilted(4, 0.8), side * 0.779, 0.98 - 0.13 - 0.07, 0.15, 0.004);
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

  /* outside: road, a few wheels under the sills for the fall, city bokeh */
  const roadTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#1a1b1e"; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) { const v = 18 + Math.random() * 34; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
    return c;
  })();
  const asphalt = new THREE.CanvasTexture(roadTex);
  asphalt.colorSpace = THREE.SRGBColorSpace;
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(40, 40);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: asphalt, color: "#7a7c82", roughness: 0.62, metalness: 0.15 }));
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.38;
  scene.add(road);
  /* lane dashes and kerbs */
  const paintM = new THREE.MeshStandardMaterial({ color: "#c9c6bb", roughness: 0.7 });
  for (let z = -40; z < 40; z += 6) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 3), paintM);
    dash.rotation.x = -Math.PI / 2; dash.position.set(-2.7 * S, -0.375, z); scene.add(dash);
  }
  for (const side of [-1, 1]) {
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 90), new THREE.MeshStandardMaterial({ color: "#3a3a3d", roughness: 0.8 }));
    kerb.position.set(side * 4.4, -0.3, 0); scene.add(kerb);
  }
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
    scene.add(new THREE.Points(gpts, new THREE.PointsMaterial({ size: 0.38, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })));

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
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = 48 + Math.random() * 55;
      const w = 10 + Math.random() * 14, h = 14 + Math.random() * 50, d = 10 + Math.random() * 12;
      const t = winTex.clone(); t.needsUpdate = true; t.repeat.set(w / 12, h / 18); t.offset.set(Math.random(), Math.random());
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: "#06070a", roughness: 0.9, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.38 }));
      m.position.set(Math.cos(a) * r, h / 2 - 0.4, Math.sin(a) * r);
      m.lookAt(0, h / 2 - 0.4, 0);
      scene.add(m);
    }
    /* street lamps along the kerb */
    for (const z of [-14, -4, 6, 16]) for (const side of [-1, 1]) {
      const x = side * 5.2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6, 10), M.trim);
      pole.position.set(x, 2.6, z); scene.add(pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 1.0), toneMapped: false }));
      head.position.set(x - side * 0.5, 5.6, z); scene.add(head);
      if (!lite) { const l = new THREE.PointLight(0xffb070, 14, 18, 1.6); l.position.copy(head.position); scene.add(l); }
    }
  }

  /* ---------------- the four light zones (LED order = the real strip) ----------------
     seg 0 (73): dash sweep · seg 1 (34): driver door · seg 2 (56): console, both sides · seg 3 (34): passenger door */
  const zones = [];
  function lightLine(points, idx, radius = 0.0045) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const segs = Math.max(24, idx.length * 2), radial = 6;
    const geo = new THREE.TubeGeometry(curve, segs, radius, radial, false);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    car.add(mesh);
    zones.push({ geo, colors, segs, radial, idx, curve, mesh });
  }
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const D = S; /* driver side sign */
  lightLine([[-0.79, 0.9, -0.63], [-0.5, 0.895, -0.585], [0, 0.893, -0.575], [0.5, 0.895, -0.585], [0.79, 0.9, -0.63]].map(([x, y, z]) => [x * (RHD ? 1 : -1), y, z]), range(0, 73));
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
    lightLine([[-0.79, y, z - 0.05], [-0.45, y, z - 0.005], [0, y, z + 0.008], [0.45, y, z - 0.005], [0.79, y, z - 0.05]], range(a, b), 0.0019);
  });

  /* light spill onto the cabin: one point light per zone, plus footwells and the screen */
  const spill = [
    { light: new THREE.PointLight(0xffffff, 0, 2.2, 1.6), at: [0, 1.0, -0.15], idx: range(0, 73), k: 0.9 },
    { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.6), at: [D * 0.62, 0.95, 0.15], idx: range(73, 107), k: 1.2 },
    { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.6), at: [-D * 0.62, 0.95, 0.15], idx: range(163, 197), k: 1.2 },
    { light: new THREE.PointLight(0xffffff, 0, 1.4, 1.8), at: [0, 0.68, -0.1], idx: range(107, 163), k: 0.9 },
    { light: new THREE.PointLight(0xffffff, 0, 1.4, 1.5), at: [-0.4, 0.22, -0.55], idx: range(107, 163), k: 1.6 },
    { light: new THREE.PointLight(0xffffff, 0, 1.4, 1.5), at: [0.4, 0.22, -0.55], idx: range(107, 163), k: 1.6 },
    { light: new THREE.PointLight(0xffffff, 0, 0.9, 1.6), at: [-0.17, 0.62, 0.0], idx: range(107, 135), k: 1.0 },
    { light: new THREE.PointLight(0xffffff, 0, 0.9, 1.6), at: [0.17, 0.62, 0.0], idx: range(135, 163), k: 1.0 },
    { light: new THREE.PointLight(0xffffff, 0, 1.6, 1.5), at: [D * 0.0, 1.28, 0.4], idx: range(73, 107).concat(range(163, 197)), k: 0.7 }
  ];
  /* light build: one footwell light for both sides and no small console/roof fills (9 → 4 inside the cabin) */
  if (lite) {
    spill.splice(3, 6, { light: new THREE.PointLight(0xffffff, 0, 1.8, 1.4), at: [0, 0.25, -0.5], idx: range(107, 163), k: 2.4 });
  }
  spill.forEach((s) => { s.light.position.set(...s.at); car.add(s.light); });
  spill.push({ light: new THREE.PointLight(0xffffff, 0, 4.5, 1.4), at: [-D * 1.25, 0.6, 0.1], idx: range(163, 197), k: 3.2 });
  car.add(spill[spill.length - 1].light);
  spill[spill.length - 1].light.position.set(-D * 1.25, 0.6, 0.1);
  const screenLight = new THREE.PointLight(0x8899ff, 0.25, 1.4, 1.8);
  screenLight.position.set(0, 1.0, -0.4);
  car.add(screenLight);
  const hemi = new THREE.HemisphereLight(0x3a3f55, 0x050505, 0.18);
  scene.add(hemi);
  /* the dead cabin: one plain dome light, as if the doors had just shut */
  const dome = new THREE.PointLight(0xfff1dc, 0, 2.6, 1.4);
  dome.position.set(0, 1.3, 0.25);
  car.add(dome);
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

  /* ---------------- post: bloom on the light lines ---------------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.38, 0.3, 0.72);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let baseFov = 76, holdFov = 0;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w * (lite ? 0.3 : 0.5), h * (lite ? 0.3 : 0.5));
    camera.aspect = w / h;
    baseFov = w / h < 0.8 ? 96 : w / h < 1.2 ? 86 : 76;
    camera.fov = baseFov + 14 * holdFov;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* ---------------- camera path ----------------
     yaw 0 looks forward (-z); negative turns toward +x. Keys mirror with S for left-hand drive. */
  /* seated by 0.15, so "Made for a car." lands with the camera already between the seats, before album 1's cover at 0.215 */
  const DETENT = [0.15, 0.82];
  const K = [
    [0.00, [1.45, 1.17, 0.06], -90, 1],
    [0.08, [1.05, 1.17, 0.06], -90, 0],
    [0.15, [0.70, 1.17, 0.06], -90, 0],
    [0.24, [0.38, 1.15, 0.08], -92, -2],
    [0.32, [0.16, 1.14, 0.06], -45, -6],
    [0.40, [0.01, 1.12, 0.2], -5, -5],
    [0.45, [0.0, 1.1, 0.26], 0, -3],
    [0.72, [0.0, 1.1, 0.26], 0, -3],
    [0.79, [-0.2, 1.13, 0.08], 45, -4],
    [0.85, [-0.45, 1.17, 0.06], 88, -2],
    [0.91, [-0.92, 1.18, 0.06], 90, -10],
    [0.96, [-1.45, 0.95, 0.1], 90, -38],
    [1.00, [-1.85, 0.2, 0.16], 92, -70]
].map(([t, p, yaw, pitch]) => ({ t: t <= 0.45 ? t * (DETENT[0] / 0.45) : 0.82 + (t - 0.72) * (0.18 / 0.28), p: [p[0] * S, p[1], p[2]], yaw: yaw * S, pitch }));
  const cr = (a, b, c, d, u) => {
    const u2 = u * u, u3 = u2 * u;
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
  };
  /* the camera legs are detents, not scrubs: crossing ENTRY_TRIP plays the whole climb in as one timed move,
     crossing EXIT_TRIP plays the climb out, each on an S-curve (smootherstep), at their own pace whatever the
     scroll speed. Below the untrip point the leg plays back. The page is held at the trip point while a leg plays
     (window.__detentLock), so a flick of the wheel can't scroll the cabin away mid-move. */
  const sCurve = (u) => u * u * u * (u * (u * 6 - 15) + 10);
  const ENTRY_TRIP = 0.09, ENTRY_UNTRIP = 0.07, EXIT_TRIP = 0.79, EXIT_UNTRIP = 0.76;
  const ENTRY_S = 3.2, EXIT_S = 3.4, BACK_S = 2.0;
  let legIn = 0, legOut = 0, inOn = false, outOn = false, legsInit = false;
  function stepLegs(p, dt) {
    const wasIn = inOn, wasOut = outOn;
    if (!inOn && p >= ENTRY_TRIP) inOn = true; else if (inOn && p < ENTRY_UNTRIP) inOn = false;
    if (!outOn && p >= EXIT_TRIP) outOn = true; else if (outOn && p < EXIT_UNTRIP) outOn = false;
    if (!legsInit) { legsInit = true; legIn = inOn ? 1 : 0; legOut = outOn ? 1 : 0; return; }
    if (window.__detentLock) {
      if (inOn !== wasIn) window.__detentLock(section, inOn ? ENTRY_TRIP + 0.005 : ENTRY_UNTRIP - 0.005, (inOn ? ENTRY_S : BACK_S) * 1000);
      else if (outOn !== wasOut) window.__detentLock(section, outOn ? EXIT_TRIP + 0.005 : EXIT_UNTRIP - 0.005, (outOn ? EXIT_S : BACK_S) * 1000);
    }
    /* a jump far past a leg (a nav link, a deep link) finishes it quickly instead of replaying it off-screen */
    const farIn = (inOn && p > 0.2) || (!inOn && p < 0.02);
    const farOut = (outOn && p > 0.97) || (!outOn && p < 0.7);
    const step = (v, on, fwdS, far) => {
      const rate = (far ? 6 : 1) / (on ? fwdS : BACK_S);
      return on ? Math.min(1, v + dt * rate) : Math.max(0, v - dt * rate);
    };
    legIn = step(legIn, inOn, ENTRY_S, farIn);
    legOut = step(legOut, outOn, EXIT_S, farOut);
  }
  /* camera path parameter from the two legs: 0 → DETENT[0] climbing in, held between, DETENT[1] → 1 climbing out */
  function camParam() {
    if (legOut > 0) return DETENT[1] + (1 - DETENT[1]) * sCurve(legOut);
    if (legIn < 1) return DETENT[0] * sCurve(legIn);
    return (DETENT[0] + DETENT[1]) / 2;
  }
  function pose(t) {
    if (t >= DETENT[0] && t <= DETENT[1]) { const k = K[6]; return { x: k.p[0], y: k.p[1], z: k.p[2], yaw: k.yaw, pitch: k.pitch }; }
    let i = 0;
    while (i < K.length - 2 && t > K[i + 1].t) i++;
    const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)];
    const u = Math.max(0, Math.min(1, (t - b.t) / (c.t - b.t)));
    return {
      x: cr(a.p[0], b.p[0], c.p[0], d.p[0], u), y: cr(a.p[1], b.p[1], c.p[1], d.p[1], u), z: cr(a.p[2], b.p[2], c.p[2], d.p[2], u),
      yaw: cr(a.yaw, b.yaw, c.yaw, d.yaw, u), pitch: cr(a.pitch, b.pitch, c.pitch, d.pitch, u)
    };
  }

  /* ---------------- the screen: passenger | phone projection | cluster ---------------- */
  const coverCache = { src: "", img: null };
  function rgbCss(c, a = 1) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  const hits = [];
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  const font = (w, px) => `${w} ${px}px 'Segoe UI', system-ui, -apple-system, sans-serif`;
  function drawScreen() {
    const R = bus();
    const W = scr.width, H = scr.height;
    hits.length = 0;
    const pal = R ? R.engine.cur : [[30, 20, 50], [255, 60, 170], [70, 200, 255]];
    const on = !!(R && R.on);
    sx.fillStyle = "#0c0c10"; sx.fillRect(0, 0, W, H);
    const cover = R && R.coverSrc;
    if (cover && cover !== coverCache.src) { coverCache.src = cover; coverCache.img = new Image(); coverCache.img.src = cover; }
    const art = coverCache.img && coverCache.img.complete && coverCache.img.naturalWidth ? coverCache.img : null;
    if (art) {
      sx.globalAlpha = 0.35; sx.filter = "blur(40px) saturate(1.4)";
      sx.drawImage(art, -100, -300, W + 200, W + 200);
      sx.filter = "none"; sx.globalAlpha = 1;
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
    const [cur, dur] = R && R.time ? R.time() : [0, 0];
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
    const W = clu.width, H = clu.height;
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
    const d = new Date();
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
    const x = u * scr.width, y = (1 - it.uv.y) * scr.height;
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
  const tmpC = new THREE.Color();
  /* LED values are sRGB PWM. Vertex colours and light colours are linear, so they have to be decoded first,
     otherwise every colour gets lifted toward grey. A little extra saturation makes up for what the LEDs'
     own diffusion adds in the real strip. */
  const SAT = 1.45, LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  const ledLin = new Float32Array(197 * 3);
  function saturate(r, g, b, out, o) {
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let rr = l + (r - l) * SAT, gg = l + (g - l) * SAT, bb = l + (b - l) * SAT;
    const lo = Math.min(rr, gg, bb);
    if (lo < 0) { rr -= lo; gg -= lo; bb -= lo; }
    const hi = Math.max(rr, gg, bb), keep = Math.max(r, g, b);
    const k = hi > 0 ? keep / hi : 0;
    out[o] = LIN[Math.min(255, Math.round(rr * k))];
    out[o + 1] = LIN[Math.min(255, Math.round(gg * k))];
    out[o + 2] = LIN[Math.min(255, Math.round(bb * k))];
  }
  const tmpLin = new Float32Array(3);
  let world = 0, domeOn = 0, liveBass = 0;
  function updateLights() {
    const R = bus();
    if (!R) return;
    const E = R.engine;
    const boost = 1.9 * world; /* linear, so this is gentler than it looks; lines still cross the bloom threshold on hits */
    for (let i = 0; i < 197; i++) saturate(E.rs[i], E.gs[i], E.bs[i], ledLin, i * 3);
    for (const z of zones) {
      const rings = z.segs + 1, per = z.radial + 1, n = z.idx.length;
      for (let r = 0; r < rings; r++) {
        const li = z.idx[Math.min(n - 1, Math.floor((r / z.segs) * n))] * 3;
        const cr0 = ledLin[li] * boost, cg = ledLin[li + 1] * boost, cb = ledLin[li + 2] * boost;
        for (let k = 0; k < per; k++) { const o = (r * per + k) * 3; z.colors[o] = cr0; z.colors[o + 1] = cg; z.colors[o + 2] = cb; }
      }
      z.geo.attributes.color.needsUpdate = true;
    }
    for (const s of spill) {
      let r0 = 0, g0 = 0, b0 = 0;
      for (const i of s.idx) { r0 += E.rs[i]; g0 += E.gs[i]; b0 += E.bs[i]; }
      const n = s.idx.length;
      r0 /= n; g0 /= n; b0 /= n;
      const lum = Math.max(r0, g0, b0) / 255;
      saturate(r0, g0, b0, tmpLin, 0);
      const m = Math.max(tmpLin[0], tmpLin[1], tmpLin[2]) || 1;
      s.light.color.setRGB(tmpLin[0] / m, tmpLin[1] / m, tmpLin[2] / m);
      s.light.intensity = lum * s.k * 0.9 * world;
    }
    /* the cover's colours fill the cabin; the bass swells them */
    const bass = R.on ? E.liveBass || 0 : 0;
    for (const w of worldLights) {
      const c = E.cur[w.c] || E.cur[0];
      saturate(c[0], c[1], c[2], tmpLin, 0);
      const m = Math.max(tmpLin[0], tmpLin[1], tmpLin[2]) || 1;
      w.light.color.setRGB(tmpLin[0] / m, tmpLin[1] / m, tmpLin[2] / m);
      w.light.intensity = world * w.k * (0.55 + 0.9 * bass);
    }
    dome.intensity = (1 - world) * 1.15 * domeOn;
    domeLens.material.color.setRGB(1, 0.95, 0.86).multiplyScalar(0.15 + 0.85 * (1 - world) * domeOn);
    hemi.intensity = 0.18 + 0.2 * world;
    liveBass = bass;
    const p = E.cur[1];
    saturate(p[0], p[1], p[2], tmpLin, 0);
    screenLight.color.setRGB(tmpLin[0], tmpLin[1], tmpLin[2]);
  }

  /* ---------------- inside the album ----------------
     Per album, two detents on the scroll: the cover appears alone in a dead cabin, then the drop.
     On the drop the cover breaks into its own pixels and they stream into the cabin's light lines;
     each line lights as its colour lands. The music jumps to that same drop, so it lands with you. */
  const fx = flowCv.getContext("2d");
  const FLOW_SCALE = mobile ? 0.5 : 0.6;
  let flowW = 0, flowH = 0, burstT = -1, arrived = 0;
  const parts = [];
  function sizeFlow() {
    const r = flowCv.getBoundingClientRect();
    flowW = Math.max(1, Math.round(r.width * FLOW_SCALE)); flowH = Math.max(1, Math.round(r.height * FLOW_SCALE));
    if (flowCv.width !== flowW || flowCv.height !== flowH) { flowCv.width = flowW; flowCv.height = flowH; }
  }
  new ResizeObserver(sizeFlow).observe(flowCv);
  /* landing points along every light line, in world space */
  const landing = [];
  scene.updateMatrixWorld(true);
  for (const z of zones) for (let i = 0; i <= 24; i++) landing.push(z.mesh.localToWorld(z.curve.getPointAt(i / 24).clone()));
  const vtmp = new THREE.Vector3();
  const toScreen = (v) => { vtmp.copy(v).project(camera); return [(vtmp.x + 1) / 2 * flowW, (1 - vtmp.y) / 2 * flowH, vtmp.z < 1]; };
  const sample = document.createElement("canvas");
  const G = 26;
  sample.width = sample.height = G;
  const sx2 = sample.getContext("2d", { willReadFrequently: true });
  function burst(now) {
    sizeFlow();
    const host = flowCv.getBoundingClientRect(), r = coverImg.getBoundingClientRect();
    parts.length = 0; arrived = 0;
    if (!coverImg.naturalWidth || !r.width) { burstT = now; return; }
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
        c: `${Math.min(255, R0 * k) | 0},${Math.min(255, G0 * k) | 0},${Math.min(255, B0 * k) | 0}`,
        done: false
      });
    }
    burstT = now;
    fx.clearRect(0, 0, flowW, flowH);
  }
  const ease3 = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  function stepFlow(now) {
    if (burstT < 0) return;
    const t = (now - burstT) / 1000;
    fx.globalCompositeOperation = "destination-out";
    fx.fillStyle = `rgba(0,0,0,${t < 2.2 ? 0.22 : 0.5})`;
    fx.fillRect(0, 0, flowW, flowH);
    fx.globalCompositeOperation = "lighter";
    let landed = 0;
    for (const p of parts) {
      const u = Math.max(0, Math.min(1, (t - p.delay) / p.dur));
      if (u >= 1) { landed++; if (!p.done) { p.done = true; p.flash = t; } }
      const [tx, ty] = toScreen(p.to);
      const e = ease3(u);
      /* a curved stream: the control point swings off the straight line, so the colour swirls in */
      const mx = (p.sx + tx) / 2 - (ty - p.sy) * p.bend, my = (p.sy + ty) / 2 + (tx - p.sx) * p.bend;
      const x = (1 - e) * (1 - e) * p.sx + 2 * (1 - e) * e * mx + e * e * tx;
      const y = (1 - e) * (1 - e) * p.sy + 2 * (1 - e) * e * my + e * e * ty;
      if (!p.done) {
        fx.fillStyle = `rgba(${p.c},${u > 0 ? 0.55 : 0.0})`;
        fx.beginPath(); fx.arc(x, y, (1.4 + 1.2 * (1 - e)) * (FLOW_SCALE / 0.6) * 1.6, 0, 6.2832); fx.fill();
      } else if (t - p.flash < 0.25) {
        fx.fillStyle = `rgba(${p.c},${0.5 * (1 - (t - p.flash) / 0.25)})`;
        fx.beginPath(); fx.arc(tx, ty, 3.2 * (FLOW_SCALE / 0.6), 0, 6.2832); fx.fill();
      }
    }
    fx.globalCompositeOperation = "source-over";
    arrived = parts.length ? landed / parts.length : 1;
    if (t > 3.2) { burstT = -1; fx.clearRect(0, 0, flowW, flowH); }
  }

  /* the three albums: cover detent, then drop detent (raw scroll progress) */
  /* two albums per pass, drawn at random from the pairs whose covers look nothing alike:
     contrast = hue distance (0–1) + 1.5 × saturation difference, kept if ≥ 0.5 */
  const ALBUMS = [0, 3];
  const COVER_AT = [0.22, 0.48], DROP_AT = [0.32, 0.58];
  let pairArmed = false;
  function pickPair() {
    const T = bus() && bus().tracks;
    if (!T) return;
    const pairs = [];
    for (let a = 0; a < T.length; a++) for (let b = a + 1; b < T.length; b++) {
      const dh = Math.abs(T[a].hue - T[b].hue), hd = Math.min(dh, 360 - dh) / 180;
      if (hd + 1.5 * Math.abs(T[a].sat - T[b].sat) >= 0.5) pairs.push([a, b]);
    }
    const pr = pairs[(Math.random() * pairs.length) | 0];
    if (!pr) return;
    if (Math.random() < 0.5) pr.reverse();
    ALBUMS[0] = pr[0]; ALBUMS[1] = pr[1];
  }
  let stage = -1, dropped = false, phase = "none", filt = 0.3, capTimer = 0;
  window.__raveFilter = filt;
  function showCover(i, on) {
    const t = bus() && bus().tracks ? bus().tracks[i] : null;
    if (on && t) {
      if (!coverImg.src.endsWith(t.cover)) coverImg.src = t.cover;
      coverTitle.textContent = t.title; coverArtist.textContent = t.artist;
      coverFig.classList.remove("burst"); coverFig.classList.add("show");
    } else coverFig.classList.remove("show");
  }
  function caption(text, ms) {
    clearTimeout(capTimer);
    if (!text) { capW.classList.remove("on"); return; }
    capW.textContent = text; capW.classList.add("on");
    if (ms) capTimer = setTimeout(() => capW.classList.remove("on"), ms);
  }
  const dropOf = (i) => { const R = bus(); return (R && R.tracks && R.tracks[i] && R.tracks[i].drop) || 6; };
  function stepStage(now, p) {
    const R = bus();
    /* on the way in, the muffled music is already the first album, so the cover doesn't change the song */
    /* a fresh pair every time you come in from above */
    if (p <= 0.001) pairArmed = false;
    if (!pairArmed && stage < 0 && p < COVER_AT[0] && R && R.tracks) { pairArmed = true; pickPair(); }
    if (stage < 0 && p < COVER_AT[0] && R && R.on && R.play && R.index !== ALBUMS[0]) { R.setLoop(true); R.play(ALBUMS[0], 0); }
    let k = -1;
    for (let j = 0; j < ALBUMS.length; j++) if (latch("c" + j, p, COVER_AT[j])) k = j;
    const d = k >= 0 && latch("d" + k, p, DROP_AT[k]);
    if (k === stage && d === dropped) return;
    const forwardDrop = k === stage && d && !dropped;
    const albumChanged = k !== stage;
    stage = k; dropped = d;
    if (k < 0) { phase = "none"; showCover(0, false); caption(""); if (R && R.setLoop) R.setLoop(false); return; }
    const i = ALBUMS[k];
    if (R && R.setLoop) R.setLoop(true);
    if (!d) {
      /* dead cabin: the cover alone, the build-up playing behind glass */
      phase = "dead"; burstT = -1; fx.clearRect(0, 0, flowW, flowH);
      showCover(i, true);
      caption(k === 0 ? "Every album has a world." : "");
      /* already playing this album's build-up (from the approach)? let it run instead of jumping */
      const t = R && R.time ? R.time()[0] : 0;
      if (R && R.play && !(R.index === i && R.on && (albumChanged || t < dropOf(i) - 1))) R.play(i, Math.max(0, dropOf(i) - 5));
      return;
    }
    phase = "world";
    if (forwardDrop) {
      /* the drop: the cover breaks into the cabin, and the song jumps to its drop with it */
      burst(now);
      coverFig.classList.add("burst"); coverFig.classList.remove("show");
      if (R && R.play) R.play(i, Math.max(0, dropOf(i) - 0.08));
      if (k === 0) caption("Rave Mode puts you in it.", 3600); else caption("");
      if (window.__detentLock) window.__detentLock(section, DROP_AT[k] + 0.005, 1400);
    } else {
      /* arrived here backwards or by a jump: the album's world is already on */
      arrived = 1; burstT = -1;
      showCover(i, false); caption("");
      if (albumChanged && R && R.play) R.play(i, dropOf(i));
    }
  }

  /* ---------------- scroll + render loop ---------------- */
  let visible = false, frameN = 0;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) resize(); }, { rootMargin: "200px 0px" }).observe(section);
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function progress() {
    const r = section.getBoundingClientRect();
    const span = r.height - window.innerHeight;
    return span > 0 ? Math.max(0, Math.min(1, -r.top / span)) : 0;
  }

  let last = 0, holdNow = 0, slowAcc = 0, slowN = 0;
  const PAPER = new THREE.Color("#ebe8de"), NIGHT = new THREE.Color("#060608");
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.25, (now - last) / 1000) : 0.016;
    /* if frames still run long, step the render density down (never below 0.75), once per second at most */
    if (last) { slowAcc += dt > 0.024 ? 1 : 0; slowN++; }
    if (slowN >= 60) {
      if (slowAcc > 24 && dprCap > 0.76) { dprCap = Math.max(0.75, dprCap - 0.2); renderer.setPixelRatio(dprCap); resize(); }
      slowAcc = 0; slowN = 0;
    }
    last = now;
    if (!visible) return;
    const target = reduceMotion ? 0.58 : progress();
    stepLegs(target, dt);
    const camT = reduceMotion ? 0.5 : camParam();
    window.__carShown = camT;
    const P = pose(camT);
    camera.position.set(P.x, P.y, P.z);
    camera.rotation.set(THREE.MathUtils.degToRad(P.pitch), THREE.MathUtils.degToRad(P.yaw), 0);

    /* the cabin's sky follows the page colour, so nothing reads as an edge on the way in or out */
    const dk = parseFloat(document.documentElement.style.getPropertyValue("--dk")) || 0;
    scene.background.copy(PAPER).lerp(NIGHT, dk);
    scene.fog.color.copy(scene.background);
    const hold = smooth(0.85, 1, legIn) * (1 - smooth(0, 0.25, legOut));
    holdNow = hold;
    section.style.setProperty("--hold", hold.toFixed(3));
    section.classList.toggle("holding", hold > 0.02);
    /* entry captions, then the albums */
    /* "Built for my desk." while outside; "Made for a car." only once the camera has settled between the seats */
    const secTop = section.getBoundingClientRect().top;
    capA.classList.toggle("on", secTop < innerHeight * 0.3 && target < ENTRY_TRIP + 0.06 && legIn < 0.55 && !(inOn === false && legIn > 0.05));
    capB.classList.toggle("on", legIn >= 0.98 && legOut === 0 && target < COVER_AT[0] - 0.008);
    /* the climb out ends in the dark street: close the sheet on a line instead of an empty frame */
    if (capE) capE.classList.toggle("on", legOut > 0.7 && target < 0.985);
    stepStage(now, target);
    const inWorld = phase === "world";
    /* the cabin lights as the colour lands, and fades back to the dome light between albums */
    const wt = inWorld ? (burstT >= 0 ? arrived : 1) : 0;
    world += (wt - world) * (1 - Math.exp(-dt * (inWorld ? 5 : 3.2)));
    domeOn += ((stage >= 0 || legIn < 1 ? 1 : 0) - domeOn) * (1 - Math.exp(-dt * 3));
    /* behind glass while the cover waits; wide open from the drop on */
    /* muffled from the moment you approach until the first drop, muffled again at every new cover,
       wide open only once a cover has broken into the cabin (and on the way out) */
    filt += ((inWorld || legOut > 0 ? 1 : 0.3) - filt) * (1 - Math.exp(-dt * (inWorld ? 16 : 3)));
    window.__raveFilter = filt;
    /* the glow lets go during the second half of the climb out, and is always gone before the section unpins */
    const leave = Math.min(1 - smooth(0.45, 0.95, legOut), 1 - smooth(0.97, 0.995, target));
    flowCv.style.opacity = (Math.min(1, dk * 1.4) * leave).toFixed(3);
    stepFlow(now);
    edgeEl.style.opacity = (world * leave * Math.min(1, dk * 1.4) * (0.3 + 0.4 * liveBass)).toFixed(3);
    if ((frameN & 7) === 0 && bus()) {
      const c = bus().engine.cur, css = (q) => `rgb(${q[0] | 0},${q[1] | 0},${q[2] | 0})`;
      edgeEl.style.setProperty("--g1", css(c[0])); edgeEl.style.setProperty("--g2", css(c[1])); edgeEl.style.setProperty("--g3", css(c[2]));
    }
    const hf = smooth(0.55, 1, legIn) * (1 - smooth(0, 0.4, legOut));
    if (Math.abs(hf - holdFov) > 0.002) { holdFov = hf; camera.fov = baseFov + 14 * hf; camera.updateProjectionMatrix(); }

    updateLights();
    if ((frameN++ & 1) === 0) drawScreen();
    if (frameN % 30 === 1) drawCluster();
    composer.render();
  }
  requestAnimationFrame(frame);
}
