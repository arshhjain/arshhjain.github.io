/* The desk and the car, drawn on the graphics card and lit by the strips. Each model is one baked file: positions, colours,
   how open every point is, and how much of each half strip it can see, which is what gives the soft shadows. One hidden
   canvas draws every room; each room copies the result onto its own. */
const GROUPS = 52;
const HEAD = `#version 300 es
precision highp float;
uniform vec4 uA, uB; uniform vec2 uSize; uniform float uK;
/* the same slanted view Room.at() works out: uA = cos yaw, sin yaw, sin pitch, cos pitch · uB = origin and scale */
vec4 place(vec3 p, float pull) {
  vec2 a = p.xy - .5; float x = uB.x + (a.x * uA.x - a.y * uA.y) * uB.z, d = a.x * uA.y + a.y * uA.x, y = uB.y + (d * uA.z - p.z * uA.w) * uB.z;
  return vec4(x / uSize.x * 2. - 1., 1. - y / uSize.y * 2., -(d * uA.w + p.z * uA.z) * .4 - pull, 1.);
}`;
const BODY_V = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec2 aO; layout(location=2) in vec3 aN; layout(location=3) in vec3 aC; layout(location=4) in vec4 aS0; layout(location=5) in vec4 aS1;
uniform vec4 uL[${GROUPS}]; uniform vec4 uE[${GROUPS}]; uniform float uKeep[4]; uniform float uAmb;
out vec3 vL, vC; out vec2 vR;
void main() {
  vec3 p = aP * 2., n = normalize(aN), sum = vec3(0.);
  float see[8] = float[8](aS0.x, aS0.y, aS0.z, aS0.w, aS1.x, aS1.y, aS1.z, aS1.w);
  for (int i = 0; i < ${GROUPS}; i++) {
    /* uL: where the lights are · uE: their colour, and which strip and how far along it */
    int s = int(uE[i].w); float u = clamp((fract(uE[i].w) * 2. - .25) * 2., 0., 1.);
    float v = mix(mix(see[s * 2], see[s * 2 + 1], u), 1., 1. - uKeep[s]);
    vec3 d = uL[i].xyz - p; float d2 = dot(d, d), c = dot(d, n) / sqrt(d2 + 1e-6);
    sum += uE[i].rgb * uL[i].w * (.12 + .88 * max(0., c)) / (d2 + .012) * .0022 * v;
  }
  float open = aO.x * aO.x, side = .5 + .4 * n.z + .22 * n.x + .5 * pow(max(0., dot(n, vec3(.38, .22, .9))), 14.);
  vL = sum * (.35 + .65 * aO.x) + uAmb * open * side; vC = aC * aC; vR = vec2(aO.y, 1. - abs(dot(n, vec3(uA.y * uA.w, uA.x * uA.w, uA.z))));
  gl_Position = place(p, 0.);
}`;
const BODY_F = `#version 300 es
precision highp float; in vec3 vL, vC; in vec2 vR; uniform float uK; out vec4 o;
void main() { vec3 l = vL * vC; l = l + vL * pow(clamp(vR.y, 0., 1.), 3.) * .25 + vec3(.012, .0118, .011) * pow(clamp(vR.y, 0., 1.), 2.); l = mix(l, vC * .6, vR.x); o = vec4(sqrt(1. - exp(-l * 2.1)), 1.) * uK; }`;
const LINE_V = HEAD + `layout(location=0) in vec3 aP; layout(location=1) in float aI; out float vI; void main() { vI = aI; gl_Position = place(aP * 2., .0016); }`;
const LINE_F = `#version 300 es
precision highp float; in float vI; uniform float uK; out vec4 o; void main() { o = vec4(.925, .914, .878, 1.) * vI * uK; }`;
/* one strip light: a small square lying along the strip, with a soft halo. uHalo switches between the two */
const LED_V = HEAD + `layout(location=0) in vec3 aP; layout(location=1) in vec4 aC; layout(location=2) in vec2 aQ; layout(location=3) in vec2 aD; uniform float uHalo; uniform float uDpr; out vec4 vC; out vec2 vQ;
void main() { vec4 c = place(aP, uHalo > 0. ? .012 : .008); vec2 along = vec2(aD.x * uA.x - aD.y * uA.y, (aD.x * uA.y + aD.y * uA.x) * uA.z) * uB.z, t = normalize(along + vec2(1e-5, 0.)), n = vec2(-t.y, t.x);
  float w = uHalo > 0. ? uHalo : max(1.6 * uDpr, uB.z * .0045); vec2 q = t * aQ.x * (uHalo > 0. ? w : length(along) * .52) + n * aQ.y * w; vC = aC; vQ = aQ; c.xy += vec2(q.x, -q.y) / uSize * 2.; gl_Position = c; }`;
const LED_F = `#version 300 es
precision highp float; in vec4 vC; in vec2 vQ; uniform float uHalo; uniform float uK; out vec4 o;
void main() { if (uHalo > 0.) { float r = max(0., 1. - dot(vQ, vQ)); o = vec4(vC.rgb * r * r * .085, 0.) * uK; } else { vec3 c = vC.rgb; float m = max(c.r, max(c.g, c.b)); o = vec4(mix(vec3(.05), c + m * m * .28, smoothstep(0., .06, m)), 1.) * uK; } }`;
const PIC_V = HEAD + `layout(location=0) in vec3 aP; layout(location=1) in vec2 aU; out vec2 vU; void main() { vU = aU; gl_Position = place(aP, .001); }`;
const PIC_F = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; uniform float uK; out vec4 o; void main() { o = vec4(texture(uT, vU).rgb, 1.) * uK; }`;

