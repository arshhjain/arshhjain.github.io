/* DWG 003: reading a circuit's layout. The 28 real circuits were measured with this exact code before the model was
   fitted, so a circuit drawn on the page is judged by the same ruler. */

/* n points spaced evenly along a closed outline, plus its perimeter */
export function resample(p, n) {
  const q = p.slice(), a = q[0], z = q[q.length - 1];
  if (Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-6) q.pop();
  const L = [0];
  for (let i = 0; i < q.length; i++) { const b = q[(i + 1) % q.length]; L.push(L[i] + Math.hypot(b[0] - q[i][0], b[1] - q[i][1])); }
  const T = L[q.length], o = [];
  for (let i = 0, j = 0; i < n; i++) {
    const t = (i / n) * T;
    while (L[j + 1] < t) j++;
    const f = (t - L[j]) / (L[j + 1] - L[j] || 1), b = q[(j + 1) % q.length];
    o.push([q[j][0] + (b[0] - q[j][0]) * f, q[j][1] + (b[1] - q[j][1]) * f]);
  }
  return { o, T };
}

const STEP = 10;            /* metres between samples */
/* a straight never bends tighter than a 600 m radius; a corner bends one way, tighter than 300 m, through 20° or more */
export function measure(p, km) {
  const n = Math.round(km * 1000 / STEP), { o } = resample(p, n);
  const h = o.map((a, i) => { const b = o[(i + 1) % n]; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
  const raw = h.map((a, i) => { let d = h[(i + 1) % n] - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d / STEP; });
  const w = 4, k = raw.map((_, i) => { let s = 0, c = 0; for (let j = -w; j <= w; j++) { const g = w + 1 - Math.abs(j); s += g * raw[(i + j + n) % n]; c += g; } return s / c; });
  let best = 0, end = 0;
  for (let i = 0, r = 0; i < 2 * n; i++) { if (Math.abs(k[i % n]) < 1 / 600) { r++; if (r > best) { best = r; end = i; } } else r = 0; }
  best = Math.min(best, n);
  let st = 0; while (st < n && Math.abs(k[st]) > 1 / 300) st++;
  let bends = 0;
  for (let i = 0, run = 0, sg = 0; i <= n; i++) {
    const v = k[(st + i) % n], on = Math.abs(v) > 1 / 300 && i < n, s = Math.sign(v);
    if (on && (s === sg || !sg)) { sg = s; run += Math.abs(v) * STEP; }
    else { if (run > Math.PI / 9) bends++; run = on ? Math.abs(v) * STEP : 0; sg = on ? s : 0; }
  }
  return { km, straight: best * STEP, bends, curve: k, from: (((end - best + 1) % n) + n) % n / n, span: best / n };
}

/* the ridge model fitted in Python: standardise, multiply, add. Inputs are held inside the range of the real circuits */
export function predict(M, m, street) {
  const x = [m.km, m.straight / 1000, m.bends / m.km], held = [];
  const parts = x.map((v, i) => { const c = Math.max(M.lo[i], Math.min(M.hi[i], v)); if (Math.abs(c - v) > 0.02 * M.hi[i]) held.push(i); return ((c - M.mean[i]) / M.sd[i]) * M.coef[i]; });
  parts.push(((street ? 1 : 0) - M.mean[3]) / M.sd[3] * M.coef[3]);
  return { score: Math.max(0.05, M.b0 + parts.reduce((a, b) => a + b, 0)), parts, held };
}

/* closed centripetal Catmull–Rom curve through the control points */
export function curve(c, per = 16) {
  const n = c.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = [c[(i + n - 1) % n], c[i], c[(i + 1) % n], c[(i + 2) % n]], t = [0];
    for (let j = 0; j < 3; j++) t.push(t[j] + Math.max(1e-3, Math.sqrt(Math.hypot(p[j + 1][0] - p[j][0], p[j + 1][1] - p[j][1]))));
    for (let s = 0; s < per; s++) {
      const u = t[1] + (t[2] - t[1]) * (s / per), v = [0, 1].map((d) => {
        const L = (a, b, ta, tb) => ((tb - u) * a + (u - ta) * b) / (tb - ta);
        const a1 = L(p[0][d], p[1][d], t[0], t[1]), a2 = L(p[1][d], p[2][d], t[1], t[2]), a3 = L(p[2][d], p[3][d], t[2], t[3]);
        const lerp = (a, b, ta, tb) => ((tb - u) * a + (u - ta) * b) / (tb - ta);
        return lerp(lerp(a1, a2, t[0], t[2]), lerp(a2, a3, t[1], t[3]), t[1], t[2]);
      });
      out.push(v);
    }
  }
  return out;
}

/* the fewest handles whose curve still follows an outline: start with a few, add one where the curve is furthest off */
export function handles(pts, max) {
  const { o } = resample(pts, 240), at = [0, 40, 80, 120, 160, 200];
  while (at.length < max) {
    const c = curve(at.map((i) => o[i]), 24);
    let worst = 0, w = 0;
    o.forEach((q, i) => {
      if (at.some((a) => Math.min(Math.abs(a - i), 240 - Math.abs(a - i)) < 4)) return;
      let d = Infinity; for (const r of c) d = Math.min(d, Math.hypot(r[0] - q[0], r[1] - q[1]));
      if (d > worst) { worst = d; w = i; }
    });
    if (worst < 0.8) break;
    at.push(w); at.sort((a, b) => a - b);
  }
  return at.map((i) => o[i].slice());
}
