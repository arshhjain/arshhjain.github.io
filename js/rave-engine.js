/* Rave Mode V3's light engine, ported from Python: dsp.py, layout.py and audio_listener() in main.py.
   Two passes. analyse() turns audio into bass and treble drive and does not depend on the knobs, so it runs once per
   song. envelopes() turns that drive into bloom sizes for one set of knobs, and is fast enough to rerun while a slider
   moves. LayoutRenderer then maps a frame onto LEDs that have real positions in a room. */

export const SR = 48000, CHUNK = 256, HZ = SR / CHUNK;
const DT = CHUNK / SR, BASS_N = 1024, TREB_N = 512;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const alpha = (tau) => 1 - Math.exp(-DT / tau);
const smoothstep = (x, a, b) => { const p = clamp((x - a) / (b - a), 0, 1); return p * p * (3 - 2 * p); };

/* the knobs as V3 ships them */
const legacyRates = (r) => [0.10 + r * 0.75, 0.95 - r * 0.45, 0.15 + r * 0.55, 0.94 - r * 0.30];
const L0 = legacyRates(0.019);
const toMs = (rate) => -DT * 1000 / Math.log(1 - rate), toRate = (ms) => 1 - Math.exp(-DT * 1000 / Math.max(ms, 1e-3));
export const KNOBS = {
  sensitivity: 0.485, brightness: 0.207, saturation: 1, responsiveness: 0.019, noiseGate: 0.008,
  bassWidth: 117.1, trebleWidth: 98.5, trebleZone: 12, trebleSens: 1.607, bassIntensity: 0.199, trebleIntensity: 0.835,
  attackGamma: 1.38, decayGamma: 0.8, smoothing: 0.15,
  bassAttackMs: toMs(L0[0]), bassDecayMs: toMs(1 - L0[1]), trebleAttackMs: toMs(L0[2]), trebleDecayMs: toMs(1 - L0[3]),
  trebleEngine: "v3", engineMode: "both"
};
export const DZ_B = 0.008, DZ_T = 0.014;

/* ---------- stereo magnitude spectrum: one complex FFT carries both channels ---------- */
export function stereoFFT(n, window) {
  const bits = Math.log2(n) | 0, rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = -Math.sin(2 * Math.PI * i / n); }
  const win = new Float64Array(n).fill(1);
  if (window) for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
  const re = new Float64Array(n), im = new Float64Array(n), mag = new Float64Array(n / 2 + 1);
  return (L, R, end) => {           /* the n samples before `end`; anything before the start of the song is silence */
    const s = end - n;
    for (let i = 0; i < n; i++) { const q = s + i, ok = q >= 0 && q < L.length; re[rev[i]] = ok ? L[q] * win[i] : 0; im[rev[i]] = ok ? R[q] * win[i] : 0; }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, tr = re[b] * cos[k] - im[b] * sin[k], ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    for (let k = 0; k <= n / 2; k++) { const m = (n - k) % n; mag[k] = Math.sqrt((re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 4); }
    return mag;
  };
}

/* ---------- pass 1: audio → drive ---------- */
export const BASS_BINS = Array.from({ length: BASS_N / 2 + 1 }, (_, k) => k * SR / BASS_N).filter((f) => f < 250);
const F_LO = 2200, F_HI = 16000;

function trebleBands() {
  const edges = [], count = Math.ceil(Math.log2(F_HI / F_LO) * 8) + 1;
  for (let i = 0; i < count; i++) edges.push(F_LO * Math.pow(2, i / 8));
  edges[count - 1] = F_HI;
  const bins = [], centres = [];
  for (let e = 0; e < count - 1; e++) {
    const got = [];
    for (let k = 0; k <= TREB_N / 2; k++) { const f = k * SR / TREB_N; if (f >= edges[e] && f < edges[e + 1]) got.push(k); }
    if (!got.length) continue;
    for (const k of got) bins.push([k, centres.length]);
    centres.push(got.reduce((a, k) => a + k * SR / TREB_N, 0) / got.length);
  }
  return { bins, centres };
}
export const TREBLE_BANDS = trebleBands();