let gl = null, cv = null, prog = null, led = null, art = null, dead = false, artOf = null;
const models = {};

function build() {
  const make = (v, f) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "shader");
    const at = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const q = gl.getActiveUniform(p, i).name; at[q.replace("[0]", "")] = gl.getUniformLocation(p, q); }
    return { p, at };
  };
  prog = { body: make(BODY_V, BODY_F), line: make(LINE_V, LINE_F), led: make(LED_V, LED_F), pic: make(PIC_V, PIC_F) };
  led = { vao: gl.createVertexArray(), buf: gl.createBuffer(), d: new Float32Array(197 * 9), idx: null };
  gl.bindVertexArray(led.vao); const q = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, led.buf); gl.bufferData(gl.ARRAY_BUFFER, led.d.byteLength, gl.DYNAMIC_DRAW);
  for (const [i, n, o] of [[0, 3, 0], [1, 4, 12], [3, 2, 28]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, o); gl.vertexAttribDivisor(i, 1); }
  art = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, art); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([10, 10, 12, 255]));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  artOf = null;
  for (const m of Object.values(models)) if (m.raw) upload(m);
}
function start() {
  if (gl || dead) return !!gl && !gl.isContextLost();
  cv = document.createElement("canvas"); cv.width = cv.height = 2;
  gl = cv.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) { dead = true; return false; }
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); for (const m of Object.values(models)) m.ready = false; });
  cv.addEventListener("webglcontextrestored", () => { try { build(); } catch (e) { dead = true; } });
  try { build(); } catch (e) { console.warn("Rave Mode models:", e.message); dead = true; gl = null; return false; }
  return true;
}
function upload(m) {
  const b = m.raw, [nv, ni, nl, wide] = new Uint32Array(b, 0, 4), pic = new Float32Array(b, 16, 9); let o = 52;
  const vb = new Uint8Array(b, o, nv * 24); o += nv * 24; const lb = new Uint8Array(b, o, nl * 8); o += nl * 8; const ib = new Uint8Array(b, o, ni * wide);
  const buf = (kind, data) => { const x = gl.createBuffer(); gl.bindBuffer(kind, x); gl.bufferData(kind, data, gl.STATIC_DRAW); };
  m.body = gl.createVertexArray(); gl.bindVertexArray(m.body); buf(gl.ARRAY_BUFFER, vb); buf(gl.ELEMENT_ARRAY_BUFFER, ib);
  for (const [i, n, t, at] of [[0, 3, gl.SHORT, 0], [1, 2, gl.UNSIGNED_BYTE, 6], [2, 3, gl.BYTE, 8], [3, 3, gl.UNSIGNED_BYTE, 12], [4, 4, gl.UNSIGNED_BYTE, 16], [5, 4, gl.UNSIGNED_BYTE, 20]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, true, 24, at); }
  m.line = gl.createVertexArray(); gl.bindVertexArray(m.line); buf(gl.ARRAY_BUFFER, lb);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.UNSIGNED_SHORT, true, 8, 6);
  const [a, r, d] = [0, 3, 6].map((i) => [...pic.slice(i, i + 3)]), c = r.map((v, i) => v + d[i] - a[i]);
  m.pic = gl.createVertexArray(); gl.bindVertexArray(m.pic); buf(gl.ARRAY_BUFFER, new Float32Array([...a, 0, 0, ...r, 1, 0, ...d, 0, 1, ...c, 1, 1]));
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  gl.bindVertexArray(null); m.ni = ni; m.nl = nl; m.type = wide === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT; m.ready = true;
}
/* fetched the first time a room asks for it */
function model(name) {
  let m = models[name];
  if (!m) {
    m = models[name] = { ready: false, raw: null, since: 0 };
    fetch(new URL(`../assets/models/rave-${name}.bin?v=1`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((b) => { m.raw = b; m.since = performance.now(); if (gl && !gl.isContextLost()) upload(m); }).catch((e) => console.warn("Rave Mode models:", name, e.message));
  }
  return m;
}

/* what the monitor and the car's screen show: the cover and the song */
const face = document.createElement("canvas"); face.width = 384; face.height = 192;
export function showSong(img, title, artist) {
  const g = face.getContext("2d"), w = 384, h = 192;
  g.fillStyle = "#0b0b0d"; g.fillRect(0, 0, w, h);
  if (img) {
    const a = img.naturalWidth, b = img.naturalHeight, q = Math.min(a, b), x = (a - q) / 2, y = (b - q) / 2;
    g.globalAlpha = 0.35; g.drawImage(img, x, y + q / 4, q, q / 2, 0, 0, w, h); g.globalAlpha = 1; g.drawImage(img, x, y, q, q, 20, 26, 140, 140);
  }
  g.fillStyle = "#fff"; g.font = '700 25px "Archivo", sans-serif'; g.fillText(title, 178, 80, 190); g.globalAlpha = 0.65; g.font = '500 19px "Archivo", sans-serif'; g.fillText(artist, 178, 108, 190);
  g.fillRect(178, 134, 186, 3); g.globalAlpha = 1; g.fillRect(178, 134, 74, 3); artOf = null;
}

/* draws a room and copies it onto g. Returns false until the model has arrived, or for good without WebGL */
const L = new Float32Array(GROUPS * 4), E4 = new Float32Array(GROUPS * 4), keep = new Float32Array(4);
export function drawModel(room, g, leds, E) {
  const m = dead ? null : model(room.name);
  if (!m || !start() || !m.raw) return false;
  if (!m.ready) upload(m);
  const W = room.cv.width, H = room.cv.height, d = room.dpr, k = Math.min(1, (performance.now() - m.since) / 350);
  if (cv.width < W || cv.height < H) { cv.width = Math.max(cv.width, W); cv.height = Math.max(cv.height, H); }   /* one size for all rooms, so nothing is reallocated between them */
  gl.viewport(0, cv.height - H, W, H); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, cv.height - H, W, H);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
  const use = ({ p, at }) => { gl.useProgram(p); gl.uniform4f(at.uA, room.cy, room.sy, room.sp, room.cp); gl.uniform4f(at.uB, room.ox * d, room.oy * d, room.S * d, 0); gl.uniform2f(at.uSize, W, H); if (at.uK) gl.uniform1f(at.uK, k); return at; };

  room.groups.forEach((q, i) => { L[i * 4] = q.x; L[i * 4 + 1] = q.y; L[i * 4 + 2] = q.z; L[i * 4 + 3] = q.n; for (let c = 0; c < 3; c++) E4[i * 4 + c] = E[i * 3 + c]; E4[i * 4 + 3] = q.s + q.u * 0.5; });
  for (let i = room.groups.length; i < GROUPS; i++) L[i * 4 + 3] = 0;
  /* the baked shadows belong to where a strip started, so they fade as it is dragged away */
  room.lines.forEach((l, s) => { const o = room.L.lines[s]; keep[s] = Math.exp(-Math.max(Math.hypot(l[0] - o[0], l[1] - o[1]), Math.hypot(l[2] - o[2], l[3] - o[3])) / 0.12); });
  let at = use(prog.body); gl.uniform4fv(at.uL, L); gl.uniform4fv(at.uE, E4); gl.uniform1fv(at.uKeep, keep); gl.uniform1f(at.uAmb, room.L.ambient);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); gl.bindVertexArray(m.body); gl.drawElements(gl.TRIANGLES, m.ni, m.type, 0); gl.disable(gl.POLYGON_OFFSET_FILL);

  at = use(prog.pic); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, art); if (artOf !== face) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, face); artOf = face; }
  gl.bindVertexArray(m.pic); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  use(prog.line); gl.bindVertexArray(m.line); gl.drawArrays(gl.LINES, 0, m.nl);

  if (room.show > 0) {
    const q = led.d; let o = 0;
    room.spans.forEach(([a, b], s) => { const [x0, y0, x1, y1] = room.lines[s], z = room.L.z[s], dx = (x1 - x0) / (b - a), dy = (y1 - y0) / (b - a); for (let i = a; i < b; i++, o += 9) { const u = i - a + 0.5; q[o] = x0 + dx * u; q[o + 1] = y0 + dy * u; q[o + 2] = z; for (let c = 0; c < 3; c++) q[o + 3 + c] = leds[i * 3 + c] / 255 * room.show; q[o + 6] = 1; q[o + 7] = dx; q[o + 8] = dy; } });
    gl.bindBuffer(gl.ARRAY_BUFFER, led.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, q);
    at = use(prog.led); gl.bindVertexArray(led.vao); gl.uniform1f(at.uDpr, d);
    gl.uniform1f(at.uHalo, 0); gl.uniform1f(at.uK, k * room.show); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 197);
    gl.depthFunc(gl.GREATER); gl.uniform1f(at.uK, k * room.show * 0.22); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 197); gl.depthFunc(gl.LEQUAL);   /* the parts behind furniture, faintly */
    gl.uniform1f(at.uHalo, room.S * d * 0.035); gl.uniform1f(at.uK, k * room.show); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 197);
  }
  gl.depthMask(true); gl.bindVertexArray(null); gl.disable(gl.SCISSOR_TEST);
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(cv, 0, 0, W, H, 0, 0, W, H);
  return k === 1 ? 1 : 0.5;
}
