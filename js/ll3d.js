import * as THREE from "three";
import "./ink.js?v=2612261155";

/* DWG 001: LectureLens, followed through one deck.
   0 a crowd of students, and one of them holding one lecture · 1 the deck opens and every slide gives up its topic ·
   2 the slides lie down as a study map you can tick off · 3 a classmate brings a copy, and you try to fool the cache ·
   4 the crowd comes back and shares the one map.
   The scroll position (js/chapters.js) says exactly how far between two of them the drawing is, forwards or backwards.
   Only the crowd, the class ranking and answers to the page's own controls run on a clock.
   Behind the home index the same scene plays the crowd shot (js/pv.js), so opening the page is one camera move. */
{
  const section = document.getElementById("lecturelens"), canvas = document.getElementById("llWorld");
  if (section && canvas) {
    const $ = (id) => document.getElementById(id);
    const stage = $("llStage"), panels = [...section.querySelectorAll(".lx-panel")];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lite = window.matchMedia("(pointer: coarse)").matches;
    const pv = window.__pv || null;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const mixN = (a, b, k) => a + (b - a) * k;

    /* ---------- the lecture ----------
       topic, the heading on the slide (as unhelpful as real ones), what the slide says, parent topic */
    const DECK = [
      ["Convolutional Neural Networks", "", [], -1],
      ["Convolution Layers", "Motivation", ["Look at small patches,", "not the whole image"], 0],
      ["Filters and Kernels", "How it works", ["A small grid of weights,", "slid over the image"], 1],
      ["Stride and Padding", "How it works (contd.)", ["How far it jumps, and what", "happens at the edge"], 1],
      ["Feature Maps", "Output", ["One per filter, bright where", "the pattern was found"], 1],
      ["Going Deeper", "Part 2", ["Edges, then textures,", "then parts"], 0],
      ["Max Pooling", "Making it smaller", ["Keep the strongest value", "in each window"], 5],
      ["Receptive Field", "What does it see?", ["How much of the image", "reaches one neuron"], 5],
      ["Residual Connections", "Fix for deep nets", ["Add the input back,", "so gradients survive"], 5],
      ["Using the Network", "Part 3", ["Borrow it, focus it,", "question it"], 0],
      ["Transfer Learning", "Small dataset?", ["Start from ImageNet,", "retrain the last layers"], 9],
      ["Channel Attention", "Which maps matter?", ["Turn those up,", "turn the rest down"], 9],
      ["Grad-CAM Heatmaps", "Why that answer?", ["Paint the gradients", "back on the photo"], 9]
    ].map(([name, title, lines, parent], i) => ({ name, title, lines, parent, i, kids: [], done: false }));
    DECK.forEach((d) => { if (d.parent >= 0) DECK[d.parent].kids.push(d.i); });
    const N = DECK.length, leaves = DECK.filter((d) => !d.kids.length);

    /* cosine similarity to the full deck, measured with all-MiniLM-L6-v2, the model the app uses */
    const COPIES = [
      { cos: 1.0, n: 13, note: "Same words in a new file. A byte hash would have missed it.", kind: "same" },
      { cos: 0.998, n: 13, note: "One wrong letter barely moves the meaning.", kind: "typo" },
      { cos: 0.89, n: 9, note: "Four slides short and still close enough to share the map.", kind: "cut" },
      { cos: 0.787, n: 5, note: "The answer already exists, but the cache can't see it. This is the case I left unsolved.", kind: "part" },
      { cos: 0.685, n: 13, note: "Every sentence rewritten. It fools the cache, and costs a second call.", kind: "words" },
      { cos: 0.489, n: 8, note: "Same course, different topic. It should get its own map, and it does.", kind: "next" }
    ];
    const BAR = 0.85;

    /* ---------- renderer ---------- */
    const PAPER = "#ebe8de", INKC = "#17160f";
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d4c4, 2.1));
    const sun = new THREE.DirectionalLight(0xffffff, 0.95); sun.position.set(-14, 30, 20); scene.add(sun);
    const INK = new THREE.Color(INKC);
    const lineMat = new THREE.LineBasicMaterial({ color: INK }), inkMat = new THREE.MeshLambertMaterial({ color: INK }), inkFlat = new THREE.MeshBasicMaterial({ color: INK });
    const WHITE = new THREE.Color("#fffdf6"), HOT = new THREE.Color("#ff5a2e"), WARM = new THREE.Color("#ffc9b5"), BLUE = new THREE.Color("#5c8cff"), SETTLED = new THREE.Color("#c3d2ff"), READ = new THREE.Color("#d9d3bf"), DONE = new THREE.Color("#b9b4a4");
    const shadeTex = (() => { const k = document.createElement("canvas"); k.width = k.height = 64; const s = k.getContext("2d"), gr = s.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, "rgba(23,22,15,.34)"); gr.addColorStop(1, "rgba(23,22,15,0)"); s.fillStyle = gr; s.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(k); })();
    const shadeMat = new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false });
    const pawnGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.55, 14); pawnGeo.translate(0, 0.28, 0);
    const headGeo = new THREE.SphereGeometry(0.27, 14, 10);

    /* ---------- the camera's fixed directions: right, up and toward the lens, plus "up the screen" along the floor ---------- */
    const TH0 = 0.9, PH0 = Math.PI / 4;
    const R = new THREE.Vector3(Math.cos(PH0), 0, -Math.sin(PH0)), T = new THREE.Vector3(Math.sin(TH0) * Math.sin(PH0), Math.cos(TH0), Math.sin(TH0) * Math.cos(PH0));
    const U = new THREE.Vector3().crossVectors(T, R), F = new THREE.Vector3(-Math.sin(PH0), 0, -Math.cos(PH0));
    const faceQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(R, U, T));
    const at = (o, a, b, d = 0) => o.clone().addScaledVector(R, a).addScaledVector(U, b).addScaledVector(T, d);
    const onFloor = (o, a, b, y = 0) => { const p = o.clone().addScaledVector(R, a).addScaledVector(F, b / Math.cos(TH0)); p.y = y; return p; };

    /* ---------- springs ---------- */
    let energy = 0;   /* how much is still moving; a still picture isn't drawn again */
    const spring = (v, w = 9, z = 0.72) => ({ v, x: v, d: 0, w, z });
    const tick = (s, dt) => {
      if (reduce) { s.x = s.v; s.d = 0; return s.x; }
      for (let h = dt; h > 0; h -= 1 / 120) { const e = Math.min(h, 1 / 120); s.d += (s.w * s.w * (s.v - s.x) - 2 * s.z * s.w * s.d) * e; s.x += s.d * e; }
      energy += Math.abs(s.d) + Math.abs(s.v - s.x);
      return s.x;
    };

    /* setup runs in short pieces, so a page warming up behind the index never holds up the scroll */
    const rest = () => new Promise((f) => setTimeout(f));

    /* ---------- slide drawings ---------- */
    const SW = 1.7, SH = 1.275, TW = 512, THH = 384;
    const atlas = document.createElement("canvas"); atlas.width = TW * 4; atlas.height = THH * 4;
    const ax = atlas.getContext("2d");
    const type = (c, w, s, f = "Archivo") => { c.font = `${w} ${s}px ${f}, "Arial Narrow", sans-serif`; };
    function doodle(c, i) {
      c.save(); c.lineWidth = 6; c.lineCap = c.lineJoin = "round"; c.strokeStyle = c.fillStyle = INKC; c.beginPath();
      const g = (x, y, n, s, on) => { for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) { if (on(k, r)) c.fillRect(x + k * s, y + r * s, s, s); c.strokeRect(x + k * s, y + r * s, s, s); } };
      c.lineWidth = 3;
      if (i === 1) { g(40, 226, 5, 24, () => 0); c.fillStyle = "#ff5a2e"; c.fillRect(64, 250, 72, 72); g(40, 226, 5, 24, () => 0); c.lineWidth = 5; c.moveTo(180, 286); c.lineTo(262, 286); c.moveTo(244, 270); c.lineTo(262, 286); c.lineTo(244, 302); c.stroke(); c.lineWidth = 3; g(296, 250, 3, 24, (k, r) => k === 1 && r === 1); }
      if (i === 2) { const v = ["1", "0", "-1", "2", "0", "-2", "1", "0", "-1"]; g(40, 220, 3, 44, () => 0); type(c, 600, 26, "IBM Plex Mono"); c.textAlign = "center"; v.forEach((t, k) => c.fillText(t, 62 + (k % 3) * 44, 251 + Math.floor(k / 3) * 44)); c.lineWidth = 5; c.moveTo(210, 340); c.lineTo(290, 230); c.stroke(); c.fillStyle = "rgba(23,22,15,.18)"; c.fillRect(320, 220, 66, 132); c.fillStyle = INKC; c.fillRect(386, 220, 66, 132); }
      if (i === 3) { for (let k = 0; k < 9; k++) c.strokeRect(40 + k * 34, 250, 34, 34); c.lineWidth = 6; c.strokeStyle = "#ff5a2e"; [0, 2, 4].forEach((k) => c.strokeRect(40 + k * 34, 238 + k * 6, 102, 58)); }
      if (i === 4) { for (let k = 0; k < 4; k++) { c.fillStyle = "#fffdf6"; c.fillRect(50 + k * 74, 218 + k * 14, 112, 90); c.strokeRect(50 + k * 74, 218 + k * 14, 112, 90); c.fillStyle = INKC; for (let q = 0; q < 4; q++) c.fillRect(64 + k * 74 + ((q * 37 + k * 19) % 80), 232 + k * 14 + ((q * 23 + k * 31) % 58), 14, 14); } }
      if (i === 5) { c.lineWidth = 6; for (let k = 0; k < 4; k++) { const h = 128 - k * 26; c.strokeRect(52 + k * 98, 286 - h / 2, 40 + k * 8, h); } }
      if (i === 6) { g(40, 222, 4, 32, (k, r) => [[1, 0], [2, 1], [0, 3], [3, 2]].some((q) => q[0] === k && q[1] === r)); c.lineWidth = 5; c.moveTo(196, 286); c.lineTo(262, 286); c.moveTo(246, 270); c.lineTo(262, 286); c.lineTo(246, 302); c.stroke(); g(296, 250, 2, 38, () => 1); }
      if (i === 7) { c.lineWidth = 5; c.moveTo(256, 214); c.lineTo(70, 350); c.moveTo(256, 214); c.lineTo(442, 350); c.moveTo(163, 282); c.lineTo(349, 282); c.moveTo(70, 350); c.lineTo(442, 350); c.stroke(); c.beginPath(); c.arc(256, 214, 13, 0, 7); c.fillStyle = "#ff5a2e"; c.fill(); }
      if (i === 8) { c.lineWidth = 5; c.strokeRect(120, 262, 96, 56); c.strokeRect(262, 262, 96, 56); c.moveTo(40, 290); c.lineTo(120, 290); c.moveTo(216, 290); c.lineTo(262, 290); c.moveTo(358, 290); c.lineTo(460, 290); c.stroke(); c.beginPath(); c.strokeStyle = "#ff5a2e"; c.moveTo(80, 290); c.bezierCurveTo(90, 190, 390, 190, 402, 284); c.stroke(); }
      if (i === 9) { c.lineWidth = 6; c.arc(200, 278, 50, 0, 7); c.moveTo(236, 314); c.lineTo(280, 352); c.stroke(); type(c, 800, 74); c.fillText("?", 330, 312); }
      if (i === 10) { for (let k = 0; k < 6; k++) { c.fillStyle = k > 3 ? "#ff5a2e" : INKC; c.fillRect(48 + k * 68, 230, 44, 112); } }
      if (i === 11) { [40, 98, 26, 120, 56, 84].forEach((h, k) => { c.fillStyle = h > 80 ? "#ff5a2e" : INKC; c.fillRect(52 + k * 64, 346 - h, 40, h); }); }
      if (i === 12) { const gr = c.createRadialGradient(290, 280, 6, 290, 280, 96); gr.addColorStop(0, "#ff4a1c"); gr.addColorStop(0.5, "rgba(255,150,60,.75)"); gr.addColorStop(1, "rgba(255,200,120,0)"); c.strokeRect(60, 216, 380, 132); c.beginPath(); c.moveTo(80, 336); c.lineTo(290, 228); c.lineTo(420, 336); c.lineWidth = 6; c.stroke(); c.fillStyle = gr; c.fillRect(62, 218, 376, 128); }
      c.restore();
    }
    /* the mark on the crowd's copies of this deck (mark 4 below), so the hero's cover is one of theirs */
    function coverMark(c, x, y, s) { c.save(); c.translate(x, y); c.scale(s, s); c.lineWidth = 9; c.lineCap = "round"; c.strokeStyle = INKC; c.beginPath(); c.rect(18, 46, 32, 22); c.rect(78, 46, 32, 22); c.rect(48, 88, 32, 22); c.moveTo(34, 68); c.lineTo(58, 88); c.moveTo(94, 68); c.lineTo(70, 88); c.stroke(); c.restore(); }
    function fitText(c, t, w, size, wt, f) { do { type(c, wt, size, f); size -= 1; } while (c.measureText(t).width > w && size > 12); }
    function slide(c, title, lines, n, opt = {}) {
      c.fillStyle = "#fff"; c.fillRect(0, 0, TW, THH); c.fillStyle = INKC; c.textAlign = "left"; c.textBaseline = "alphabetic";
      fitText(c, title, 432, 46, 800, opt.font); c.fillText(title, 40, 76);
      c.fillRect(40, 94, 60, 6);
      type(c, 500, 29, opt.font); lines.forEach((l, k) => c.fillText(l, 40, 146 + k * 38));
      type(c, 600, 18, "IBM Plex Mono"); c.textAlign = "right"; c.fillStyle = "#6b6858"; c.fillText(n, 476, 366);
    }
    function cover(c, a, b, sub) {
      c.fillStyle = "#fff"; c.fillRect(0, 0, TW, THH); coverMark(c, 122, -62, 2.1); c.fillStyle = INKC; c.textAlign = "center"; c.textBaseline = "alphabetic";
      type(c, 800, 43); c.fillText(a, 256, 244); c.fillText(b, 256, 291); type(c, 600, 19, "IBM Plex Mono"); c.fillStyle = "#6b6858"; c.fillText(sub, 256, 342);
    }
    const tex = new THREE.CanvasTexture(atlas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    async function drawAtlas() {
      for (const [i, d] of DECK.entries()) {
        if (i % 3 === 0) await rest();
        ax.save(); ax.translate((i % 4) * TW, Math.floor(i / 4) * THH); ax.beginPath(); ax.rect(0, 0, TW, THH); ax.clip();
        if (!i) cover(ax, "Convolutional", "Neural Networks", "Deep Learning · Unit 3"); else { slide(ax, d.title, d.lines, `${i + 1} / ${N}`); doodle(ax, i); }
        ax.restore();
      }
      tex.needsUpdate = true;
    }

    /* the classmate's front page: what each kind of copy looks like */
    const cc = document.createElement("canvas"); cc.width = TW; cc.height = THH;
    const cx2 = cc.getContext("2d"), copyTex = new THREE.CanvasTexture(cc); copyTex.colorSpace = THREE.SRGBColorSpace; copyTex.anisotropy = 8;
    function drawCopy(kind) {
      const c = cx2; c.save();
      if (kind === "next") { slide(c, "Recurrent Neural Networks", ["Order matters: text, audio,", "sensor data"], "1 / 8"); c.lineWidth = 5; c.strokeStyle = INKC; for (let k = 0; k < 4; k++) { c.strokeRect(48 + k * 108, 262, 62, 62); if (k < 3) { c.beginPath(); c.moveTo(110 + k * 108, 293); c.lineTo(156 + k * 108, 293); c.stroke(); } } }
      else if (kind === "words") { slide(c, "Image recognition, deep nets", ["Sliding a little weight matrix", "across pixels gives a dot", "product at each spot"], "3 / 13"); c.fillStyle = "rgba(255,90,46,.26)"; c.fillRect(34, 118, 410, 114); }
      else {
        slide(c, DECK[2].title, kind === "typo" ? ["A small gird of weights,", DECK[2].lines[1]] : DECK[2].lines, kind === "cut" ? "3 / 9" : kind === "part" ? "3 / 5" : "3 / 13", kind === "same" ? { font: "Georgia" } : {});
        doodle(c, 2);
        if (kind === "typo") { c.strokeStyle = "#ff4a1c"; c.lineWidth = 7; c.beginPath(); c.ellipse(174, 137, 42, 27, 0, 0, 7); c.stroke(); }
      }
      c.restore(); copyTex.needsUpdate = true;
    }

    /* one sheet of paper: an ink plate with the drawing on it, so the outline stays crisp at any size */
    const plateGeo = new THREE.PlaneGeometry(SW + 0.06, SH + 0.06); plateGeo.translate(0, 0, -0.012);
    function paper(map, uv) {
      const geo = new THREE.PlaneGeometry(SW, SH), g = new THREE.Group();
      if (uv) uv(geo.attributes.uv);
      const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, color: WHITE.clone() }));
      const plate = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide }));
      g.add(plate, face); scene.add(g);
      return { g, geo, face, done: 0 };
    }
    const cellUV = (i, crop) => (a) => { const u0 = (i % 4) / 4, v0 = 1 - (Math.floor(i / 4) + 1) / 4; [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([x, y], k) => { const cx = crop * 0.125 + x * (1 - crop * 0.25); a.setXY(k, u0 + cx / 4, v0 + y / 4); }); a.needsUpdate = true; };
    const slides = DECK.map((d, i) => paper(tex, cellUV(i, 0)));
    const copies = Array.from({ length: N }, (_, i) => paper(i ? tex : copyTex, i ? cellUV(Math.min(N - 1, i), 0) : null));
    const Q1 = new THREE.Quaternion(), E1 = new THREE.Euler();
    function put3(o, p, q, sx, sy, show) {
      o.g.visible = show > 0.02; if (!o.g.visible) return;
      o.g.position.copy(p); o.g.quaternion.copy(q); o.g.scale.set(Math.max(0.001, sx * show), Math.max(0.001, sy * show), 1);
    }

    /* ---------- the crowd ----------
       Every student holds up a deck, and copies of one deck carry the same mark. Dozens are being checked at any moment and
       in no particular order. The first copy of a deck to be read turns orange (it pays for the Gemini call); any copy read
       after it turns blue and gets a line back to that first one. Opening the page parts the crowd around one student. */
    const crowd = (() => {
      const COLS = lite ? 9 : 12, ROWS = lite ? 9 : 12, GAP = 4.2, CN = COLS * ROWS, DECKN = 8, MINE = 4;
      let sd = 977;
      const q = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };

      /* eight different slides on one texture, one bold mark each */
      const T = 128, cv = document.createElement("canvas"); cv.width = cv.height = T * 4;
      const c = cv.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
      for (let i = 0; i < DECKN; i++) {
        c.save(); c.translate((i % 4) * T, Math.floor(i / 4) * T); c.beginPath(); c.rect(0, 0, T, T); c.clip();
        c.strokeStyle = c.fillStyle = "#17160f"; c.lineWidth = 6; c.strokeRect(3, 3, T - 6, T - 6);
        c.translate(0, -11); c.lineWidth = 9; c.lineCap = "round"; c.beginPath();
        const k = i % 8, f = i >= 8;
        if (k === 0) for (let b = 0; b < 5; b++) c.rect(20 + b * 19, 108 - (18 + ((b * 37 + i * 11) % 50)), 11, 18 + ((b * 37 + i * 11) % 50));
        if (k === 1) { c.moveTo(18, 102); c.bezierCurveTo(48, f ? 30 : 110, 70, f ? 120 : 36, 110, 46); }
        if (k === 2) { c.arc(64, 74, 31, 0, 7); c.moveTo(64, 74); c.lineTo(64, 43); c.moveTo(64, 74); c.lineTo(f ? 36 : 92, 86); }
        if (k === 3) for (let b = 0; b < 4; b++) { c.moveTo(18, 48 + b * 18); c.lineTo(f && b % 2 ? 70 : 108 - b * 9, 48 + b * 18); }
        if (k === 4) { c.rect(18, 46, 32, 22); c.rect(78, 46, 32, 22); c.rect(48, 88, 32, 22); c.moveTo(34, 68); c.lineTo(58, 88); c.moveTo(94, 68); c.lineTo(70, 88); }
        if (k === 5) { c.moveTo(20, 108); c.lineTo(64, 42); c.lineTo(108, 108); c.closePath(); if (f) { c.moveTo(42, 75); c.lineTo(86, 75); } }
        if (k === 6) for (let b = 0; b < 9; b++) { const x = 26 + (b % 3) * 38, y = 52 + Math.floor(b / 3) * 24; c.moveTo(x + 7, y); c.arc(x, y, 7, 0, 7); }
        if (k === 7) { c.moveTo(18, 76); for (let b = 0; b <= 30; b++) c.lineTo(18 + b * 3, 76 + Math.sin(b * (f ? 1.1 : 0.55)) * 24); }
        c.stroke(); if (k === 0) c.fill();
        c.restore();
      }
      const ctex = new THREE.CanvasTexture(cv); ctex.colorSpace = THREE.SRGBColorSpace; ctex.anisotropy = 4; ctex.generateMipmaps = true;


      const group = new THREE.Group(); scene.add(group);
      const bodies = new THREE.InstancedMesh(pawnGeo, inkMat, CN), heads = new THREE.InstancedMesh(headGeo, inkMat, CN);
      const sheetGeo = new THREE.PlaneGeometry(2.3, 2.3), cell = new Float32Array(CN * 2);
      sheetGeo.setAttribute("cell", new THREE.InstancedBufferAttribute(cell, 2));
      const sheetMat = new THREE.MeshBasicMaterial({ map: ctex, side: THREE.DoubleSide });
      sheetMat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 cell;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = (vMapUv + cell) * 0.25;");
      };
      const sheets = new THREE.InstancedMesh(sheetGeo, sheetMat, CN);
      const shadeGeo = new THREE.PlaneGeometry(2.1, 2.1); shadeGeo.rotateX(-Math.PI / 2);
      const shades = new THREE.InstancedMesh(shadeGeo, shadeMat, CN);
      for (const m of [bodies, heads, sheets, shades]) { m.frustumCulled = false; group.add(m); }

      const owner = new Array(DECKN).fill(-1), S = [];
      for (let i = 0; i < CN; i++) {
        const cx = i % COLS, cz = Math.floor(i / COLS);
        S.push({ x: (cx - (COLS - 1) / 2) * GAP + (q() - 0.5) * 0.16, z: (cz - (ROWS - 1) / 2) * GAP + (q() - 0.5) * 0.16,
          deck: 0, st: 0, t: q() * 5.5, hop: 0, flip: 0, lift: 0, tilt: (q() - 0.5) * 0.1, lag: q(), col: WHITE.clone(), want: WHITE });
      }
      /* the student the page follows */
      const hero = lite ? 4 * COLS + 5 : 5 * COLS + 6;
      const H = new THREE.Vector3(S[hero].x, 0, S[hero].z);
      const setDeck = (s, i, d) => { s.deck = d; cell[i * 2] = d % 4; cell[i * 2 + 1] = 3 - Math.floor(d / 4); sheetGeo.attributes.cell.needsUpdate = true; };
      const deal = (s, i) => { setDeck(s, i, Math.floor(Math.pow(q(), 1.35) * DECKN)); s.st = 0; s.want = WHITE; };
      S.forEach(deal);
      setDeck(S[hero], hero, MINE); S[hero].t = Infinity; S[hero].st = 2; S[hero].want = HOT; owner[MINE] = hero;

      const arcs = [], arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#2f6bff"), transparent: true, opacity: 0.9 });
      const topOf = (s, h = 2.5) => new THREE.Vector3(s.x, h + s.lift, s.z);
      function arc(a, b, max) {
        if (Math.hypot(a.x - b.x, a.z - b.z) > 21 || arcs.length > max) return;
        const p = topOf(a), e = topOf(b), mid = p.clone().add(e).multiplyScalar(0.5); mid.y += 1.4 + p.distanceTo(e) * 0.24;
        const geo = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p, mid, e), 26, 0.075, 5, false), m = new THREE.Mesh(geo, arcMat.clone());
        m.frustumCulled = false; group.add(m); arcs.push({ m, t: 0, n: geo.index.count });
      }
      const tags = [];
      function say(s, text, cls) {
        if (!pv || pv.k < 0.95 || tags.length > 1) return;
        const p = project(topOf(s, 3.5)), b = pv.shot();
        if (p.x < b.x + 40 || p.x > b.x + b.w - 130 || p.y < b.y + 60 || p.y > b.y + b.h - 110) return;
        if (tags.some((g) => Math.abs(g.sx - p.x) < 170 && Math.abs(g.sy - p.y) < 44)) return;
        tags.push({ el: pv.tag(cls, text), s, t: 0, sx: p.x, sy: p.y });
      }
      const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(), E = new THREE.Euler();
      function read(s, i, quiet) {
        const o = owner[s.deck];
        s.hop = 1;
        if (o < 0) { owner[s.deck] = i; s.st = 2; s.want = HOT; s.t = 12 + q() * 8; if (!quiet) say(s, "new deck · pays", "hot"); return; }
        s.st = 3; s.want = BLUE; s.t = 6 + q() * 7; s.cool = 1.7;
        if (!quiet) { arc(S[o], s, lite ? 2 : 4); if (q() < 0.42) say(s, `copy · ${(BAR + q() * (0.995 - BAR)).toFixed(2)}`, "cool"); }
      }
      /* the last scene: most of the hall turns out to hold this lecture, and the one map reaches them from the middle out */
      let shared = false, front = -1;
      const mates = S.filter((s, i) => { s.far = Math.hypot(s.x - H.x, s.z - H.z); s.pick = i !== hero && q() < 0.58; return s.pick; });
      function gather(on) {
        if (on === shared) return;
        shared = on; front = -1;
        S.forEach((s, i) => {
          if (i === hero) return;
          if (on) { if (s.st === 2) owner[s.deck] = -1; s.st = 0; s.want = WHITE; s.cool = 0; s.t = s.pick ? Infinity : 1 + q() * 14; if (s.pick) setDeck(s, i, MINE); s.col.copy(WHITE); }
          else if (s.pick) { s.t = 1 + q() * 9; s.st = 3; s.want = SETTLED; }
        });
      }
      function spread(d) {
        if (!shared || d === front) return;
        front = d; mates.forEach((s) => { const u = d - s.far; s.st = u > 0 ? 3 : 0; s.want = u <= 0 ? WHITE : u < 5 ? BLUE : SETTLED; });
      }
      let call = 0;
      function step(dt) {
        /* the map keeps going out to one classmate after another */
        if (shared && (call -= dt) < 0) { call = 0.28; const s = mates[Math.floor(q() * mates.length)]; if (s.st === 3 && s.far < 21) { s.hop = 1; arc(S[hero], s, lite ? 5 : 9); } }
        S.forEach((s, i) => {
          if (s.st === 3 && s.cool > 0 && (s.cool -= dt) <= 0) s.want = SETTLED;   /* found, answered, quiet again */
          s.t -= dt;
          if (s.t > 0) return;
          if (s.st === 0) { s.st = 1; s.want = READ; s.t = 0.5 + q() * 1.3; }          /* being read */
          else if (s.st === 1) read(s, i, shared);
          else {                                                                       /* a new lecture lands on the desk */
            if (s.st === 2) owner[s.deck] = -1;
            s.flip = 1; deal(s, i); s.t = 3 + q() * 9;
          }
        });
        for (let j = arcs.length - 1; j >= 0; j--) {
          const a = arcs[j]; a.t += dt;
          const u = clamp(a.t / 0.55, 0, 1);
          a.m.geometry.setDrawRange(0, Math.floor((a.n * (1 - Math.pow(1 - u, 3))) / 30) * 30);
          a.m.material.opacity = 0.9 * (1 - sm(1.3, 2.4, a.t));
          if (a.t > 2.4) { group.remove(a.m); a.m.geometry.dispose(); a.m.material.dispose(); arcs.splice(j, 1); }
        }
        for (let j = tags.length - 1; j >= 0; j--) { const g = tags[j]; g.t += dt; if (g.t > 1.9) { g.el.remove(); tags.splice(j, 1); } }
      }
      /* c: how gathered the crowd is. 1 = the hall, 0 = everyone has walked off the drawing */
      function draw(now, dt, c, k, yaw) {
        group.visible = c > 0.03;
        if (!group.visible) { tags.splice(0).forEach((g) => g.el.remove()); return; }
        const rise = !pv || pv.reduce || k < 1 ? 9 : pv.t, walk = reduce ? 0 : Math.sin(Math.PI * c), part = 1 + (1 - c) * (shared ? 1.7 : 3.6), size = sm(0.02, 0.2, c);
        S.forEach((s, i) => {
          const inn = sm(s.lag * 0.7, s.lag * 0.7 + 0.55, rise);
          s.hop = Math.max(0, s.hop - dt * 2.1); s.flip = Math.max(0, s.flip - dt * 2.4);
          s.lift += ((s.st === 2 ? 0.95 : s.st === 1 ? 0.3 : 0) - s.lift) * (1 - Math.exp(-dt * 7));
          s.col.lerp(s.want, 1 - Math.exp(-dt * 11));
          const me = i === hero, x = H.x + (s.x - H.x) * part, z = H.z + (s.z - H.z) * part, up = me ? 0 : size * inn;
          const jump = Math.sin(s.hop * Math.PI) * 0.75 + Math.abs(Math.sin(c * 16 + s.lag * 9)) * 0.3 * walk, sq = 1 + Math.sin(s.hop * Math.PI * 2) * 0.16;
          Q.identity(); P.set(x, jump * up, z); SC.set(1.15 / Math.sqrt(sq) * up + 0.001, 1.35 * sq * up + 0.001, 1.15 / Math.sqrt(sq) * up + 0.001); M4.compose(P, Q, SC); bodies.setMatrixAt(i, M4);
          P.y += 0.78 * 1.35 * sq * up; SC.setScalar(1.15 * up + 0.001); M4.compose(P, Q, SC); heads.setMatrixAt(i, M4);
          P.set(x, 0.02, z); SC.setScalar(up + 0.001); M4.compose(P, Q, SC); shades.setMatrixAt(i, M4);
          const wob = s.st === 1 ? Math.sin(now * 0.02 + i) * 0.07 : 0;
          E.set(-0.42, yaw + s.flip * Math.PI * 2, s.tilt + wob, "YXZ"); Q.setFromEuler(E);
          P.set(x, (2.55 + s.lift + jump * 1.2) * up + 0.05, z); SC.setScalar(up * (s.st === 2 ? 1.12 : s.st === 3 ? 0.86 : 0.9) + 0.001); M4.compose(P, Q, SC); sheets.setMatrixAt(i, M4);
          sheets.setColorAt(i, s.col);
        });
        for (const m of [bodies, heads, sheets, shades]) m.instanceMatrix.needsUpdate = true;
        sheets.instanceColor.needsUpdate = true;
        arcs.forEach((a) => { a.m.visible = c > 0.9; });
        for (const g of tags) { const p = project(topOf(g.s, 3.7)); g.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%)`; g.el.style.opacity = (Math.min(1, g.t * 8) * (1 - sm(1.5, 1.9, g.t)) * sm(0.85, 1, k)).toFixed(2); }
      }
      /* start mid-morning, not from an empty hall */
      const warm = () => { for (let i = 0; i < 90; i++) S.forEach((s, j) => { s.t -= 0.05; if (s.t > 0) return; if (s.st === 0) { s.st = 1; s.want = READ; s.t = 0.5 + q(); } else if (s.st === 1) { read(s, j, true); if (s.st === 3) { s.want = SETTLED; s.t = 1 + q() * 10; } else s.t = 5 + q() * 9; } s.col.copy(s.want); });
      S.forEach((s) => { s.hop = 0; s.cool = 0; }); draw(0, 0, 1, 1, PH0); };
      return { step, draw, gather, spread, warm, arcMat, tex: ctex, H, tilt: S[hero].tilt };
    })();
    const H = crowd.H;

    /* ---------- the two students in the close-ups ---------- */
    function pawn() {
      const g = new THREE.Group(), body = new THREE.Mesh(pawnGeo, inkMat), head = new THREE.Mesh(headGeo, inkMat), sh = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2), shadeMat);
      head.position.y = 0.78; const up = new THREE.Group(); up.add(body, head); up.scale.set(1.15, 1.35, 1.15); sh.position.y = 0.02; g.add(up, sh); scene.add(g);
      return { g, up, sh, hop: 0 };
    }
    const me = pawn(), mate = pawn();
    /* j: how far off the ground a hop is, 0 to 1. sq: stretched on the way up, squashed on landing */
    function stand(p, x, y, z, s, stride) {
      energy += p.hop; const j = reduce ? 0 : Math.max(Math.sin(p.hop * Math.PI), Math.abs(Math.sin(stride * Math.PI)) * 0.7), sq = 1 + (reduce ? 0 : Math.sin(p.hop * Math.PI * 2) * 0.2 + Math.sin(stride * Math.PI * 2) * 0.1);
      p.g.visible = s > 0.02; if (!p.g.visible) return;
      p.g.position.set(x, y, z); p.g.scale.setScalar(s);
      p.up.position.y = j * 0.9; p.up.scale.set(1.15 / Math.sqrt(sq), 1.35 * sq, 1.15 / Math.sqrt(sq)); p.sh.scale.setScalar(1 - j * 0.35);
    }

    /* ---------- the study map: a slab under every slide, roads between them ---------- */
    const slabGeo = new THREE.BoxGeometry(1, 1, 1); slabGeo.translate(0, -0.5, 0);
    const slabEdge = new THREE.EdgesGeometry(slabGeo), SLAB = new THREE.Color("#e2dfd3"), YAW = PH0 + 0.42;
    const slabs = DECK.map(() => {
      const g = new THREE.Group(), m = new THREE.Mesh(slabGeo, new THREE.MeshLambertMaterial({ color: SLAB.clone() }));
      g.add(m, new THREE.LineSegments(slabEdge, lineMat)); g.rotation.y = YAW; g.visible = false; scene.add(g);
      return { g, m, want: SLAB, bump: 0 };
    });
    const roads = DECK.map((d) => {
      if (d.parent < 0) return null;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color("#bdb8a6") }));
      m.visible = false; scene.add(m); return { m };
    });

    /* the line between two decks when the copy is recognised */
    let link = null;
    function linkUp(a, b) {
      if (link) { scene.remove(link.m); link.m.geometry.dispose(); link = null; }
      if (!a) return;
      const mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(U, 1.15), geo = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, 0.05, 8, false);
      link = { m: new THREE.Mesh(geo, linkMat), t: 0, n: geo.index.count }; geo.setDrawRange(0, 0); scene.add(link.m);
    }
    const linkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#2f6bff") });

    /* ---------- topic labels: real buttons, pinned to their slide ---------- */
    const put = (el, key, v) => { if (el["_" + key] !== v) { el["_" + key] = v; if (key === "text") el.textContent = v; else el.style[key] = v; } };
    const chipsEl = $("lxChips");
    const chips = DECK.map((d) => {
      const li = document.createElement("li"), b = document.createElement("button"), a = document.createElement("a");
      li.className = "lx-chip" + (d.i === 0 ? " root" : d.kids.length ? " branch" : "");
      b.type = "button"; b.setAttribute("aria-pressed", "false"); b.innerHTML = `<i aria-hidden="true"></i><span></span>`; b.lastChild.textContent = d.name;
      a.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(d.name + " university lecture")}`; a.target = "_blank"; a.rel = "noopener"; a.textContent = "▶"; a.setAttribute("aria-label", `Find a lecture on ${d.name}`); a.title = "Find a lecture";
      li.append(b, a); chipsEl.appendChild(li);
      b.addEventListener("click", () => { shown.map = true; toggle(d.i); });
      return { li, b };
    });
    /* same rules as the app: a parent ticks everything under it, and the last open child ticks its parent */
    function toggle(i) {
      const v = !DECK[i].done, down = (k) => { DECK[k].done = v; DECK[k].kids.forEach(down); };
      down(i);
      for (let p = DECK[i].parent; p >= 0; p = DECK[p].parent) DECK[p].done = DECK[p].kids.every((k) => DECK[k].done);
      slabs[i].bump = 1; here = i; marks(); find(); aimMe(); me.hop = 1;
    }
    let here = 0;
    /* each hands-on step plays itself once, so someone scrolling past still sees what it does. A touch takes over */
    const shown = { map: reduce, copies: reduce }; let demoAt = 2.4, stay = 0;
    function demo(x, dt) {
      stay = Math.abs(x - near) < 0.12 ? stay + dt : 0;
      if (near === 2 && !shown.map && stay > 1.2) { shown.map = true; toggle(2); }
      if (near === 3 && !shown.copies && stay > 0 && (demoAt -= dt) < 0) {
        if (copy === COPIES.length - 1) { shown.copies = true; return; }
        demoAt = 3.6; fool.querySelector("[role=status]").setAttribute("aria-live", "off"); pick(copy + 1);
      }
    }
    function find() { const a = $("lxFind"); a.href = chips[here].li.querySelector("a").href; a.firstChild.textContent = DECK[here].name; }
    function marks() {
      DECK.forEach((d, i) => { chips[i].li.classList.toggle("done", d.done); chips[i].b.setAttribute("aria-pressed", String(d.done)); slabs[i].want = d.done ? INK : SLAB; });
      const n = leaves.filter((d) => d.done).length;
      $("lxDone").textContent = n; $("lxBar").style.transform = `scaleX(${n / leaves.length})`;
      $("lxLeft").textContent = n === 0 ? `${leaves.length} topics to learn` : n === leaves.length ? "Whole lecture covered" : `${leaves.length - n} left`;
    }
    $("lxTotal").textContent = leaves.length;

    /* ---------- layout: each panel leaves a hole for the drawing, and the drawing is fitted to that hole ---------- */
    let W = 1, HH = 1, narrow = false, squat = false, bare = false, over = false, holes = [], cols1 = 5, mapPos = [], mapW = 1, mapH = 1, mapS = 1, ruleW = 1, box = null;
    function measure() {
      W = Math.max(1, stage.clientWidth); HH = Math.max(1, stage.clientHeight);
      squat = panels[0].clientHeight <= 340; narrow = panels[0].clientWidth <= 760 && !squat;
      holes = panels.map((p) => { const h = p.querySelector(".lx-hole"); return { x: p.offsetLeft + h.offsetLeft, y: p.offsetTop + h.offsetTop, w: Math.max(60, h.offsetWidth), h: Math.max(60, h.offsetHeight) }; });
      /* the opened deck: as many columns as give the biggest slides. Small slides wear their label instead of sitting on it */
      const h1 = holes[1], fit = (c) => { fan(c); return Math.min(h1.w / (c * 2), h1.h / G1.h); };
      const best = () => { cols1 = narrow ? 3 : [4, 5, 6].reduce((b, c) => (fit(c) > fit(b) ? c : b), 5); return fit(cols1) * 2; };
      over = false; bare = narrow || squat;
      if (best() < 128) { bare = true; if (best() < 128) { over = true; best(); } }   /* short of height: the student makes room first */
      const px = fit(cols1); chipsEl.style.setProperty("--c1", `${Math.floor(px * 2 - 5)}px`); chipsEl.classList.toggle("over", over);
      layoutMap(); ruleW = needle.parentElement.clientWidth; plan();
    }
    /* wide: root on the left, one branch per row. Tall: root on top, one branch per column */
    function layoutMap() {
      const h = holes[2], wide = !narrow && h.w > h.h * 1.05, groups = DECK[0].kids;
      const nx = wide ? 5 : 3, ny = wide ? 3 : 5, top = wide ? 12 : 30, cellW = h.w / nx, cellH = (h.h - top) / ny;   /* top: headroom for the student standing on the root */
      const px = Math.min(cellW * 0.86, (cellH - (narrow ? 32 : 46)) * 1.42, 210); /* width of a platform on screen */
      mapS = 1; const u = 2.35 / Math.max(40, px); mapW = h.w * u; mapH = h.h * u; mapPos = [];
      const put = (i, cx, cy) => { mapPos[i] = [((cx + 0.5) / nx - 0.5) * mapW, mapH / 2 - (top + (cy + 0.5) * cellH - 20) * u]; };
      put(0, wide ? 0 : 1, wide ? 1 : 0);
      groups.forEach((g, r) => { put(g, wide ? 1 : r, wide ? r : 1); DECK[g].kids.forEach((l, k) => put(l, wide ? 2 + k : r, wide ? r : 2 + k)); });
      stage.style.setProperty("--hx", `${holes[4].x.toFixed(0)}px`); stage.style.setProperty("--hy", `${holes[4].y.toFixed(0)}px`); stage.style.setProperty("--hb", `${(holes[4].y + holes[4].h).toFixed(0)}px`);
      chipsEl.style.setProperty("--cw", `${Math.floor(cellW - 6)}px`);
      chipsEl.classList.toggle("tight", cellW < 140);
    }
    const mapC = new THREE.Vector3();
    const spot = (i) => onFloor(H, mapPos[i][0], mapPos[i][1], 0);

    /* what the camera should frame in each state: a point, and how much world has to fit in the hole */
    function shot(s) {
      const h = holes[s], fitU = (w, hh) => Math.max(w / h.w, hh / h.h);
      if (s === 0) return { c: at(H, 0, 1.75), u: fitU(4.6, 5.6) };
      if (s === 1) { fan(cols1); return { c: at(H, 0, G1.y), u: fitU(cols1 * 2, G1.h) }; }
      if (s === 2) return { c: H.clone(), u: mapW / h.w };
      if (s === 3) return { c: at(H, 0, 1.4), u: fitU(7.6, 5.7) };
      return { c: H.clone(), u: narrow ? 14 / h.w : Math.min(23.8 / HH, 34 / h.w) };
    }
    /* row pitch, height of the bottom row, and the middle and height of the whole fan */
    const G1 = { y: 0, h: 1, p: 1.86, b: 0 };
    function fan(c) {
      const rows = Math.ceil(N / c); G1.p = over ? 1.5 : 1.86; G1.b = bare ? 1 : 2.55;
      const lo = bare ? G1.b - SH / 2 - 0.45 : -0.55, hi = G1.b + (rows - 1) * G1.p + SH / 2 + 0.12; G1.y = (lo + hi) / 2; G1.h = hi - lo;
    }
    /* ---------- where everything is at each chapter ----------
       worked out once per layout; a frame only mixes two neighbours */
    const LEFT = onFloor(H, -2.05, 0), RIGHT = onFloor(H, 2.05, 0), AWAY = 4.6;
    const back = (u) => (reduce ? u : 1 + 2.1 * Math.pow(u - 1, 3) + 1.1 * Math.pow(u - 1, 2));   /* lands a little past the mark and settles */
    const holdQ = (yaw, tilt, lean = -0.42) => new THREE.Quaternion().setFromEuler(E1.set(lean, yaw, tilt, "YXZ"));
    /* the deck as a student holds it. k = 1 is the crowd's own card, so the preview can't tell the difference */
    function hold(i, o, k, fan, n = N, big = 1.62) {
      const q = holdQ(PH0 + mixN(fan, camYaw - PH0, k), mixN(-0.05, crowd.tilt, k)), nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(q), c = 2.3 * 1.12;
      const y = mixN(1.62 + SH * big * 0.5, 2.55 + 0.95, k), d = Math.min(i, n) * mixN(0.075, 0.012, k);
      return { p: new THREE.Vector3(o.x, y, o.z).addScaledVector(nrm, -d), q, sx: mixN(big, c / SW, k), sy: mixN(big, c / SH, k) };
    }
    let shots = [], poses = [], mateDeck = [];
    function plan() {
      shots = panels.map((_, i) => { const s = shot(i), h = holes[i]; return { c: s.c, u: Math.log(s.u), px: (h.x + h.w / 2) / W, py: (h.y + h.h / 2) / HH }; });
      fan(cols1); const rows = Math.ceil(N / cols1);
      poses = [
        slides.map((_, i) => hold(i, H, 0, 0.26)),
        slides.map((_, i) => {
          const r = Math.floor(i / cols1), inRow = Math.min(cols1, N - r * cols1), a = (i % cols1 - (inRow - 1) / 2) * 2, b = G1.b + (rows - 1 - r) * G1.p;
          Q1.setFromEuler(E1.set(Math.sin(i * 2.1) * 0.1, Math.sin(i * 1.3) * 0.16, Math.sin(i * 3.7) * 0.03, "XYZ")); return { p: at(H, a, b, 5 + i * 0.02), q: faceQ.clone().multiply(Q1), sx: 1, sy: 1 };
        }),
        slides.map((_, i) => { const p = spot(i); p.y = 0.44; return { p, q: holdQ(YAW, 0, -Math.PI / 2), sx: 1, sy: 1 }; }),
        /* both students open the deck on the same page, so the change is easy to spot */
        slides.map((_, i) => hold(i === 0 ? 2 : i === 2 ? 0 : i, LEFT, 0, 0.2, N, 1.5)),
        slides.map((_, i) => hold(i, H, 1, 0))
      ];
      mateDeck = copies.map((_, i) => hold(i, RIGHT, 0, -0.12, N, 1.5));
      aimMe(true);
    }
    /* on the map the student stands on the topic pressed last */
    const mx = spring(0, 9, 0.85), mz = spring(0, 9, 0.85);
    function aimMe(now) { if (!mapPos[here]) return; const p = spot(here); mx.v = p.x; mz.v = p.z; if (now) { mx.x = mx.v; mz.x = mz.v; mx.d = mz.d = 0; } }

    /* how far sheet i has got from chapter s to s + 1, when the scroll is f of the way */
    const leg = [
      (f, i) => clamp((f - 0.27 - i * 0.02) / 0.4, 0, 1),
      (f, i) => clamp((f - 0.08 - i * 0.024) / 0.48, 0, 1),
      (f, i) => clamp((f - 0.06 - (N - 1 - i) * 0.02) / 0.52, 0, 1),
      (f) => clamp((f - 0.12) / 0.7, 0, 1)
    ];
    const ease = (u) => u * u * (3 - 2 * u);
    const readAt = (i) => 0.64 + i * 0.022;   /* when the scroll has the model reach slide i */
    const PA = new THREE.Vector3(), QA = new THREE.Quaternion(), CA = new THREE.Color(), CB = new THREE.Color();
    function tint(s, i, x, k, out) {
      if (s === 0) return out.copy(WHITE).lerp(HOT, sm(0.15, 0.45, k));
      if (s === 1) { const r = x - readAt(i); return out.copy(WHITE).lerp(HOT, sm(0, 0.02, r)).lerp(WARM, sm(0.05, 0.09, r)); }
      if (s === 2) return out.copy(WHITE).lerp(DONE, slides[i].done);
      return out.copy(s === 4 ? HOT : WHITE);
    }
    function drawSlides(x, k, now, dt) {
      const s = Math.min(3, Math.floor(x)), f = x - s, bob = reduce ? 0 : sm(0.5, 0, Math.abs(x - 1)), shut = f === 0 && s === 0 || x > 3.995;
      slides.forEach((o, i) => {
        o.face.visible = !shut || i === 0;
        o.done += ((DECK[i].done ? 1 : 0) - o.done) * (reduce ? 1 : 1 - Math.exp(-dt * 10));
        const a = k > 0 && s === 0 ? hold(i, H, k, 0.26) : poses[s][i], b = poses[s + 1][i], u = leg[s](f, i), e = ease(u), m = s === 0 || s === 1 ? back(e) : e, up = Math.sin(e * Math.PI);
        PA.lerpVectors(a.p, b.p, m); QA.slerpQuaternions(a.q, b.q, e);
        if (s < 3) PA.addScaledVector(U, s ? up * 0.4 : 0).addScaledVector(T, up * 2);
        else if (i === 2) PA.addScaledVector(R, up * 1.5);   /* the open page slips out and the cover comes back to the front */
        if (bob) PA.addScaledVector(U, Math.sin(now * 0.0013 + i * 1.7) * 0.035 * bob * e);
        if (slabs[i].bump) PA.y += Math.sin(slabs[i].bump * Math.PI) * 0.35;
        const st = 1 + up * 0.08;
        put3(o, PA, QA, mixN(a.sx, b.sx, m) * st, mixN(a.sy, b.sy, m) / st, 1);
        o.face.material.color.copy(tint(s, i, x, k, CA)).lerp(tint(s + 1, i, x, k, CB), e);
      });
    }
    const jolt = spring(0, 12, 0.5);
    /* the classmate comes in from the right with a copy, and leaves the same way */
    function drawFigures(x, dt) {
      const s = Math.min(3, Math.floor(x)), f = x - s;
      for (const p of [me, mate]) p.hop = Math.max(0, p.hop - dt * 1.9);
      const w = ease(clamp((f - (s === 3 ? 0.12 : 0.2)) / (s === 3 ? 0.7 : 0.6), 0, 1)), stops = [H, H, { x: tick(mx, dt), z: tick(mz, dt) }, LEFT, H], size = [1, bare ? 0 : 1, 0.82, 1, 1];
      const a = stops[s], b = stops[s + 1], d = Math.hypot(a.x - b.x, a.z - b.z);
      stand(me, mixN(a.x, b.x, w), mixN(s === 2 ? 0.42 : 0, s === 1 ? 0.42 : 0, w), mixN(a.z, b.z, w), mixN(size[s], size[s + 1], w), d > 0.4 ? w * Math.max(1, Math.round(d / 2.4)) : 0);
      const inn = sm(2.3, 2.92, x) * (1 - sm(3.04, 3.42, x)), off = (1 - inn) * AWAY, jx = tick(jolt, dt) * 0.03, n = COPIES[copy].n;
      stand(mate, RIGHT.x + R.x * off, 0, RIGHT.z + R.z * off, sm(0, 0.1, inn), inn * 3);
      const u = since3(), hit = COPIES[copy].cos >= BAR, col = u < 1.05 ? (u > 0.25 ? READ : WHITE) : hit ? SETTLED : HOT, there = sm(0, 0.1, inn);
      copies.forEach((o, i) => {
        o.face.material.color.lerp(col, reduce ? 1 : 1 - Math.exp(-dt * 10)); const m = mateDeck[i];
        put3(o, PA.copy(m.p).addScaledVector(R, off), m.q, m.sx * (1 - jx), m.sy * (1 + jx), i < n ? there : 0);
      });
    }
    const since3 = () => (performance.now() - copyAt) / 1000;

    /* ---------- the words: each block has gone before the next one comes in ----------
       going out they barely lift, or the page's title would cut them; on a phone they also come in close to their place, clear of the slides */
    let near = -1, copy = 0, copyAt = -1e6;
    const amt = (x, i) => 1 - sm(0.36, 0.495, Math.abs(x - i));
    const css = (el, key, v) => { if (el["_" + key] !== v) { el["_" + key] = v; el.style[key] = v; } };
    const veil = section.querySelector(".lx-veil");
    function words(x) {
      const n = Math.round(x);
      if (n !== near) {
        near = n; section.dataset.state = n; panels.forEach((p, i) => { p.inert = i !== n; });
        chipsEl.inert = n !== 2;
      }
      panels.forEach((p, i) => {
        const a = amt(x, i); css(p, "opacity", a.toFixed(3)); css(p, "visibility", a > 0 ? "visible" : "hidden");
        css(p, "transform", a > 0 && a < 1 ? `translateY(${((i - x) * (i < x ? 8 : narrow ? 26 : 90)).toFixed(1)}px)` : "none");
      });
      css(veil, "opacity", sm(3.36, 3.49, x).toFixed(3));
    }

    /* ---------- try to fool it ---------- */
    const opts = [...section.querySelectorAll(".lx-opt")], needle = $("lxNeedle"), read = $("lxCos"), verdict = $("lxVerdict"), why = $("lxWhy"), fool = $("lxFool");
    const dial = spring(1, 10, 0.86); let told = false;
    const sayNow = () => {
      const c = COPIES[copy], hit = c.cos >= BAR; told = true; fool.dataset.hit = hit ? "yes" : "no";
      verdict.textContent = hit ? "Free. No Gemini call." : "New lecture. One Gemini call."; why.textContent = c.note;
      if (hit) linkUp(at(LEFT, 0.6, 3.4, 1.4), at(RIGHT, -0.6, 3.4, 1.4)); mate.hop = 1;
    };
    function pick(i) {
      copy = i; copyAt = performance.now(); told = false; fool.dataset.hit = ""; verdict.textContent = "Comparing"; why.textContent = "\u00a0"; linkUp(null);
      opts.forEach((o, k) => o.setAttribute("aria-pressed", String(k === i))); drawCopy(COPIES[i].kind); dial.v = 0.02;
      mate.hop = 1; jolt.d += 190;
    }
    const takeOver = () => { shown.copies = true; fool.querySelector("[role=status]").removeAttribute("aria-live"); };
    opts.forEach((o, i) => { o.addEventListener("click", () => { takeOver(); pick(i); }); o.addEventListener("pointerenter", takeOver); o.addEventListener("focus", takeOver); });
    function dialStep(dt) {
      const u = since3(); if (u > 0.45 || reduce) dial.v = COPIES[copy].cos;
      const x = clamp(tick(dial, dt), 0, 1); put(needle, "transform", `translateX(${(x * ruleW).toFixed(1)}px)`); put(read, "text", u > 1.35 || reduce ? COPIES[copy].cos.toFixed(COPIES[copy].cos > 0.99 && COPIES[copy].cos < 1 ? 3 : 2) : x.toFixed(2));
      if (!told && (u > 1.05 || reduce)) sayNow();
    }

    /* ---------- what the class is on: every upload votes for its topics, and e^(-0.1 · days) fades the votes ---------- */
    /* the first four are from the lecture the crowd is sharing, so it leads the list */
    const TREND = [["Grad-CAM Heatmaps", 0], ["Residual Connections", 0], ["Transfer Learning", 0], ["Receptive Field", 0], ["CPU Scheduling", 0], ["Eigenvalues", 0], ["Normal Forms", 0], ["Bayes' Theorem", 0]].map(([name], i) => ({ name, i, score: 2 + ((i * 5) % 7), el: null }));
    const trendEl = $("lxTrend"); let trendAt = 0, day = 0;
    TREND.forEach((t) => { const li = document.createElement("li"); li.innerHTML = `<span></span><b><i></i></b>`; li.firstChild.textContent = t.name; trendEl.appendChild(li); t.el = li; t.bar = li.querySelector("i"); });
    let ts = 41; const tq = () => { ts = (ts * 16807) % 2147483647; return ts / 2147483647; };
    function trendDay() {
      day++; const hot = Math.floor(day / 6) % 4;
      TREND.forEach((t) => { t.score = t.score * Math.exp(-0.1) + (t.i === hot ? 3.2 : t.i === 4 + hot ? 1.6 : tq() < 0.3 ? 1 : 0); });
      const order = [...TREND].sort((a, b) => b.score - a.score), top = order[0].score;
      order.forEach((t, r) => { t.el.style.transform = `translateY(${r * 100}%)`; t.el.classList.toggle("off", r > 4); t.el.classList.toggle("first", r === 0); t.bar.style.transform = `scaleX(${(t.score / top).toFixed(3)})`; });
      $("lxDay").textContent = `Day ${day}`;
    }
    for (let i = 0; i < 9; i++) trendDay();

    /* ---------- drawing ---------- */
    let camYaw = PH0;
    const v3 = new THREE.Vector3(), tgt = new THREE.Vector3(), PT = new THREE.Vector3(4, 0, -2);
    function project(p) {
      v3.copy(p).project(camera); const w = box ? box.vw : W, h = box ? box.vh : HH;
      return { x: (v3.x * 0.5 + 0.5) * w, y: (-v3.y * 0.5 + 0.5) * h };
    }
    /* the camera makes room before the sheets spread, and closes in only once they are back in a hand */
    const zoomed = [(f) => ease(clamp((f - 0.04) / 0.46, 0, 1)), (f) => ease(clamp(narrow || squat ? f / 0.5 : (f - 0.1) / 0.52, 0, 1)), (f) => ease(clamp((f - 0.38) / 0.6, 0, 1)), (f) => ease(clamp((f - 0.06) / 0.8, 0, 1))];
    function lens(x, k) {
      const s = Math.min(3, Math.floor(x)), f = zoomed[s](x - s), a = shots[s], b = shots[s + 1];
      const sway = pv ? Math.sin(pv.t * 0.16) * 0.16 + pv.mx * 0.05 : 0, th = TH0 - (pv ? pv.my * 0.03 * k : 0), ph = PH0 + sway * k; camYaw = ph;
      tgt.lerpVectors(a.c, b.c, f).lerp(PT, k);
      camera.position.set(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)).multiplyScalar(120).add(tgt);
      camera.up.set(-Math.cos(th) * Math.sin(ph), Math.sin(th), -Math.cos(th) * Math.cos(ph)); camera.lookAt(tgt);
      const vW = box ? box.w : W, vH = box ? box.h : HH, arrive = pv ? 1 - Math.pow(1 - clamp(pv.t / 2.2, 0, 1), 3) : 1;
      /* zoom in log space, so the push from the hall to one student is even all the way */
      const u = Math.exp(mixN(mixN(a.u, b.u, f) + Math.log(HH / vH), Math.log((2 * (14.5 - arrive * 2.6)) / vH), k)), px = mixN(mixN(a.px, b.px, f), 0.5, k), py = mixN(mixN(a.py, b.py, f), 0.5, k);
      camera.left = -px * vW * u; camera.right = (1 - px) * vW * u; camera.top = py * vH * u; camera.bottom = -(1 - py) * vH * u;
      if (box) pv.lens(camera, box); else if (camera.view) camera.clearViewOffset();
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      return u;
    }
    function drawMap(x, dt) {
      slabs.forEach((s, i) => {
        s.bump = Math.max(0, s.bump - dt * 2.2); energy += s.bump;
        const h = Math.max(0, back(ease(clamp((x - 1.3 - i * 0.024) / 0.3, 0, 1)))) * (1 - ease(clamp((x - 2.08 - (N - 1 - i) * 0.014) / 0.26, 0, 1))); s.g.visible = h > 0.02;
        if (!s.g.visible) return;
        const p = spot(i), b = reduce ? 0 : Math.sin(s.bump * Math.PI) * 0.35, root = i === 0 ? 0.3 : 0; s.g.position.set(p.x, 0.41 * h + b, p.z); s.g.scale.set((SW + 0.24 + root) * h, 0.41 * h + b, (SH + 0.24 + root) * h);
        s.m.material.color.lerp(s.want, reduce ? 1 : 1 - Math.exp(-dt * 10));
      });
      roads.forEach((r, i) => {
        if (!r) return; const u = sm(1.62 + i * 0.012, 1.8 + i * 0.012, x) * (1 - sm(2.04, 2.2, x)); r.m.visible = u > 0.01;
        if (!r.m.visible) return; const a = spot(DECK[i].parent), b = spot(i); r.m.position.set(a.x, 0.015, a.z); r.m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z); r.m.scale.set(0.16, 1, a.distanceTo(b) * u);
      });
    }
    /* a label pops up as its slide is read, goes, and comes back as a tick box once the slide lies on the map */
    let onMap = null;
    function drawChips(x, u, k) {
      const map = x > 1.5; if (map !== onMap) { onMap = map; chipsEl.classList.toggle("map", map); }
      const all = (1 - sm(0, 0.02, k)) * (map ? 1 - sm(2.03, 2.12, x) : 1 - sm(1.03, 1.12, x));
      chips.forEach((c, i) => {
        const a = all * (map ? sm(1.76 + i * 0.012, 1.82 + i * 0.012, x) : reduce ? (x >= 1 ? 1 : 0) : sm(readAt(i) + 0.02, readAt(i) + 0.06, x));
        css(c.li, "visibility", a > 0.01 ? "visible" : "hidden"); if (a <= 0.01) return;
        css(c.li, "opacity", a.toFixed(3)); css(c.b, "scale", mixN(0.6, 1, back(a)).toFixed(3));
        const p = project(slides[i].g.position), off = map ? 0.86 / u + 3 : (SH / 2) / u + (over ? -0.46 / u : 4); css(c.li, "transform", `translate3d(${p.x.toFixed(1)}px, ${(p.y + off).toFixed(1)}px, 0) translateX(-50%)`);
      });
    }

    const names = [$("lxMe"), $("lxMate")];
    function drawNames(x, k) {
      const a = k === 0 ? sm(2.86, 2.97, x) * (1 - sm(3.03, 3.14, x)) : 0;
      names.forEach((el, i) => { css(el, "opacity", a.toFixed(2)); if (!a) return; const p = project(at((i ? mate : me).g.position, 0, -0.78)); css(el, "transform", `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translateX(-50%)`); });
    }

    /* ---------- loop ---------- */
    let visible = false, raf = 0, last = 0, crop = -1, dirty = true;
    let calm = 0, lastX = -1, booted = false;
    function frame(now) {
      raf = 0;
      if (!visible) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      if (pv) {
        if (!pv.tick(now)) { raf = requestAnimationFrame(frame); return; }
        const was = box; box = pv.k > 0 ? pv.box(stage) : null;
        if (box) pv.take(canvas, box); else if (was) { pv.give(canvas); dirty = true; }
      }
      const k = pv ? pv.k : 0, x = window.__chapters.q(section);
      if (dirty) { dirty = false; calm = 0; measure(); }
      renderer.setClearColor(PAPER, sm(0.15, 0.85, k)); words(x);
      const u = lens(x, k), c = Math.round(Math.max(k * (1 - sm(0, 1, x)), sm(3.12, 3.82, x)) * 200) / 200;   /* the cover narrows to the crowd's square cards */
      if (c !== crop) { crop = c; cellUV(0, c)(slides[0].geo.attributes.uv); }
      const hall = Math.max(k, sm(3.41, 3.9, x)), share = x > 3.2 && k === 0;
      crowd.gather(share); if (share) crowd.spread(reduce ? 99 : sm(3.55, 1 + 3, x) * 40);
      if (hall > 0.6 && !reduce) crowd.step(dt);
      drawMap(x, dt); drawSlides(x, k, now, dt); drawFigures(x, dt); drawChips(x, u, k); drawNames(x, k);
      crowd.draw(now, dt, hall, k, camYaw);
      if (k === 0) demo(x, dt);
      if (x > 2.4 && x < 3.6) dialStep(dt);
      if (link) { link.t += dt; const v = Math.min(sm(0, 0.5, reduce ? 1 : link.t), sm(2.89, 2.99, x) * (1 - sm(3.01, 3.11, x))); link.m.visible = v > 0.01; link.m.geometry.setDrawRange(0, Math.floor(link.n * v / 6) * 6); if (link.t < 1) energy += 1; }
      if (x > 3.5 && !reduce && (trendAt += dt) > 0.85) { trendAt = 0; trendDay(); }
      if (x !== lastX || k > 0 || Math.abs(x - 1) < 0.5 || x > 3.4 || (near === 3 && since3() < 2) || energy > 0.02) calm = 0; else calm++;
      lastX = x; energy = 0;
      if (calm < 40) { window.__gfx.fit(renderer, box ? box.vw : W, box ? box.vh : HH); renderer.render(scene, camera); }
      if (pv) pv.ready();
      raf = requestAnimationFrame(frame);
    }
    if (pv) pv.ms = 1900;
    marks(); find();
    words(window.__chapters.q(section)); tick(dial, 0); sayNow(); link.t = 1; mate.hop = 0;
    (async () => {
      const fonts = document.fonts ? Promise.all(["800 40px Archivo", "500 29px Archivo", '600 19px "IBM Plex Mono"'].map((f) => document.fonts.load(f))).then(() => true, () => true) : Promise.resolve(true);
      const inTime = await Promise.race([fonts, new Promise((f) => setTimeout(f, 800, false))]);
      await drawAtlas(); drawCopy(COPIES[copy].kind); await rest();
      crowd.warm(); await rest();
      /* materials that only turn up later get compiled now too */
      const spare = [crowd.arcMat, linkMat].map((m) => { const o = new THREE.Mesh(plateGeo, m); o.visible = false; scene.add(o); return o; });
      try { await renderer.compileAsync(scene, camera); } catch (e) { /* the first frame compiles instead */ }
      spare.forEach((o) => scene.remove(o));
      for (const p of [...renderer.info.programs]) { await rest(); p.getUniforms(); }   /* three reads a program back on first use, which is slow in one go */
      for (const t of [tex, copyTex, crowd.tex, shadeTex]) { await rest(); renderer.initTexture(t); }
      booted = true; if (visible && !raf) raf = requestAnimationFrame(frame);
      if (!inTime && await fonts) { await drawAtlas(); drawCopy(COPIES[copy].kind); dirty = true; }
    })();
    new ResizeObserver(() => { dirty = true; }).observe(stage);
    new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible && !raf && booted) { last = 0; calm = 0; raf = requestAnimationFrame(frame); } }, { rootMargin: "100px" }).observe(section);
  }
}