export function analyse(L, R, progress) {
  const N = Math.floor(L.length / CHUNK), NG = KNOBS.noiseGate;
  const out = { n: N };
  for (const k of ["rmsL", "rmsR", "rawB", "rawT", "rawTold", "flux", "thr", "fire", "gate"]) out[k] = new Float32Array(N);

  const nb = BASS_BINS.length, bEnv = new Float64Array(nb), bW = BASS_BINS.map((f) => 0.5 + Math.exp(-((f - 50) ** 2) / 7200));
  const fftB = stereoFFT(BASS_N, true), fftT = stereoFFT(TREB_N, true), fftC = stereoFFT(CHUNK, false);
  const gl = new Float32Array(N * CHUNK), gr = new Float32Array(N * CHUNK);   /* gated copy: what the bass detector hears */

  const { bins, centres } = TREBLE_BANDS, nB = centres.length, nK = bins.length, count = new Float64Array(nB);
  for (const [, b] of bins) count[b]++;
  let bandW = centres.map((c) => 0.8 + 0.6 * clamp((c - F_LO) / 8000, 0, 1));
  const wm = bandW.reduce((a, v) => a + v, 0) / nB; bandW = bandW.map((v) => v / wm);
  const binW = bins.map(([k]) => 0.8 + 0.6 * clamp((k * SR / TREB_N - F_LO) / 8000, 0, 1));
  const zeros = () => ({ log: new Float64Array(nB), lin: new Float64Array(nK) });
  const LAG = 2, REF = Math.round(0.045 / DT), WARM = Math.round(0.30 / DT), aS = alpha(1.0), decay = Math.exp(-DT / 0.060);
  let hist = [zeros(), zeros()], mean = 0, vari = 0, seen = 0, armed = true, since = 1e6, env = 0;
  let level = 0, open = false, below = 0; const aL = alpha(0.030), HOLD = Math.round(0.250 / DT);

  /* 2.2's crest-factor treble, kept for the side-by-side */
  const oi = []; for (let k = 0; k <= CHUNK / 2; k++) if (k * SR / CHUNK > F_LO) oi.push(k);
  const oW = oi.map((k) => 0.8 + 0.6 * clamp((k * SR / CHUNK - 2200) / 8000, 0, 1)), oF = new Float64Array(oi.length), oM = new Float64Array(oi.length);
  let floor = 0, old = 0;

  for (let f = 0; f < N; f++) {
    const s = f * CHUNK, e = s + CHUNK;
    let sl = 0, sr = 0, top = -1;
    for (let i = s; i < e; i++) { sl += L[i] * L[i]; sr += R[i] * R[i]; if (L[i] > top) top = L[i]; if (R[i] > top) top = R[i]; }
    out.rmsL[f] = Math.sqrt(sl / CHUNK); out.rmsR[f] = Math.sqrt(sr / CHUNK);
    const rms = Math.sqrt((sl + sr) / (2 * CHUNK)), pass = rms >= NG;
    out.gate[f] = pass ? 1 : 0;

    /* gate with hysteresis for the onset engine */
    if (rms > level) level = rms; else level += (rms - level) * aL;
    if (open) { if (level < NG * 0.6) { if (++below >= HOLD) { open = false; below = 0; } } else below = 0; }
    else if (level >= NG) { open = true; below = 0; }

    /* treble: fire on hits, stay dark on hiss */
    env *= decay; if (env < 1e-4) env = 0;
    since++;
    if (!open) { seen = 0; hist = [zeros(), zeros()]; armed = true; }
    else {
      const m = fftT(L, R, e), cur = zeros();
      for (let i = 0; i < nK; i++) { const v = m[bins[i][0]]; cur.lin[i] = v; cur.log[bins[i][1]] += v * v; }
      for (let b = 0; b < nB; b++) cur.log[b] = Math.log1p(10 * Math.sqrt(cur.log[b] / count[b]));
      const ref = hist[0]; let flux = 0, ex = 0;
      for (let b = 0; b < nB; b++) {
        const r = Math.max(ref.log[b], b ? ref.log[b - 1] : -1, b < nB - 1 ? ref.log[b + 1] : -1);
        flux += Math.max(0, cur.log[b] - r) * bandW[b];
      }
      flux /= nB;
      for (let i = 0; i < nK; i++) ex += Math.max(0, cur.lin[i] - ref.lin[i]) * binW[i];
      ex /= nK;
      hist = [hist[1], cur]; seen++;
      const sigma = Math.max(Math.sqrt(Math.max(vari, 0)), 0.004), thr = Math.max(mean + 4.5 * sigma, 0.010), rearm = mean + 1.5 * sigma;
      out.flux[f] = flux; out.thr[f] = thr;
      let attack = since <= LAG + 2; const warming = seen <= WARM;
      const fire = () => { let c = Math.min(1, (flux - thr) / (6 * sigma + 0.010)); c = c * c * (3 - 2 * c); const a = ex * 2 * c; out.fire[f] = 1; if (a > env) env = a; };
      if (armed && flux > (warming ? Math.max(thr, 0.5) : thr) && since >= REF) { armed = false; since = 0; attack = true; fire(); }
      else if (!armed && attack && flux > thr) fire();
      if (!armed && flux < rearm && since >= REF) armed = true;
      if (!attack) { const x = Math.min(flux, thr), a = warming ? Math.max(aS, 1 / seen) : aS, d = x - mean; mean += a * d; vari = (1 - a) * (vari + a * d * d); }
    }
    out.rawT[f] = env;

    if (pass) for (let i = s; i < e; i++) { gl[i] = L[i]; gr[i] = R[i]; }
    let inst = 0;
    if (pass && top > 0) {
      const m = fftC(gl, gr, e); let band = 0;
      for (let j = 0; j < oi.length; j++) { oM[j] = m[oi[j]]; band += oM[j]; }
      if (floor === 0) { floor = band; oF.set(oM); }
      floor = band > floor ? floor * 0.92 + band * 0.08 : floor * 0.85 + band * 0.15;
      let q = 0;
      for (let j = 0; j < oi.length; j++) { oF[j] = oM[j] > oF[j] ? oF[j] * 0.92 + oM[j] * 0.08 : oF[j] * 0.85 + oM[j] * 0.15; q += Math.max(0, oM[j] - oF[j]) * oW[j]; }
      const crest = floor > 1e-4 ? band / (floor + 1e-4) : 1;
      inst = q / oi.length * 3.2 * smoothstep(crest, 1.15, 1.35);
    } else floor = 0;
    if (inst > old) old = old * 0.4 + inst * 0.6; else { old = old * 0.8 + inst * 0.2; if (old < 0.005) old = 0; }
    out.rawTold[f] = old;

    /* bass: whatever punches above each bin's own running average */
    if (pass && top > 0) {
      const m = fftB(gl, gr, e); let q = 0;
      for (let j = 0; j < nb; j++) { bEnv[j] = bEnv[j] * 0.92 + m[j] * 0.08; q += Math.max(0, m[j] - bEnv[j]) * bW[j]; }
      out.rawB[f] = q / nb * 2.5;
    }
    if (progress && (f & 1023) === 0) progress(f / N);
  }
  return out;
}

