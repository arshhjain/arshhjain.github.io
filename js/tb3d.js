import * as THREE from "three";
import { createDesk, css as put, fade } from "./triage.js?v=2612260040";

/* DWG 002: Turbine blade triage. The world outside the window; the desk itself is js/triage.js.
   Opening: an operator slumped outside the site cabin while a drone works the farm. Every photo it takes flies to his
   monitor and lands on it as one more tile.
   Chapter 1 (your turn): the camera pushes into the monitor and the monitor's screen grows into the triage desk. The farm stays
   visible above it like a window, with the drone still scanning and its photos dropping into the tray.
   Chapters 2 and 3 (the model, all 159): the desk plays them; out here the drone keeps working.
   Chapter 4 (crews out): the desk drops away, the crews drive out, each turbine they reach spins up, the operator is on his feet. */
{
  const section = document.getElementById("turbine");
  const canvas = document.getElementById("tbWorld");
  if (section && canvas) {
    const stage = document.getElementById("tbStage");
    const labelsEl = document.getElementById("tbLabels");
    const capsEl = document.getElementById("tbCaps");
    const caps = [...section.querySelectorAll(".tb-cap")];
    const copyEl = document.getElementById("tbCopy");
    const headEl = section.querySelector(".sheet-head");
    const annot = document.getElementById("tbAnnot");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pv = window.__pv || null;   /* set only when the page is running behind the home index (js/pv.js) */
    if (pv) pv.ms = 2700;

    const css = getComputedStyle(document.documentElement);
    const PAPER = new THREE.Color("#ebe8de"), PAPER2 = new THREE.Color("#e2dfd3");
    const INK = new THREE.Color("#17160f"), ACCENT = new THREE.Color((css.getPropertyValue("--accent") || "#ff4a1c").trim());

    /* Setting up is cut into pieces with a breath between them, so the page (or the home index around it) stays free */
    const breathe = () => new Promise((r) => setTimeout(r));

    /* ---------- renderer / camera ---------- */
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.debug.checkShaderErrors = false;   /* reading the shader log makes the page wait for the compiler */
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(PAPER, 90, 300);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 600);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d4c4, 2.1));
    const sun = new THREE.DirectionalLight(0xffffff, 0.95);
    sun.position.set(-30, 60, 40);
    scene.add(sun);

    /* Everything that never moves is poured into four buffers, one per kind of paint, and drawn in four calls: shaded faces,
       flat faces, ink lines and faint lines. Colour, and the strength of the faint lines, ride on the vertices. */
    const TREE = new THREE.Color("#cfcab8"), HILL = new THREE.Color("#d9d5c6"), ROAD = new THREE.Color("#ddd9cb");
    const shadeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const flatMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const lineMat = new THREE.LineBasicMaterial({ color: INK });
    const accentMat = new THREE.MeshBasicMaterial({ color: ACCENT });
    const ONE = new THREE.Matrix4(), tv = new THREE.Vector3(), nm = new THREE.Matrix3();
    function batch({ normals = false, colors = 0, skin = false } = {}) {
      const pos = [], nor = [], col = [], idx = [], bone = [], weight = [];
      const b = {
        add(geo, m = ONE, color = null, alpha = 1, joint = 0) {
          const p = geo.attributes.position, n = geo.attributes.normal, base = pos.length / 3;
          nm.getNormalMatrix(m);
          for (let i = 0; i < p.count; i++) {
            tv.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(tv.x, tv.y, tv.z);
            if (normals) { tv.fromBufferAttribute(n, i).applyNormalMatrix(nm); nor.push(tv.x, tv.y, tv.z); }
            if (colors) { col.push(color.r, color.g, color.b); if (colors === 4) col.push(alpha); }
            if (skin) { bone.push(joint, 0, 0, 0); weight.push(1, 0, 0, 0); }
          }
          if (geo.index) for (let i = 0; i < geo.index.count; i++) idx.push(base + geo.index.array[i]); else for (let i = 0; i < p.count; i++) idx.push(base + i);
          return b;
        },
        geometry() {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          if (normals) g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
          if (colors) g.setAttribute("color", new THREE.Float32BufferAttribute(col, colors));
          if (skin) { g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(bone, 4)); g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weight, 4)); }
          g.setIndex(idx);
          return g;
        }
      };
      return b;
    }
    const world = { shade: batch({ normals: true, colors: 3 }), flat: batch({ colors: 3 }), ink: batch(), faint: batch({ colors: 4 }) };
    const edges = (geo, deg = 28) => new THREE.EdgesGeometry(geo, deg);
    const segments = (pts) => new THREE.BufferGeometry().setFromPoints(pts);
    const strip = (pts, closed) => { const o = []; for (let i = 1; i < pts.length; i++) o.push(pts[i - 1], pts[i]); if (closed) o.push(pts[pts.length - 1], pts[0]); return segments(o); };
    const at = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === "number" ? new THREE.Vector3(s, s, s) : s);
    /* a shaded solid with its outline */
    const solid = (geo, m, color = PAPER) => { world.shade.add(geo, m, color); world.ink.add(edges(geo), m); };
    /* many copies of one thing, in one call. A line set takes the same per-copy matrices as a mesh does */
    function copies(geo, mat, n, lines, share) {
      const o = lines ? new THREE.LineSegments(geo, mat) : new THREE.InstancedMesh(geo, mat, n);
      if (lines) { o.isInstancedMesh = true; o.count = n; o.instanceColor = null; o.morphTexture = null; o.instanceMatrix = share || new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16); }
      else if (share) o.instanceMatrix = share;
      o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; scene.add(o);
      return o;
    }
    const NONE = new THREE.Matrix4().makeScale(0, 0, 0);

    /* ---------- ground ---------- */
    world.flat.add(new THREE.PlaneGeometry(700, 700), at(0, 0, -120, -Math.PI / 2), PAPER);
    world.faint.add(new THREE.GridHelper(700, 140).geometry, at(0, 0.01, -120), INK, 0.08);

    /* ---------- turbines ---------- */
    const TOWER = 26, BLADE = 13;
    const towerGeo = new THREE.CylinderGeometry(0.42, 0.95, TOWER, 20); towerGeo.translate(0, TOWER / 2, 0);
    const nacGeo = new THREE.BoxGeometry(1.5, 1.5, 3.6); nacGeo.translate(0, 0, -0.9);
    const hubGeo = new THREE.ConeGeometry(0.62, 1.3, 16); hubGeo.rotateX(Math.PI / 2);
    const bladeGeo = (() => {
      const s = new THREE.Shape();
      s.moveTo(-0.28, 0.4); s.lineTo(0.62, 1.6); s.quadraticCurveTo(0.5, BLADE * 0.55, 0.14, BLADE);
      s.lineTo(-0.08, BLADE); s.quadraticCurveTo(-0.32, BLADE * 0.5, -0.4, 1.4); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false });
      g.translate(0, 0, -0.11);
      return g;
    })();
    /* the rotor turns, so all 24 are copies of one; towers and nacelles stand still and go into the static buffers */
    const rotorFill = batch({ normals: true, colors: 3 }).add(hubGeo, ONE, PAPER2), rotorInk = batch().add(edges(hubGeo));
    { const e = edges(bladeGeo); for (let k = 0; k < 3; k++) { const m = at(0, 0, 0, 0, 0, (k * 2 * Math.PI) / 3); rotorFill.add(bladeGeo, m, PAPER); rotorInk.add(e, m); } }

    const turbines = [];
    function turbine(x, z, name) {
      solid(towerGeo, at(x, 0, z)); solid(nacGeo, at(x, TOWER + 0.4, z));
      /* bare nodes, never drawn: they say where a blade is when the drone asks */
      const g = new THREE.Object3D(); g.position.set(x, 0, z);
      const rotor = new THREE.Object3D(); rotor.position.set(0, TOWER + 0.4, 1.3); g.add(rotor);
      const blades = [0, 1, 2].map((k) => { const b = new THREE.Object3D(); b.rotation.z = (k * 2 * Math.PI) / 3; rotor.add(b); return b; });
      const t = { g, rotor, blades, name, x, z, angle: Math.random() * 6.28, speed: 0.55 + Math.random() * 0.15, state: "ok", stateT: 0, label: null };
      turbines.push(t);
      return t;
    }
    /* the farm: staggered rows receding from the cabin */
    const FARM = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) FARM.push([-52 + c * 32 + (r % 2) * 16, -62 - r * 40]);
    FARM.forEach(([x, z], i) => turbine(x, z, `T-${String(i + 1).padStart(2, "0")}`));
    const rotors = copies(rotorFill.geometry(), shadeMat, turbines.length), rotorLines = copies(rotorInk.geometry(), lineMat, turbines.length, true, rotors.instanceMatrix);
    const spin = new THREE.Matrix4();
    function placeRotors() {
      turbines.forEach((t, i) => { spin.makeRotationZ(t.rotor.rotation.z).setPosition(t.x, TOWER + 0.4, t.z + 1.3); rotors.setMatrixAt(i, spin); });
      rotors.instanceMatrix.needsUpdate = true;
    }
    const byName = (n) => turbines.find((t) => t.name === n);
    const T04 = byName("T-04");
    const FIRST_FLAGS = ["T-04", "T-08", "T-15"];

    /* T-04 is parked with blade B pointing down and to the right, toward the drone's approach; its crack sits mid-span.
       Blade B carries a 120° offset, so a rotor angle of 1.69 rad puts it at ~217°. */
    const PARK = 1.69;
    const crackB = T04.blades[1];
    const crack = (() => {
      const pts = [], n = 9;
      for (let i = 0; i < n; i++) {
        const y = 6.9 + i * 0.15, x = 0.1 + Math.sin(i * 2.3) * 0.08 + (i % 2 ? 0.03 : -0.03);
        pts.push(new THREE.Vector3(x, y, 0.13));
      }
      const l = new THREE.LineSegments(strip(pts), lineMat);
      l.matrixAutoUpdate = false; l.frustumCulled = false; scene.add(l);
      return l;
    })();

    await breathe();
    /* ---------- landscape: hills drawn as contours, tree clusters, access roads, substation and a power line ---------- */
    const domeGeo = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    function hill(x, z, rx, rz, h) {
      world.shade.add(domeGeo, at(x, 0, z, 0, 0, 0, new THREE.Vector3(rx, h, rz)), HILL);
      for (let k = 1; k <= 5; k++) {
        const y = (h * k) / 6, f = Math.sqrt(1 - (y / h) ** 2), pts = [];
        for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; pts.push(new THREE.Vector3(x + Math.cos(a) * rx * f, y + 0.05, z + Math.sin(a) * rz * f)); }
        world.faint.add(strip(pts, true), ONE, INK, 0.35);
      }
    }
    [[-150, -150, 70, 50, 22], [-40, -250, 110, 46, 30], [110, -255, 120, 50, 26], [235, -150, 70, 60, 20], [-120, -10, 40, 34, 9], [200, 10, 44, 30, 8]]
      .forEach((h) => hill(...h));

    function road(x1, z1, x2, z2, w = 2.4) {
      const len = Math.hypot(x2 - x1, z2 - z1);
      world.flat.add(new THREE.PlaneGeometry(w, len), at((x1 + x2) / 2, 0.02, (z1 + z2) / 2, -Math.PI / 2, 0, Math.atan2(x2 - x1, z2 - z1)), ROAD);
      const nx = (-(z2 - z1) / len) * (w / 2), nz = ((x2 - x1) / len) * (w / 2);
      world.faint.add(segments([
        new THREE.Vector3(x1 + nx, 0.03, z1 + nz), new THREE.Vector3(x2 + nx, 0.03, z2 + nz),
        new THREE.Vector3(x1 - nx, 0.03, z1 - nz), new THREE.Vector3(x2 - nx, 0.03, z2 - nz)]), ONE, INK, 0.28);
    }
    /* a trunk road from the cabin up the middle of the farm, a row road behind each row, a short spur to every tower */
    road(4, 8, 4, -196, 3);
    for (let r = 0; r < 4; r++) { const z = -62 - r * 40 - 7; road(-60, z, 150, z); }
    turbines.forEach((t) => road(t.x, t.z, t.x, t.z - 7, 1.4));

    const crownGeo = new THREE.ConeGeometry(1.1, 3.2, 7); crownGeo.translate(0, 2.4, 0);
    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.9, 6); trunkGeo.translate(0, 0.45, 0);
    const crownEdges = edges(crownGeo, 30);
    let ts = 41;
    const trnd = () => { ts = (ts * 16807) % 2147483647; return ts / 2147483647; };
    function grove(cx, cz, n, spread) {
      for (let i = 0; i < n; i++) {
        const a = trnd() * Math.PI * 2, r = Math.sqrt(trnd()) * spread, s = 0.7 + trnd() * 0.7;
        const m = at(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r, 0, 0, 0, s);
        world.shade.add(crownGeo, m, TREE).add(trunkGeo, m, INK); world.ink.add(crownEdges, m);
      }
    }
    [[-26, -14, 7, 5], [24, 14, 6, 5], [-30, -40, 9, 9], [70, -42, 7, 7], [-70, -110, 10, 10], [130, -118, 9, 9], [40, -205, 12, 12], [160, -40, 8, 8]]
      .forEach((g) => grove(...g));

    /* substation by the trunk road, and a line of pylons heading off the site */
    const SUB = new THREE.Vector3(30, 0, -14);
    world.flat.add(new THREE.PlaneGeometry(14, 10), at(SUB.x, 0.025, SUB.z, -Math.PI / 2), ROAD);
    world.faint.add(edges(new THREE.BoxGeometry(14, 1.6, 10), 1), at(SUB.x, 0.8, SUB.z), INK, 0.55);
    { const g = new THREE.BoxGeometry(2.2, 2.4, 2.2); for (const dx of [-3.5, 0, 3.5]) solid(g, at(SUB.x + dx, 1.2, SUB.z - 1.5)); }
    road(SUB.x - 7, SUB.z + 5, 4, SUB.z + 5, 2);
    const pylonGeo = new THREE.CylinderGeometry(0.15, 0.55, 14, 4); pylonGeo.translate(0, 7, 0);
    const armGeo = new THREE.BoxGeometry(5, 0.2, 0.2), pylonEdges = edges(pylonGeo, 1);
    const pylons = [];
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Vector3(SUB.x + 14 + i * 34, 0, SUB.z - 6 - i * 4);
      world.ink.add(pylonEdges, at(p.x, p.y, p.z)); world.shade.add(armGeo, at(p.x, 12.5, p.z), INK);
      pylons.push(p);
    }
    for (const side of [-2.2, 2.2]) {
      const pts = [new THREE.Vector3(SUB.x + 4, 2.4, SUB.z - 1.5)];
      pylons.forEach((p, i) => {
        const top = new THREE.Vector3(p.x + side * 0.2, 12.4, p.z + side);
        if (i) { const prev = pts[pts.length - 1]; for (let k = 1; k < 8; k++) { const u = k / 8; pts.push(prev.clone().lerp(top, u).add(new THREE.Vector3(0, -Math.sin(Math.PI * u) * 1.4, 0))); } }
        pts.push(top);
      });
      world.faint.add(strip(pts), ONE, INK, 0.5);
    }

    await breathe();
    /* ---------- site cabin, operator, monitor ---------- */
    const CAB = new THREE.Vector3(10, 0, 4);
    solid(new THREE.BoxGeometry(6, 2.8, 3.4), at(CAB.x, 1.4, CAB.z));
    solid(new THREE.BoxGeometry(6.4, 0.18, 3.8), at(CAB.x, 2.89, CAB.z), PAPER2);
    world.shade.add(new THREE.PlaneGeometry(0.95, 2.0), at(CAB.x - 1.9, 1.0, CAB.z + 1.71), INK).add(new THREE.PlaneGeometry(1.6, 0.8), at(CAB.x + 1.3, 1.7, CAB.z + 1.71), INK);
    solid(new THREE.BoxGeometry(1.7, 0.42, 0.9), at(CAB.x - 0.25, 0.21, CAB.z + 2.15), PAPER2);
    { const g = new THREE.CircleGeometry(0.95, 32); world.flat.add(g, at(CAB.x + 1.4, 3.0, CAB.z, -Math.PI / 2), PAPER2); world.ink.add(edges(g, 1), at(CAB.x + 1.4, 3.01, CAB.z, -Math.PI / 2)); }
    /* monitor on a stand beside the step: every photo the drone sends lands on it as one more tile */
    const screenCv = document.createElement("canvas"); screenCv.width = 416; screenCv.height = 246;
    const screenCx = screenCv.getContext("2d"), screenTex = new THREE.CanvasTexture(screenCv);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenCx.fillStyle = "#17160f"; screenCx.fillRect(0, 0, 416, 246);
    const wallImg = new Image(); wallImg.src = "assets/media/turbine/test-wall.webp";
    function screenTile(n, k) {
      if (!wallImg.complete || !wallImg.naturalWidth) return;
      const S = 112, c = n % 16, r = Math.floor(n / 16);
      screenCx.drawImage(wallImg, (k % 13) * S, Math.floor(k / 13) * S, S, S, 4 + c * 25.6, 4 + r * 24, 23, 21.6);
      screenTex.needsUpdate = true;
    }
    const MON = new THREE.Vector3(CAB.x + 1.15, 0, CAB.z + 2.5);
    world.shade.add(new THREE.CylinderGeometry(0.05, 0.05, 1.15, 8), at(MON.x, 0.58, MON.z), INK);
    solid(new THREE.BoxGeometry(0.9, 0.58, 0.08), at(MON.x, 1.35, MON.z, 0, -0.5));
    const screen = new THREE.Group(); screen.position.set(MON.x, 1.35, MON.z); screen.rotation.y = -0.5; scene.add(screen);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.46), new THREE.MeshBasicMaterial({ color: 0xffffff, map: screenTex })); glow.position.set(0, 0, 0.045); screen.add(glow);
    const MON_TOP = new THREE.Vector3(MON.x, 1.7, MON.z);
    const MON_BASE = new THREE.Vector3(MON.x, 1.06, MON.z);

    /* the static world is complete: four objects, none of which ever needs its matrix again */
    for (const [b, o] of [[world.shade, new THREE.Mesh(undefined, shadeMat)], [world.flat, new THREE.Mesh(undefined, flatMat)], [world.ink, new THREE.LineSegments(undefined, lineMat)],
      [world.faint, new THREE.LineSegments(undefined, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }))]]) { o.geometry = b.geometry(); o.matrixAutoUpdate = false; o.frustumCulled = false; scene.add(o); }

    await breathe();
    /* the operator: a jointed figure with three poses. Units in metres, seated on the step */
    const man = (() => {
      const m = new THREE.Group();
      /* one figure, one call: every part hangs rigidly on the joint it belongs to */
      const body = batch({ normals: true, colors: 3, skin: true }), bones = [];
      const part = (joint, geo, x = 0, y = 0, z = 0, c = INK) => { let i = bones.indexOf(joint); if (i < 0) i = bones.push(joint) - 1; body.add(geo, at(x, y, z), c, 1, i); };
      const limb = (joint, len, r) => part(joint, new THREE.CapsuleGeometry(r, len, 4, 10), 0, -len / 2, 0);
      const hips = new THREE.Group(); m.add(hips);
      const torso = new THREE.Group(); hips.add(torso);
      part(torso, new THREE.CapsuleGeometry(0.2, 0.42, 4, 12), 0, 0.32);
      const neck = new THREE.Group(); neck.position.y = 0.66; torso.add(neck);
      const head = new THREE.Object3D(); head.position.y = 0.16; neck.add(head);
      part(neck, new THREE.SphereGeometry(0.15, 16, 12), 0, 0.16);
      part(neck, new THREE.SphereGeometry(0.165, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.19, 0, ACCENT);
      part(neck, new THREE.CylinderGeometry(0.2, 0.2, 0.02, 18), 0, 0.19, 0.03, ACCENT);
      const arm = (side) => {
        const sh = new THREE.Group(); sh.position.set(0.25 * side, 0.58, 0); torso.add(sh);
        limb(sh, 0.26, 0.06);
        const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
        limb(el, 0.24, 0.055);
        return { sh, el };
      };
      const leg = (side) => {
        const hp = new THREE.Group(); hp.position.set(0.11 * side, 0, 0); hips.add(hp);
        limb(hp, 0.38, 0.075);
        const kn = new THREE.Group(); kn.position.y = -0.44; hp.add(kn);
        limb(kn, 0.38, 0.07);
        return { hp, kn };
      };
      const J = { hips, torso, neck, L: arm(1), R: arm(-1), LL: leg(1), RL: leg(-1) };
      m.position.set(CAB.x - 0.25, 0, CAB.z + 2.2);
      m.rotation.y = 0.35;
      scene.add(m);
      const figure = new THREE.SkinnedMesh(body.geometry(), shadeMat);
      figure.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
      figure.frustumCulled = false; scene.add(figure);
      /* poses: [hipsY, torsoX, neckX, L.sh(x,z), L.el x, R.sh(x,z), R.el x, legs hp x, kn x] */
      const SULK = { hy: 0.86, tx: 0.62, nx: 0.55, ls: [-0.95, 0.1], le: -1.9, rs: [-0.55, -0.25], re: -0.9, hp: -1.45, kn: 1.5 };
      const WATCH = { hy: 0.86, tx: 0.12, nx: -0.28, ls: [-0.55, 0.12], le: -0.6, rs: [-0.35, -0.15], re: -0.5, hp: -1.45, kn: 1.5 };
      const STAND = { hy: 0.9, tx: 0.0, nx: -0.12, ls: [0.0, 0.08], le: -0.15, rs: [-0.05, -0.08], re: -0.15, hp: 0, kn: 0 };
      /* the cheer: both arms straight up, head back */
      const CHEER = { hy: 0.9, tx: -0.08, nx: -0.35, ls: [-2.95, 0.32], le: -0.1, rs: [-2.95, -0.32], re: -0.1, hp: 0, kn: 0 };
      /* after the cheer: hands on hips */
      const HIPS = { hy: 0.9, tx: 0.0, nx: -0.1, ls: [0.25, 0.95], le: -2.1, rs: [0.25, -0.95], re: -2.1, hp: 0, kn: 0 };
      const lerp = (a, b, t) => a + (b - a) * t;
      function pose(a, b, t, tap) {
        const P = (k) => lerp(a[k], b[k], t);
        J.hips.position.y = P("hy");
        J.torso.rotation.x = P("tx");
        J.neck.rotation.x = P("nx");
        J.L.sh.rotation.set(lerp(a.ls[0], b.ls[0], t), 0, lerp(a.ls[1], b.ls[1], t));
        J.L.el.rotation.x = P("le");
        /* the tap: right arm reaches toward the monitor and comes back */
        J.R.sh.rotation.set(lerp(a.rs[0], b.rs[0], t) - tap * 0.9, 0, lerp(a.rs[1], b.rs[1], t) - tap * 0.55);
        J.R.el.rotation.x = P("re") + tap * 0.5;
        for (const L of [J.LL, J.RL]) { L.hp.rotation.x = P("hp"); L.kn.rotation.x = P("kn"); }
      }
      return { g: m, head, SULK, WATCH, STAND, CHEER, HIPS, pose };
    })();

    /* ---------- drone ---------- */
    /* one drone on its round, and four more behind the home index: the same four sets of copies draw them all */
    const FLEET = pv ? 5 : 1;
    const drone = (() => {
      const hullGeo = new THREE.BoxGeometry(0.62, 0.2, 0.62), armG = new THREE.BoxGeometry(0.62, 0.05, 0.07), disc = edges(new THREE.CircleGeometry(0.24, 18), 1);
      const fill = batch({ normals: true, colors: 3 }).add(hullGeo, ONE, PAPER2), ink = batch().add(edges(hullGeo)), hubs = [];
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2, x = Math.cos(a), z = Math.sin(a);
        fill.add(armG, at(x * 0.38, 0.02, z * 0.38, 0, -a), INK); ink.add(disc, at(x * 0.68, 0.09, z * 0.68, -Math.PI / 2)); hubs.push([x * 0.68, z * 0.68]);
      }
      const barFill = batch({ normals: true, colors: 3 }).add(new THREE.BoxGeometry(0.42, 0.015, 0.04), ONE, INK);
      const hull = copies(fill.geometry(), shadeMat, FLEET), lines = copies(ink.geometry(), lineMat, FLEET, true, hull.instanceMatrix);
      const bars = copies(barFill.geometry(), shadeMat, FLEET * 4), eyes = copies(new THREE.SphereGeometry(0.09, 12, 10), accentMat, FLEET);
      const g = new THREE.Object3D(); g.scale.setScalar(1.15);
      const eye = new THREE.Object3D(); eye.position.set(0, -0.11, 0.26); g.add(eye);
      const m = new THREE.Matrix4(), turn = new THREE.Matrix4();
      /* node: where the drone is, or null to hide it */
      function put(i, node, angle, blink = 1) {
        if (!node) { hull.setMatrixAt(i, NONE); eyes.setMatrixAt(i, NONE); for (let k = 0; k < 4; k++) bars.setMatrixAt(i * 4 + k, NONE); return; }
        node.updateMatrix(); hull.setMatrixAt(i, node.matrix);
        for (let k = 0; k < 4; k++) bars.setMatrixAt(i * 4 + k, m.copy(node.matrix).multiply(turn.makeRotationY(k % 2 ? angle : -angle).setPosition(hubs[k][0], 0.09, hubs[k][1])));
        eyes.setMatrixAt(i, m.copy(node.matrix).multiply(turn.makeScale(blink, blink, blink).setPosition(0, -0.11, 0.26)));
      }
      const flush = (n) => { hull.count = lines.count = eyes.count = n; bars.count = n * 4; for (const o of [hull, bars, eyes]) o.instanceMatrix.needsUpdate = true; };
      return { g, eye, put, flush };
    })();
    const LENS = new THREE.Vector3();

    /* laser fan: a triangle from the lens to a chord line on the target blade */
    const fanGeo = new THREE.BufferGeometry();
    fanGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    const fan = new THREE.Mesh(fanGeo, new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    fan.frustumCulled = false; scene.add(fan);
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    const beam = new THREE.Line(beamGeo, new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, depthTest: false }));
    beam.frustumCulled = false; beam.renderOrder = 4; scene.add(beam);
    const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
    /* point the fan at blade `b` at radius r (in blade units), fanning across the chord */
    function laser(b, r, alpha) {
      fan.visible = beam.visible = alpha > 0.01;
      if (!fan.visible) return;
      drone.eye.getWorldPosition(LENS);
      b.localToWorld(tmpA.set(-0.55, r, 0.12)); b.localToWorld(tmpB.set(0.75, r, 0.12));
      const f = fanGeo.attributes.position.array;
      f.set([LENS.x, LENS.y, LENS.z, tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z]);
      fanGeo.attributes.position.needsUpdate = true;
      beamGeo.attributes.position.array.set([tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z]);
      beamGeo.attributes.position.needsUpdate = true;
      fan.material.opacity = 0.22 * alpha; beam.material.opacity = alpha;
    }

    await breathe();
    /* ---------- labels & projection ---------- */
    const v3 = new THREE.Vector3();
    let W = 1, H = 1, box = null, cw = 0, ch = 0;
    function project(p, inWindow) {
      v3.copy(p).project(camera);
      if (box) { const x = (v3.x * 0.5 + 0.5) * box.vw, y = (-v3.y * 0.5 + 0.5) * box.vh; return inWindow ? { x, y, behind: v3.z > 1 } : { x: x - box.stage.left, y: y - box.stage.top, behind: v3.z > 1 }; }
      return { x: (v3.x * 0.5 + 0.5) * W, y: (-v3.y * 0.5 + 0.5) * H, behind: v3.z > 1 };
    }
    const place = (el, p, dx = 0, dy = 0, ax = "-50%", ay = "-100%") => {
      const s = project(p);
      el.style.transform = `translate3d(${Math.round(s.x + dx)}px, ${Math.round(s.y + dy)}px, 0) translate(${ax}, ${ay})`;
      return s;
    };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const mix = (a, b, t) => a + (b - a) * t;
    const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    /* where the scroll is, in chapters (js/chapters.js): 0 the farm, 1 your turn, 2 the model, 3 all 159, 4 crews out.
       Everything below is drawn from it, so any place you stop is a picture and going back undoes it exactly. Only the
       drone, its photos, the rotors and the beacons keep a clock of their own */
    let q = 0;
    const goTo = (i) => window.__chapters.go(i);
    const desk = createDesk({ section, stage, reduceMotion, goTo });
    const deskEl = desk.desk;

    await breathe();
    /* ---------- the drone's round: it scans the stopped turbines and sends a photo every half second ---------- */
    const CREWS = [["structural", "STRUCTURAL", ["crack", "craze_crack"]], ["laminate", "LAMINATE", ["delamination"]], ["leading_edge", "LEADING EDGE", ["erosion"]], ["lightning", "LIGHTNING PROT.", ["lightning_damage"]], ["coating", "COATING", ["surface_damage"]]];
    const CREW_OF = Object.fromEntries(CREWS.flatMap(([k, , cs]) => cs.map((c) => [c, k])));
    const CREW_NAME = Object.fromEntries(CREWS.map(([k, n]) => [k, n]));
    const LOW_CONF = 0.6, pretty = (c) => c.replace("_", " ");
    let recs = [];
    const HOVER = (t) => new THREE.Vector3(t.x + 4.2, TOWER - 2.2, t.z + 7.5);
    const HELD = [2, 3, 8, 1, 7];   /* the damaged ones: standing still until a crew reaches them */
    HELD.forEach((i) => { turbines[i].go = 0; });
    T04.angle = PARK;
    const scout = { route: HELD.slice(0, 4), at: 0, t: 0, pos: HOVER(turbines[HELD[0]]), from: HOVER(turbines[HELD[0]]), shot: 0, sent: 0, turbine: turbines[HELD[0]], scanning: false, r: 2, blade: null };
    const FLY = 2.2, SCAN = 4.4, TOTAL = 159;
    const bladeW = new THREE.Vector3();
    function pickBlade(t) {
      let best = t.blades[0], d = 1e9;
      for (const b of t.blades) { b.localToWorld(bladeW.set(0, 8, 0)); const q = bladeW.distanceTo(scout.pos); if (q < d) { d = q; best = b; } }
      return best;
    }
    function stepScout(now, dt) {
      const s = scout; s.t += dt;
      const go = ease(clamp(s.t / FLY, 0, 1)), dest = HOVER(s.turbine);
      s.pos.copy(s.from).lerp(dest, go); s.pos.y += Math.sin(Math.PI * go) * 5 + (reduceMotion ? 0 : Math.sin(now * 0.0019) * 0.35);
      const was = s.scanning; s.scanning = s.t > FLY && s.t < FLY + SCAN;
      if (s.scanning && !was) { s.blade = pickBlade(s.turbine); s.shot = 0.25; }
      if (s.scanning) {
        const u = (s.t - FLY) / SCAN; s.r = 1.6 + (u < 0.5 ? u * 2 : 2 - u * 2) * (BLADE - 2.4);
        s.shot -= dt;
        if (s.shot <= 0) { s.shot = 0.5; send(); }
      }
      if (s.t > FLY + SCAN + 0.2) { s.t = 0; s.from.copy(dest); s.at = (s.at + 1) % s.route.length; s.turbine = turbines[s.route[s.at]]; }
    }

    /* photos in the air: small tiles on an arc from the drone to the monitor, or to the tray once the desk is up */
    const flights = [], POOL = 12;
    for (let i = 0; i < POOL; i++) { const e = document.createElement("i"); e.className = "td-fly"; labelsEl.appendChild(e); flights.push({ e, on: false, t: 0, r: null, from: new THREE.Vector3() }); }
    const link = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    link.setAttribute("class", "tb-leader td-link"); link.innerHTML = "<path/>"; labelsEl.appendChild(link);
    const linkPath = link.querySelector("path");
    let landed = 0, queue = [];
    function send() {
      if (!recs.length || q > 3.05) return;
      const f = flights.find((q) => !q.on); if (!f) return;
      /* past the last photo it goes round again: the stream never dries up, the count stays honest at 159 */
      f.r = queue[scout.sent % queue.length]; f.n = scout.sent; scout.sent++;
      f.on = true; f.t = 0; f.from.copy(scout.pos);
      f.e.style.backgroundPosition = desk.tileBg(f.r.k);
      flash = 1;
    }
    let flash = 0;
    function land(f) { screenTile(f.n % TOTAL, f.r.k); landed = Math.min(TOTAL, landed + 1); desk.receive(f.r, landed); }
    const target = { x: 0, y: 0 };
    function aim(a) {
      const m = project(MON_MID);
      if (a <= 0) { target.x = m.x; target.y = m.y; return; }
      const r = inboxAt, k = sm(0.35, 0.8, a);
      target.x = mix(m.x, r.x, k); target.y = mix(m.y, r.y, k);
    }
    const inboxAt = { x: 0, y: 0, left: 0, top: 0 };
    const arc = (x0, y0, x1, y1, u) => { const cx = (x0 + x1) / 2, cy = Math.min(y0, y1) - Math.min(90, Math.abs(x1 - x0) * 0.25) , q = 1 - u; return [q * q * x0 + 2 * q * u * cx + u * u * x1, q * q * y0 + 2 * q * u * cy + u * u * y1]; };
    function stepFlights(dt, a, e) {
      const alpha = (1 - sm(0, 0.25, e)) * (box ? 1 - sm(0, 0.4, pv.k) : 1);
      for (const f of flights) {
        if (!f.on) continue;
        f.t += dt / 1.25;
        if (f.t >= 1) { f.on = false; f.e.style.opacity = 0; land(f); continue; }
        const u = f.t * f.t * (3 - 2 * f.t), s = project(f.from), q = arc(s.x, s.y, target.x, target.y, u);
        const sc = a > 0.5 ? mix(0.45, 1, sm(0, 0.35, f.t)) * mix(1, 0.8, sm(0.8, 1, f.t)) : mix(0.4, 1, sm(0, 0.4, f.t)) * mix(1, 0.32, sm(0.55, 1, f.t));
        f.e.style.opacity = (alpha * sm(0, 0.08, f.t)).toFixed(3);
        f.e.style.transform = `translate3d(${q[0].toFixed(1)}px, ${q[1].toFixed(1)}px, 0) translate(-50%, -50%) scale(${sc.toFixed(3)}) rotate(${((1 - f.t) * 10 - 4).toFixed(1)}deg)`;
      }
      const s = project(scout.pos), lit = scout.scanning ? 1 : 0.35;
      linkA += (lit - linkA) * Math.min(1, dt * 5);
      link.style.opacity = (alpha * linkA * 0.7).toFixed(3);
      const cx = (s.x + target.x) / 2, cy = Math.min(s.y, target.y) - Math.min(90, Math.abs(target.x - s.x) * 0.25);
      linkPath.setAttribute("d", `M${s.x.toFixed(1)} ${s.y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${target.x.toFixed(1)} ${target.y.toFixed(1)}`);
      place(droneTag, tmpP.copy(scout.pos).add(tmpL.set(0, 1.5 + clamp(q, 0, 1) * 1.6, 0)), 0, -4);
      /* the tag never runs under the title or a caption, and a phone has no room for it */
      const clash = W < 600 || (s.x - 62 < textEdge && s.y < titleH + 90);
      droneTag.style.opacity = clash ? 0 : alpha.toFixed(3);
      const name = scout.scanning ? `SCANNING ${scout.turbine.name}` : `NEXT ${scout.turbine.name}`;
      if (droneTag.textContent !== name) droneTag.textContent = name;
    }
    let linkA = 0;
    const droneTag = document.createElement("span");
    droneTag.className = "tb-drone"; labelsEl.appendChild(droneTag);

    const loading = fetch(new URL("../assets/media/turbine/triage.json", import.meta.url)).then((r) => r.json());
    async function begin(d) {
      queue = d.recs.slice(); let s2 = 7;
      const r2 = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; };
      for (let i = queue.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [queue[i], queue[j]] = [queue[j], queue[i]]; }
      recs = d.recs;
      await desk.load(d, breathe);
      desk.layout(W, H, tops, gutter);
      await breathe();
      /* it has been at it for a while when you arrive */
      await wallImg.decode().catch(() => {});
      for (let i = 0; i < 48; i++) { screenTile(i, queue[i].k); if (i % 16 === 15) await breathe(); }
      scout.sent = Math.max(scout.sent, 48); landed = Math.max(landed, 48); desk.receive(queue[47], landed);
      readInbox();
    }

    /* ---------- the crews' vans: out of the yard, up the trunk road, along the row, down the spur ---------- */
    const fleet = (() => {
      const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), body = box(1.9, 1.7, 3.3), cab = box(1.9, 1.15, 1.2), wheel = new THREE.CylinderGeometry(0.4, 0.4, 0.24, 14);
      const fill = batch({ normals: true, colors: 3 }).add(body, at(0, 1.25, 0.6), PAPER2).add(cab, at(0, 0.98, -1.65), PAPER);
      for (const [x, z] of [[-0.95, -1.4], [0.95, -1.4], [-0.95, 1.4], [0.95, 1.4]]) fill.add(wheel, at(x, 0.4, z, 0, 0, Math.PI / 2), INK);
      const ink = batch().add(edges(body), at(0, 1.25, 0.6)).add(edges(cab), at(0, 0.98, -1.65));
      const paint = copies(fill.geometry(), shadeMat, 5), lines = copies(ink.geometry(), lineMat, 5, true, paint.instanceMatrix);
      const stripe = copies(batch().add(box(1.96, 0.34, 3.34), at(0, 1.25, 0.6)).geometry(), accentMat, 5), beacon = copies(batch().add(box(0.9, 0.22, 0.3), at(0, 2.22, -0.7)).geometry(), accentMat, 5);
      const all = [paint, lines, stripe, beacon];
      all.forEach((o) => { o.visible = false; });
      return { paint, stripe, beacon, show(on) { if (paint.visible !== on) all.forEach((o) => { o.visible = on; }); } };
    })();
    const vans = [1, 2, 3, 7, 8].map((ti, i) => {
      const t = turbines[ti], g = new THREE.Object3D();
      g.visible = false;
      const row = t.z - 7, pts = [V(4, 0, 9), V(4, 0, 0), V(4, 0, row), V(t.x, 0, row), V(t.x, 0, t.z - 3.2)];
      const at = [0]; for (let k = 1; k < pts.length; k++) at.push(at[k - 1] + pts[k].distanceTo(pts[k - 1]));
      t.go = 0;
      return { g, t, pts, at, len: at[at.length - 1], delay: 0.35 + i * 0.75 };
    });
    const ROLL = Math.max(...vans.map((v) => v.delay + v.len / 19)) + 0.8;
    const roadAt = (v, d, p) => { let k = 1; while (k < v.at.length - 1 && d > v.at[k]) k++; return p.copy(v.pts[k - 1]).lerp(v.pts[k], clamp((d - v.at[k - 1]) / Math.max(0.001, v.at[k] - v.at[k - 1]), 0, 1)); };
    function stepVans(now, e) {
      const out = clamp((e - 0.28) / 0.7, 0, 1) * ROLL;   /* seconds of driving, wound on by the scroll */
      fleet.show(out > 0);
      vans.forEach((v, i) => {
        v.t.go = sm(0, 0.8, out - v.delay - v.len / 19);
        if (out <= 0) return;
        if (out < v.delay) { fleet.paint.setMatrixAt(i, NONE); fleet.stripe.setMatrixAt(i, NONE); fleet.beacon.setMatrixAt(i, NONE); return; }
        const d = Math.min((out - v.delay) * 19, v.len);
        roadAt(v, d, v.g.position); roadAt(v, Math.max(0, d - 1.6), tmpP); roadAt(v, Math.min(v.len, d + 1.6), tmpL);
        v.g.rotation.y = Math.atan2(tmpP.x - tmpL.x, tmpP.z - tmpL.z);
        v.g.updateMatrix();
        fleet.paint.setMatrixAt(i, v.g.matrix); fleet.stripe.setMatrixAt(i, v.g.matrix);
        fleet.beacon.setMatrixAt(i, d >= v.len || reduceMotion || Math.floor(now / 200) % 2 === 0 ? v.g.matrix : NONE);
      });
      if (out > 0) for (const o of [fleet.paint, fleet.stripe, fleet.beacon]) o.instanceMatrix.needsUpdate = true;
    }

    await breathe();
    /* ---------- camera shots ---------- */
    T04.rotor.rotation.z = PARK; scene.updateMatrixWorld(true);
    const MON_MID = screen.getWorldPosition(new THREE.Vector3());
    /* establishing: low and close, the cabin and the operator fill the right half, the farm on the horizon */
    const S0 = { pos: V(CAB.x - 3.4, 1.6, CAB.z + 10.8), look: V(CAB.x + 1.8, 3.2, CAB.z - 30), fov: 40 };
    /* the window: high over the cabin, the first rows of the farm in the strip above the desk */
    const SW = { pos: V(19, 24, 24), fov: 40 };
    /* end: back over the cabin, operator on his feet, the road and the farm behind him */
    const S3 = { pos: V(CAB.x - 8, 6.4, CAB.z + 20), look: V(CAB.x + 17, 7, CAB.z - 70), fov: 42 };
    const nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.quaternion);
    const FACE = MON_MID.clone().addScaledVector(nrm, 1.25);
    const pushCam = new THREE.CatmullRomCurve3([S0.pos.clone(), S0.pos.clone().lerp(FACE, 0.6).add(V(0, 0.1, 0)), FACE.clone(), V(CAB.x + 4, 8, CAB.z + 9), SW.pos.clone()], false, "centripetal");
    /* an upright screen gets its own two framings: closer in, the operator and the monitor side by side in the lower third */
    const FRAMED = { wide: [S0, S3].map((s) => ({ pos: s.pos.clone(), look: s.look.clone(), fov: s.fov })), tall: [
      { pos: V(CAB.x - 1.2, 1.7, CAB.z + 11), look: V(CAB.x + 5.4, 6.5, CAB.z - 23.4), fov: 50 },
      { pos: V(CAB.x - 3, 3.4, CAB.z + 15), look: V(CAB.x + 10.2, 9.8, CAB.z - 35.4), fov: 50 }
    ] };
    function setShots() {
      const f = window.innerWidth / window.innerHeight < 0.85 ? FRAMED.tall : FRAMED.wide;
      [S0, S3].forEach((s, i) => { s.pos.copy(f[i].pos); s.look.copy(f[i].look); s.fov = f[i].fov; });
      pushCam.points[0].copy(S0.pos); pushCam.points[1].copy(S0.pos).lerp(FACE, 0.6).y += 0.1;
    }
    setShots();
    const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3(), winLook = new THREE.Vector3(), dronePos = new THREE.Vector3();

    /* same test as the desk: an upright sheet stacks its photos in a list */
    const upright = () => W / H <= 0.9 || (W < 720 && H >= 420);
    /* a phone on its side: no room for the window, so the desk takes everything under the caption */
    const squat = () => H < 420 && !upright();
    /* sideways nudge of the opening shot, as a share of the width: a squarer sheet needs the cabin pulled left */
    const nudge = (asp) => 0.06 - 0.16 * sm(0, 1, (1.55 - asp) / 0.45);
    const deskTop = (wall) => {
      if (squat()) return Math.round(titleH + 36);
      const phone = upright(), hd = headOn ? titleH : 60;
      /* a wide desk needs only as much height as its five photos: the rest goes to the window */
      const need = Math.min((W - gutter * 2 - 4 * clamp(W * 0.014, 10, 20)) / 5, 300) + 264;
      const a = phone ? Math.max(hd + 92, H * 0.25) : Math.max(hd + 88, H * 0.31, Math.min(H - need, H * 0.44)), b = phone ? Math.max(hd + 74, H * 0.18) : Math.max(hd + (H < 600 ? 48 : 70), H * 0.215);
      return Math.round(wall ? b : a);
    };
    let textEdge = 0, titleH = 60, gutter = 28, headOn = true, tops = [200, 200];
    /* the tray's place on the desk: read when the page is laid out, never while it scrolls */
    const readInbox = () => { inboxAt.left = desk.inbox.offsetLeft + 20; inboxAt.top = desk.inbox.offsetTop + 20; };
    function resize() {
      cw = ch = 0; setShots();
      if (box) return;
      const r = stage.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      camera.aspect = W / H;
      link.setAttribute("viewBox", `0 0 ${W} ${H}`);
      section.classList.toggle("td-squat", squat());   /* before measuring: it changes the title's size */
      const h3 = headEl.querySelector("h3").getBoundingClientRect(); titleH = Math.max(40, h3.bottom - r.top); textEdge = Math.max(h3.right - r.left, gutter + 420) + 16;
      gutter = parseFloat(getComputedStyle(headEl).paddingLeft) || 28;
      stage.style.setProperty("--head", `${Math.round(headEl.getBoundingClientRect().height)}px`);
      stage.style.setProperty("--title", `${Math.round(titleH)}px`);
      section.classList.toggle("td-short", H < 600);
      headOn = headEl.offsetHeight > 0; tops = [deskTop(0), deskTop(1)];
      desk.layout(W, H, tops, gutter); readInbox();
    }
    window.addEventListener("resize", resize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);

    /* ---------- the preview behind the home index: the camera hangs off T-04's rotor while the drone reads it ----------
       The rotor turns a blade into place, the drone sweeps it, stops on the damage and the model's call comes up with the
       photo it was made from. Every call is a real one, on a test photo. Behind it more drones work the farm.
       Opening the project flies the camera down to the cabin where the page starts, and the drone back to its round. */
    const show = pv && (() => {
      const CYCLE = 5.6, IDS = [4, 3, 10, 754];
      const drones = [];
      const fMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false });
      [[8, 14, 9], [2, 7, 1], [10, 15, 21], [16, 5, 11]].forEach((route, i) => {
        const g = new THREE.Object3D(); g.scale.setScalar(2.5);
        drones.push({ g, route, t: i * 1.7, at: 0, from: HOVER(turbines[route[0]]), pos: new THREE.Vector3() });
      });
      const fansGeo = new THREE.BufferGeometry(); fansGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(36), 3).setUsage(THREE.DynamicDrawUsage));
      const fans = new THREE.Mesh(fansGeo, fMat); fans.frustumCulled = false; scene.add(fans);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.12, 48), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, side: THREE.DoubleSide, depthTest: false }));
      ring.renderOrder = 5; scene.add(ring);
      const card = pv.tag("tb-card", '<img alt=""><b></b><i></i><em></em>'), img = card.querySelector("img"), what = card.querySelector("b"), pips = card.querySelector("i"), crew = card.querySelector("em");
      const lead = document.createElement("i"); lead.className = "pv-lead"; pv.layer().appendChild(lead);
      IDS.forEach((id) => { new Image().src = `assets/media/turbine/tb-${id}.jpg`; });
      let n = -1, cardW = 0, cardH = 0, seen = 0, rot = 0, from = 0, spot = 7.5;
      const wp = new THREE.Vector3(), wq = new THREE.Vector3(), up = new THREE.Vector3();
      const settle = (u) => 1 - Math.exp(-5.2 * u) * Math.cos(7.5 * u);   /* swings a little past and comes back */
      function call(k) {
        const r = recs.find((q) => q.id === IDS[k % IDS.length]);
        if (!r) return false;
        img.src = `assets/media/turbine/tb-${r.id}.jpg`;
        const lv = r.ps, low = r.c < LOW_CONF;
        what.textContent = `${pretty(r.p)} ${Math.round(r.c * 100)}%`;
        pips.style.setProperty("--n", lv); pips.dataset.l = `L${lv}`;
        crew.textContent = low ? "→ human inspector" : `→ ${CREW_NAME[CREW_OF[r.p]].toLowerCase()} crew`;
        return true;
      }
      /* returns the drone's place and drives rotor, laser and card */
      function step(now, dt, k) {
        const t = pv.reduce ? 3.4 : pv.t + 0.9, c = Math.floor(t / CYCLE), u = t - c * CYCLE;
        if (c !== n) { n = c; from = c; spot = [7.5, 9.3, 5.4, 8.1][c % 4]; card.dataset.ok = call(c) ? 1 : 0; cardW = 0; }
        if (!cardW || seen !== box.vw) { seen = box.vw; cardW = card.offsetWidth; cardH = card.offsetHeight; }
        rot = k < 1 ? rot + (Math.round(rot / 2.0944) * 2.0944 - rot) * (1 - Math.exp(-dt * 4)) : -((from - 1) + settle(clamp(u / 1.5, 0, 1.6))) * 2.0944;
        T04.rotor.rotation.z = PARK + rot;
        const b = T04.blades[(((1 + from) % 3) + 3) % 3];
        const sweep = sm(1.15, 2.5, u), lock = sm(2.5, 2.85, u), out = 1 - sm(CYCLE - 0.5, CYCLE - 0.15, u);
        const r = (2 + sweep * (BLADE - 2.6)) * (1 - lock) + spot * lock;
        b.localToWorld(wp.set(0.12, r, 0.2));
        const lit = sm(1.05, 1.25, u) * (1 - sm(3.5, 3.9, u)) * sm(0.92, 1, k);
        laser(b, r, lit);
        const hit = lock * out * sm(0.9, 1, k);
        ring.visible = hit > 0.01;
        ring.position.copy(b.localToWorld(wq.set(0.12, spot, 0.2))); ring.quaternion.copy(camera.quaternion);
        ring.scale.setScalar(1 + (1 - lock) * 2.2 + Math.sin(now * 0.006) * 0.05); ring.material.opacity = hit;
        const s = project(wq, true), phone = box.vw < 820 || box.vh > box.vw * 1.15, on = hit * (card.dataset.ok === "1" ? sm(2.9, 3.15, u) : 0);
        const cx = phone ? box.vw - cardW - 14 : Math.min(box.vw - cardW - 84, s.x + 90), cy = phone ? 68 : clamp(s.y + 46, 90, box.vh - cardH - 110);
        card.style.opacity = on.toFixed(3); card.style.transform = `translate3d(${cx.toFixed(1)}px, ${(cy + (1 - on) * 18).toFixed(1)}px, 0) scale(${(0.92 + 0.08 * on).toFixed(3)})`;
        const lx = cx - s.x, ly = cy + 16 - s.y;
        lead.style.opacity = on.toFixed(3); lead.style.width = Math.hypot(lx, ly).toFixed(1) + "px"; lead.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) rotate(${Math.atan2(ly, lx).toFixed(4)}rad)`;
        /* the drone keeps its distance from the blade and eyes the same spot */
        up.copy(wp).add(tmpL.set(3.6, 2.3, 5.4)); up.x += Math.sin(now * 0.0011) * 0.25; up.y += Math.sin(now * 0.0017) * 0.22;
        return up;
      }
      function farm(now, dt, k) {
        const on = k > 0.25, f = fansGeo.attributes.position;
        fMat.opacity = 0.26 * sm(0.5, 1, k); fans.visible = on; f.array.fill(0);
        if (on) drones.forEach((d, i) => {
          d.t += dt;
          const LEG = 6.4;
          if (d.t > LEG) { d.t -= LEG; d.at = (d.at + 1) % d.route.length; }
          const A = turbines[d.route[d.at]], B = turbines[d.route[(d.at + 1) % d.route.length]], go = ease(clamp((d.t - 3.4) / 3, 0, 1));
          d.pos.copy(HOVER(A)).lerp(tmpL.copy(HOVER(B)), go); d.pos.y += Math.sin(Math.PI * go) * 9 + Math.sin(now * 0.0018 + d.route[0]) * 0.5;
          d.g.position.copy(d.pos); d.g.lookAt(go > 0 && go < 1 ? tmpL.set(B.x, d.pos.y, B.z) : tmpL.set(A.x, d.pos.y, A.z));
          drone.put(i + 1, d.g, now * 0.02);
          if (d.t > 0.3 && d.t < 3.1) { const r = 2 + ((d.t - 0.3) / 2.8) * 10, bl = A.blades[0]; bl.localToWorld(tmpA.set(-1, r, 0.2)); bl.localToWorld(tmpB.set(1, r, 0.2)); f.array.set([d.pos.x, d.pos.y - 0.3, d.pos.z, tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z], i * 9); }
        });
        f.needsUpdate = true;
        if (k < 0.02) { ring.visible = false; card.style.opacity = lead.style.opacity = "0"; }
      }

      /* the crane down: past the tower, over the trees, and in on the operator */
      const A0 = V(T04.x + 15, TOWER - 11, T04.z + 25);
      const down = new THREE.CatmullRomCurve3([A0.clone(), V(CAB.x + 33, 19, CAB.z - 20), V(CAB.x + 7, 7.5, CAB.z + 9), S0.pos.clone()], false, "centripetal");
      const LOOK = V(T04.x + 2.5, TOWER - 1.5, T04.z);
      function shoot(k, pos, look) {
        const t = pv.t, arrive = Math.pow(1 - clamp(t / 2.6, 0, 1), 3), sway = Math.sin(t * 0.21) * 3.2 + pv.mx * 1.6;
        down.points[3].copy(S0.pos); pos.copy(down.getPoint(1 - k));
        const w = k * k * k; pos.x += (sway + arrive * 9) * w; pos.y += (Math.sin(t * 0.17) * 1.5 - pv.my * 0.9 - arrive * 7) * w; pos.z += arrive * 12 * w;
        const e = 1 - k; look.copy(LOOK).lerp(S0.look, sm(0.05, 0.95, e)); look.lerp(dronePos, 0.2 * Math.sin(Math.PI * e));
        return 47 + (S0.fov - 47) * e;
      }
      return { step, farm, shoot };
    })();
    resize();

    let endState = false, deskAsleep = null, deskOn = null;
    const leadEl = headEl.querySelector(".sheet-lead"), tagEl = headEl.querySelector(".tag"), titleEls = [headEl.querySelector(".dwg"), headEl.querySelector("h3")], annotIn = annot.querySelector("span");
    /* words: a block holds around its own chapter, is gone before the half way mark, and drifts with the scroll */
    const DRIFT = 26, near = (i) => (i ? 1 - sm(0.36, 0.495, Math.abs(q - i)) : 1 - sm(0.15, 0.25, q));   /* the first words clear before the dark window is behind them */
    const block = (el, i) => { fade(el, near(i)); put(el, "transform", `translate3d(0, ${((i - q) * DRIFT).toFixed(1)}px, 0)`); };
    function frame(now, dt) {
      q = pv && pv.k > 0 ? 0 : window.__chapters.q(section);
      const a = clamp(q, 0, 1), w = sm(0.05, 0.6, q - 2), e = clamp(q - 3, 0, 1);

      /* turbines turn; the damaged ones stand still until a crew has been */
      turbines.forEach((t) => {
        if (!reduceMotion) t.angle += t.speed * (t.go ?? 1) * dt;   /* go: a damaged one turns once its crew is there */
        if (t !== T04 || !pv || pv.k === 0) t.rotor.rotation.z = t.angle;
      });

      /* the drone: on its round, or posing for the home page */
      stepScout(now, dt);
      let scale = mix(2.6, 4.2, sm(0, 1, a) * (1 - e));
      dronePos.copy(scout.pos);
      if (box) {
        const at = show.step(now, dt, pv.k), k = sm(0.15, 1, pv.k);
        show.farm(now, dt, pv.k);
        dronePos.lerp(at, k); dronePos.y += Math.sin(Math.PI * k) * 6; scale = mix(scale, 1.15, k);
      } else if (show) show.farm(now, dt, 0);
      drone.g.position.copy(dronePos); drone.g.scale.setScalar(scale);
      const tt = scout.turbine;
      if (box && pv.k > 0.6) drone.g.lookAt(tmpL.set(T04.x, dronePos.y, T04.z)); else drone.g.lookAt(tmpL.set(tt.x, dronePos.y, tt.z));
      if (!(box && pv.k > 0.05)) laser(scout.blade || crackB, scout.r, scout.scanning ? 1 : 0);
      flash = Math.max(0, flash - dt * 5); drone.put(0, drone.g, reduceMotion ? 0 : now * 0.04, 1 + flash * 2.2);
      drone.flush(box && pv.k > 0.25 ? 5 : 1);
      placeRotors();
      crackB.updateWorldMatrix(true, false); crack.matrix.copy(crackB.matrixWorld); crack.matrixWorldNeedsUpdate = true;

      /* the operator: head in his hands, then on his feet and cheering once the crews are out */
      let hop = 0;
      if (e > 0.6) {
        hop = Math.abs(Math.sin(Math.PI * 2 * clamp((e - 0.66) / 0.24, 0, 1))) * 0.42;
        if (e < 0.9) man.pose(man.STAND, man.CHEER, sm(0.6, 0.7, e), 0); else man.pose(man.CHEER, man.HIPS, sm(0.9, 1, e), 0);
      } else if (e > 0) man.pose(man.WATCH, man.STAND, sm(0.25, 0.6, e), 0);
      else man.pose(man.SULK, man.WATCH, sm(0, 0.4, a), 0);
      man.g.position.y = hop;
      stepVans(now, e);

      /* camera: establishing → into the monitor → up to the window over the farm → back down to the cabin */
      const cp = a, cu = cp < 0.5 ? 0.5 * Math.sin(Math.PI * cp) : cp;
      const horizon = mix(tops[0] / H - (upright() ? 0.07 : 0.075), tops[1] / H - 0.05, w), dip = (0.5 - horizon) * 2 * Math.tan((SW.fov * Math.PI) / 360);
      winLook.set(SW.pos.x + 4, SW.pos.y - dip * 124, SW.pos.z - 124);
      camPos.copy(a > 0 ? pushCam.getPoint(cu) : S0.pos);
      camLook.copy(S0.look).lerp(MON_MID, sm(0.05, 0.42, cp)).lerp(winLook, sm(0.5, 0.95, cp));
      let fov = mix(S0.fov, SW.fov, sm(0, 1, a));
      if (e > 0) {
        tmpP.copy(SW.pos).lerp(S3.pos, e); tmpP.y += Math.sin(Math.PI * e) * 3;
        camPos.lerp(tmpP, 1); camLook.lerp(S3.look, e); fov = mix(SW.fov, S3.fov, e);
      }
      if (box) fov = show.shoot(pv.k, camPos, camLook);
      camera.position.copy(camPos); camera.lookAt(camLook); camera.fov = fov;
      const narrow = upright(), shift = W * (narrow ? 0 : nudge(W / H) * (1 - a) + e * 0.2);
      if (box) pv.lens(camera, box, box.w * (box.w / box.h > 0.9 ? mix(nudge(box.w / box.h), 0.13, pv.k) : 0.13 * pv.k)); else camera.setViewOffset(W, H, -shift, squat() ? H * 0.17 * e : 0, W, H);   /* on its side, a phone has the chapter bar where the cabin stands */
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();

      /* the desk grows out of the monitor's screen, and drops away at the end */
      const g = sm(0.36, 0.7, a), drop = sm(0.06, 0.64, e), wantTop = mix(tops[0], tops[1], w);
      const dh = H - tops[1];
      const on = g > 0 && drop < 1;
      if (on !== deskOn) { deskOn = on; deskEl.style.visibility = on ? "visible" : "hidden"; }
      if (on) {
        const m = project(MON_MID), px = (H / (2 * Math.tan((fov * Math.PI) / 360))) / Math.max(0.6, camPos.distanceTo(MON_MID)), sw = Math.min(W, px * 0.8);
        const s = mix(sw / W, 1, g), x = mix(m.x - sw / 2, 0, g), y = mix(m.y - (px * 0.46) / 2, wantTop, g) + drop * (dh + 40);
        deskEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(4)}, ${mix((px * 0.46) / Math.max(1, dh), 1, g).toFixed(4)})`;
        deskEl.style.opacity = sm(0, 0.12, g).toFixed(3);
      }
      desk.update(q, dt, !desk.inspecting);
      const asleep = !(a > 0.9 && e < 0.1); if (asleep !== deskAsleep) deskEl.inert = deskAsleep = asleep;
      inboxAt.x = inboxAt.left; inboxAt.y = wantTop + inboxAt.top;
      aim(a); stepFlights(dt, a, e);

      const yay = sm(0.62, 0.74, e);
      fade(annot, yay);
      if (yay > 0) { put(annotIn, "transform", `rotate(${(-12 + 8 * yay).toFixed(1)}deg) scale(${(0.4 + 0.6 * yay).toFixed(3)})`); place(annot, man.head.getWorldPosition(tmpP).add(tmpL.set(0, 0.28, 0)), 0, 0, "-50%", "-100%"); }

      caps.forEach((el, i) => block(el, i));
      fade(copyEl, near(4)); fade(leadEl, near(0)); put(leadEl, "transform", `translate3d(0, ${(-q * DRIFT).toFixed(1)}px, 0)`);
      /* the cabin's dark window passes right behind the title on the way in, so the title steps aside for it */
      const clear = Math.max(1 - sm(0.15, 0.25, q), sm(0.57, 0.66, q)).toFixed(3);
      for (const el of titleEls) put(el, "opacity", clear);
      put(tagEl, "opacity", Math.max(1 - sm(0.15, 0.25, q), near(4)).toFixed(3));
      if (q > 3.5 !== endState) { endState = q > 3.5; section.classList.toggle("tb-end", endState); copyEl.inert = !endState; }

      const vw = box ? cw : W, vh = box ? ch : H;
      window.__gfx.fit(renderer, vw, vh);
      /* once the desk is up it hides everything below its top edge, so only the strip above it is drawn */
      const strip = !box && g === 1 && drop === 0;
      if (strip) renderer.setScissor(0, vh - wantTop - 4, vw, wantTop + 4);
      renderer.setScissorTest(strip);
      renderer.render(scene, camera);
    }
    copyEl.inert = true;

    /* ---------- loop ---------- */
    let visible = false, warm = false, raf = 0, last = 0;
    const start = () => { if (visible && warm && !raf) { last = 0; resize(); raf = requestAnimationFrame(loop); } };
    function loop(now) {
      raf = 0;
      if (!visible) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      if (pv) {
        if (!pv.tick(now)) { raf = requestAnimationFrame(loop); return; }
        const was = box;
        box = pv.k > 0 ? pv.box(stage) : null;
        if (box) {
          pv.take(canvas, box);
          cw = box.vw; ch = box.vh;
        } else if (was) { pv.give(canvas); T04.rotor.rotation.z = PARK; T04.angle = PARK; resize(); }
      }
      frame(now, dt);
      if (pv) pv.ready();
      raf = requestAnimationFrame(loop);
    }
    new IntersectionObserver((en) => {
      visible = en.at(-1).isIntersecting;
      start();
    }, { rootMargin: "100px" }).observe(section);
    /* shaders compile in the background; the first frame waits for them instead of the page waiting for the first frame */
    await breathe();
    /* the drawing buffer is made here too, so the first frame has nothing left to allocate */
    if (pv) window.__gfx.fit(renderer, document.documentElement.clientWidth, window.innerHeight); else window.__gfx.fit(renderer, W, H);
    await breathe();
    await renderer.compileAsync(scene, camera).catch(() => {});
    warm = true; start();
    begin(await loading);
  }
}