/* ---------- pass 2: drive → bloom size ---------- */
class Percentile {                    /* 92nd percentile of the last 2.5 s, kept sorted */
  constructor(max) { this.max = max; this.q = []; this.s = []; }
  at(v) { let a = 0, b = this.s.length; while (a < b) { const m = (a + b) >> 1; if (this.s[m] < v) a = m + 1; else b = m; } return a; }
  push(v) {
    if (this.q.length >= this.max) this.s.splice(this.at(this.q.shift()), 1);
    this.q.push(v); this.s.splice(this.at(v), 0, v);
    const p = 0.92 * (this.s.length - 1), i = Math.floor(p), g = p - i;
    return i + 1 < this.s.length ? this.s[i] + (this.s[i + 1] - this.s[i]) * g : this.s[i];
  }
}
function gainTarget(peak) {
  let t;
  if (peak < 0.015) t = 1;
  else if (peak < 0.06) t = 1 + (0.12 / 0.061 - 1) * smoothstep(peak, 0.015, 0.06);
  else t = clamp(0.12 / (peak + 0.001), 0.2, 3.5);
  return Math.min(5, t * 1.2);
}
class BurstARC {                      /* dense bass: separate the hits, ease loud peaks, shorten blooms on fast rolls */
  constructor() { this.level = this.peak = this.floor = this.rate = this.lift = 0; this.ioi = 0.5; this.armed = true; this.since = 1e6; this.cut = this.comp = this.extra = 1; }
  process(d) {
    const A = BurstARC;
    this.peak = d > this.peak ? d : this.peak + (d - this.peak) * A.rel * 0.25;
    this.floor += (d - this.floor) * (d < this.floor ? A.down : alpha(clamp(0.5 * this.ioi, 0.12, 0.60)));
    const span = this.peak - this.floor, rel = span > 1e-6 ? (d - this.floor) / span : 0;
    this.since++; this.rate *= A.fade;
    if (this.armed && rel > 0.55 && d > 0.02 && this.since >= A.ref) {
      const gap = this.since * DT; if (this.since < 1e6 && gap < 2) this.ioi += (gap - this.ioi) * 0.3;
      this.armed = false; this.since = 0; this.rate += 1;
    } else if (!this.armed && rel < 0.30) this.armed = true;
    this.lift += (0.75 * smoothstep(this.rate, 2, 6) - this.lift) * A.ease;
    this.cut += (1 - 0.25 * smoothstep(this.rate, 5, 12) - this.cut) * A.ease;
    this.extra += (Math.min(2, 1 + 0.12 * Math.max(0, this.rate - 3)) - this.extra) * A.ease;
    const base = this.floor * this.lift; let x = Math.max(0, d - base);
    if (this.peak - base > 1e-6) x *= Math.min(1.8, this.peak / (this.peak - base));
    this.level += (x - this.level) * (x > this.level ? A.att : A.rel);
    const l = this.level, lo = 0.525, hi = 0.875, k = l <= lo ? l : l >= hi ? 0.7 + (l - 0.7) / 2 : l - 0.5 * (l - lo) ** 2 / 0.7;
    const c = l > 1e-6 ? k / l : 1;
    this.comp += (c - this.comp) * (c < this.comp ? A.att : A.rel);
    return x * this.comp * this.cut;
  }
}
BurstARC.att = alpha(0.015); BurstARC.rel = alpha(0.40); BurstARC.down = alpha(0.020); BurstARC.ease = alpha(0.30); BurstARC.fade = Math.exp(-DT); BurstARC.ref = Math.round(0.060 / DT);
const soft = (a) => (a <= 0 ? 0 : 0.95 * Math.tanh(a / 0.95));

export function envelopes(A, knobs) {
  const K = { ...KNOBS, ...knobs }, N = A.n, rawT = K.trebleEngine === "v3" ? A.rawT : A.rawTold;
  const out = {}; for (const k of ["bDrive", "bOut", "tDrive", "tOut", "gain", "arc", "bw", "tw"]) out[k] = new Float32Array(N);
  const r = K.responsiveness, lr = legacyRates(r);
  const bat = Math.min(1, toRate(K.bassAttackMs) * lr[0] / L0[0]), bdr = Math.min(1, toRate(K.bassDecayMs) * (1 - lr[1]) / (1 - L0[1]));
  const tat = Math.min(1, toRate(K.trebleAttackMs) * lr[2] / L0[2]), tdr = Math.min(1, toRate(K.trebleDecayMs) * (1 - lr[3]) / (1 - L0[3]));
  const hist = new Percentile(Math.floor(HZ * 2.5)), burst = new BurstARC(), fastDecay = Math.exp(-DT / 0.25), arcA = 0.005 + r * 0.045;
  let bv = 0, tv = 0, gain = 1, fast = 0, held = gainTarget(0), quiet = 0, avg = 0, peak = 0, mult = 1;
  for (let f = 0; f < N; f++) {
    const rb = A.rawB[f], rt = rawT[f], vol = rb * 1.2 + rt;
    let pk = hist.push(vol); fast = Math.max(vol, fast * fastDecay); pk = Math.max(pk, 0.5 * fast);
    let tg = gainTarget(pk);
    if (tg <= held * 1.02) { held = Math.min(held, tg); quiet = 0; }
    else { quiet += DT; const a = smoothstep(quiet, 6, 20), want = tg; tg = held + (tg - held) * a; if (a >= 1) held = want; }
    gain += (tg - gain) * (tg < gain ? 0.12 : 0.015);

    avg = avg * (1 - arcA) + bv * arcA; peak = bv > peak ? bv : peak * (1 - arcA * 0.2);
    const par = peak / (avg + 1e-4);
    mult = mult * 0.95 + (avg > 0.02 && peak > 0.03 && par < 1.4 ? Math.min(3.5, 1 + (1.4 - par) * 6) : 1) * 0.05;
    const dm = Math.min(3.5, mult * burst.extra), ngB = clamp(rb * 6, 0.15, 1), ngT = clamp(rt * 6, 0.15, 1);
    if (rb > bv) bv += (rb - bv) * bat * (0.35 + 0.65 * Math.min(1, bv / (rb + 1e-4))) * ngB;
    else bv = Math.max(0, bv - (bv - rb) * Math.min(1, bdr * (0.65 + 0.35 * Math.min(1, Math.pow(bv + 1e-4, K.decayGamma - 1))) * ngB * dm));
    if (rt > tv) tv += (rt - tv) * tat * (0.30 + 0.70 * Math.min(1, tv / (rt + 1e-4))) * ngT;
    else tv = Math.max(0, tv - (tv - rt) * Math.min(1, tdr * (0.70 + 0.30 * Math.min(1, Math.pow(tv + 1e-4, K.decayGamma - 1)))));

    const bd = burst.process(bv * K.bassIntensity * K.sensitivity * gain), td = tv * K.trebleIntensity * K.sensitivity * K.trebleSens * gain;
    const bo = soft(bd <= DZ_B ? 0 : Math.pow((bd - DZ_B) / (1 - DZ_B), K.attackGamma)), to = soft(td <= DZ_T ? 0 : Math.pow((td - DZ_T) / (1 - DZ_T), K.attackGamma * 1.05));
    out.bDrive[f] = bd; out.tDrive[f] = td; out.bOut[f] = K.engineMode === "treble" ? 0 : bo; out.tOut[f] = K.engineMode === "bass" ? 0 : to; out.gain[f] = gain; out.arc[f] = dm;
    out.bw[f] = Math.max(2, out.bOut[f] * K.bassWidth * Math.pow(gain, 0.3)); out.tw[f] = Math.max(2, 3 + out.tOut[f] * K.trebleWidth * Math.pow(gain, 0.3) * 0.5);
  }
  return out;
}

/* ---------- colour ---------- */
export function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; if (h < 0) h += 1; }
  return [h, mx ? d / mx : 0, mx];
}
export function hsv2rgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6].map((c) => Math.floor(c * 255 + 1e-9));
}
function boost(rgb, k) { let [h, s, v] = rgb2hsv(...rgb); if (s < 0.02) return rgb.slice(); s = k <= 1 ? s * Math.max(0, k) : Math.min(1, s + s * (1 - s) * (k - 1) * 0.85); return hsv2rgb(h, s, v); }
function background(c, brightness) {
  if (brightness <= 0.005) return [0, 0, 0];
  const pwm = 4.5 + 33.5 * Math.pow(clamp((brightness - 0.005) / 0.995, 0, 1), 1.15), mx = Math.max(...c, 1);
  return c.map((v) => (v / mx > 0.03 ? Math.sqrt(Math.max(1.8, pwm * v / mx) * 255) : 0));
}
/* three colours from a cover's dominant colours: [[r, g, b], score] sorted by score */
export function resolvePalette(cands, cone = 0.35) {
  if (!cands.length) return [[30, 30, 60], [255, 255, 255], [0, 150, 255]];
  const hs = cands.map((c) => rgb2hsv(...c)), top = hs.slice(0, 6).map((h) => h[1]), mx = Math.max(...top), av = top.reduce((a, b) => a + b, 0) / top.length;
  if (mx < 0.15 || (av < 0.08 && mx < 0.25)) return [[28, 28, 34], [255, 255, 255], [180, 190, 205]];
  const clean = (c) => { const m = Math.max(...c); return c.map((v) => (v / m > 0.06 ? v : 0)); };
  const dist = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
  const bass = hs[0], hit = hs.slice(1).find((h) => dist(bass[0], h[0]) >= 0.08 && dist(bass[0], h[0]) <= cone), th = hit ? hit[0] : (bass[0] + cone / 2) % 1;
  const s = Math.max(0.4, bass[1]); let mid = (bass[0] + th) / 2; if (Math.abs(bass[0] - th) > 0.5) mid = (mid + 0.5) % 1;
  return [hsv2rgb(mid, 0.35, 0.40), clean(hsv2rgb(bass[0], s, 1)), clean(hsv2rgb(th, s, 1))];
}
/* dominant colours of 48 × 48 RGBA pixels, scored as main.py scores them (k-means in place of Pillow's octree) */
export function dominant(d) {
  const px = []; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
  let cs = Array.from({ length: 12 }, (_, i) => px[Math.floor((i + 0.5) / 12 * px.length)].slice()), n = [];
  for (let it = 0; it < 10; it++) {
    const sum = cs.map(() => [0, 0, 0]); n = new Array(12).fill(0);
    for (const p of px) { let bi = 0, bd = 1e9; for (let i = 0; i < 12; i++) { const c = cs[i], q = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (q < bd) { bd = q; bi = i; } } sum[bi][0] += p[0]; sum[bi][1] += p[1]; sum[bi][2] += p[2]; n[bi]++; }
    cs = cs.map((c, i) => (n[i] ? sum[i].map((v) => v / n[i]) : c));
  }
  return cs.map((c, i) => { const h = rgb2hsv(...c); return { c, v: h[2], score: h[1] * 0.6 + h[2] * 0.3 + n[i] / px.length * 2.5, n: n[i] }; })
    .filter((q) => q.n && q.v >= 0.10).sort((a, b) => b.score - a.score).map((q) => q.c);
}

/* ---------- LEDs with a place in the room (layout.py) ---------- */
export class LayoutRenderer {
  /* segments: [start, end) per strip · lines: [x0, y0, x1, y1] per strip in room units 0–1 · roles: both | bass | treble | ambient | off */
  constructor(segments, lines, roles, mode, anchors = [[0.5, 0]]) {
    const n = this.n = Math.max(...segments.map((s) => s[1]));
    this.mode = mode; this.k = segments.length;
    for (const f of ["px", "py", "loc", "len", "ab", "at", "bg", "gain", "corner", "anchor", "far"]) this[f] = new Float64Array(n);
    this.seg = new Uint16Array(n); this.segGain = []; this.idx = Float64Array.from({ length: n }, (_, i) => i);
    const spacing = [], wall = [], ends = [];
    segments.forEach(([a, b], s) => {
      const [x0, y0, x1, y1] = lines[s], L = b - a, role = roles[s], g = role === "bass" ? 1.6 : 1, p = Math.hypot(x1 - x0, y1 - y0);
      for (let i = 0; i < L; i++) {
        const q = a + i, u = (i + 0.5) / L;
        this.px[q] = x0 + (x1 - x0) * u; this.py[q] = y0 + (y1 - y0) * u; this.loc[q] = i; this.len[q] = L; this.seg[q] = s; this.gain[q] = g;
        this.ab[q] = role === "both" || role === "bass" ? 1 : 0; this.at[q] = role === "both" || role === "treble" ? 1 : 0; this.bg[q] = role === "off" ? 0 : 1;
      }
      this.segGain.push(g); wall.push(p); spacing.push(p / L);
      if (role === "both" || role === "treble") ends.push([x0, y0], [x1, y1]);
    });
    const avg = (v) => v.reduce((a, b) => a + b, 0) / v.length;
    this.spacing = Math.max(1e-3, avg(spacing)); this.wall = Math.max(this.spacing * 4, avg(wall));
    const corners = []; for (const p of ends) if (corners.every((c) => Math.hypot(p[0] - c[0], p[1] - c[1]) > 0.04)) corners.push(p);
    const near = (pts, i) => pts.reduce((m, c) => Math.min(m, Math.hypot(this.px[i] - c[0], this.py[i] - c[1])), Infinity);
    let reach = 0; for (let i = 0; i < n; i++) { this.corner[i] = near(corners, i); this.anchor[i] = near(anchors, i); reach = Math.max(reach, this.anchor[i]); }
    this.reach = Math.max(this.spacing * 4, reach); for (let i = 0; i < n; i++) this.far[i] = Math.abs(this.reach - this.anchor[i]);
    this.b = new Float64Array(n); this.t = new Float64Array(n);
  }
  /* a bloom keeps at least the light the old index-based renderer put on the same LEDs: taller first, then wider */
  perSegment(amp, shape, legacy, gains, out) {
    out.fill(0); if (amp <= 0) return;
    const old = new Float64Array(this.k), now = new Float64Array(this.k);
    for (let i = 0; i < this.n; i++) { old[this.seg[i]] += legacy(i); now[this.seg[i]] += shape(i, 1); }
    const need = (s) => clamp(old[s] * 1.06 * gains[s] / Math.max(now[s], 1e-9), 1, 3 * gains[s]) * amp;
    let h = gains.map((_, s) => need(s)), w = h.map(() => 1);
    if (h.some((v) => v > 0.95)) { w = h.map((v) => Math.max(1, v / 0.95)); now.fill(0); for (let i = 0; i < this.n; i++) now[this.seg[i]] += shape(i, w[this.seg[i]]); h = h.map((_, s) => need(s)); }
    for (let i = 0; i < this.n; i++) { const s = this.seg[i]; out[i] = Math.min(0.95, h[s]) * shape(i, w[s]); }
  }
  whole(amp, shape, legacy, out) {
    out.fill(0); if (amp <= 0) return;
    const sum = (f) => { let a = 0; for (let i = 0; i < this.n; i++) a += f(i); return a; };
    const old = sum(legacy) * 1.06; let w = 1, h = amp * clamp(old / Math.max(sum((i) => shape(i, 1)), 1e-9), 1, 3);
    if (h > 0.95) { w = h / 0.95; h = amp * clamp(old / Math.max(sum((i) => shape(i, w)), 1e-9), 1, 3); }
    h = Math.min(0.95, h); for (let i = 0; i < this.n; i++) out[i] = h * shape(i, w);
  }
  render(bAmp, tAmp, bw, tw, zone, bg, c2, c3, out) {
    const G = (d, s) => Math.exp(-(d * d) / (2 * s * s)), { n, loc, len, ab, at, idx, b, t } = this, fb = bw / 117.1, ft = tw / 117.1;
    const strip = (i) => (G(idx[i] - zone, tw) + G(idx[i] - (n - zone), tw)) * at[i];
    if (this.mode === "continuous") {
      const bs = Math.max(this.spacing, 0.175 * this.reach, fb * this.reach), ts = Math.max(this.spacing, ft * this.reach);
      this.whole(bAmp, (i, w) => G(this.anchor[i], bs * w) * ab[i], (i) => G(idx[i] - n / 2, bw) * ab[i], b);
      for (let i = 0; i < n; i++) b[i] = Math.min(0.95, b[i] * this.gain[i]);
      this.whole(tAmp, (i, w) => G(this.far[i], ts * w) * at[i], strip, t);
    } else {
      this.perSegment(bAmp, (i, w) => G(loc[i] - (len[i] - 1) / 2, Math.max(1.2, 0.35 * len[i], fb * len[i]) * w) * ab[i], (i) => G(loc[i] - len[i] / 2, bw) * ab[i], this.segGain, b);
      if (this.mode === "overlay") { const ts = Math.max(this.spacing, ft * this.wall); this.whole(tAmp, (i, w) => (this.corner[i] < 1e9 ? G(this.corner[i], ts * w) * at[i] : 0), strip, t); }
      else this.perSegment(tAmp, (i, w) => {
        const z = Math.min(zone, 0.22 * len[i]), s = Math.max(1, ft * len[i]) * w; return (G(loc[i] - z, s) + G(loc[i] - (len[i] - 1 - z), s)) * at[i];
      }, (i) => { const z = Math.min(zone, Math.max(1, len[i] / 2 - 1)); return (G(loc[i] - z, tw) + G(loc[i] - (len[i] - z), tw)) * at[i]; }, this.segGain.map(() => 1), t);
    }
    for (let i = 0; i < n; i++) { const f = (1 - Math.min(b[i] + t[i], 1) * 0.9) * this.bg[i]; for (let c = 0; c < 3; c++) out[i * 3 + c] = bg[c] * f + b[i] * c2[c] + t[i] * c3[c]; }
  }
}

/* plays an analysed song onto a layout. Asking for the next frame is cheap; asking for any other one rebuilds the
   short history that the light's smoothing depends on, so scrubbing shows exactly what playing would have */
export class Player {
  constructor(env, renderer, palette, knobs) { this.set(env, renderer, palette, knobs); }
  set(env, renderer, palette, knobs) {
    this.env = env || this.env; this.R = renderer || this.R; this.K = { ...KNOBS, ...(knobs || this.K) };
    if (palette) { const s = this.K.saturation * 1.5, p = palette.map((c) => boost(c, s)); this.bg = background(p[0], this.K.brightness); this.c2 = p[1]; this.c3 = p[2]; }
    this.raw = new Float64Array(this.R.n * 3); this.leds = new Float64Array(this.R.n * 3); this.f = -1e9;
  }
  at(f) {
    const E = this.env; f = clamp(f | 0, 0, E.bOut.length - 1);
    if (f === this.f) return this.leds;
    let k = this.f + 1;
    if (f < this.f || f - this.f > 48) { k = Math.max(0, f - 48); this.leds.fill(0); }
    for (; k <= f; k++) {
      this.R.render(E.bOut[k], E.tOut[k], E.bw[k], E.tw[k], this.K.trebleZone, this.bg, this.c2, this.c3, this.raw);
      for (let i = 0; i < this.raw.length; i++) this.leds[i] += (this.raw[i] - this.leds[i]) * this.K.smoothing;
    }
    this.f = f; return this.leds;
  }
}
