/* Three light colours from an album cover, shared by the cabin and the rest of the Rave Mode page.
   Shades are first gathered into colour families, so a cover that is mostly green in six shades counts as green, even with
   one brighter red mark on it. Hue and strength are measured in OKLab, where equal steps look equal. */
(function () {
  const TAU = Math.PI * 2, BINS = 48;
  const lin = Float64Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  function lab(r, g, b) {
    const R = lin[r | 0], G = lin[g | 0], B = lin[b | 0];
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  }
  function hsv([r, g, b]) { const x = Math.max(r, g, b), d = x - Math.min(r, g, b); let h = 0; if (d) h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, x ? d / x : 0, x / 255]; }
  function rgb(h, s, v) { const f = (n) => { const k = (n + h * 6) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; }
  const clean = (c) => { const m = Math.max(...c); return c.map((v) => (v / m > 0.06 ? v : 0)); };   /* a channel this faint only flickers on a real LED */
  const step = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const gap = (a, b) => { const d = Math.abs(a - b) % 1; return Math.min(d, 1 - d); };

  /* d: RGBA pixels. Returns colour families, largest first: { c, share, shades } */
  function families(d) {
    const n = d.length / 4, w = new Float64Array(n), hue = new Float64Array(n), str = new Float64Array(n), hist = new Float64Array(BINS); let total = 0;
    for (let i = 0; i < n; i++) {
      const [L, a, b] = lab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), C = Math.hypot(a, b);
      hue[i] = (Math.atan2(b, a) / TAU + 1) % 1; str[i] = C;
      /* near-greys and near-blacks have no colour to speak of; beyond that, area matters more than strength */
      w[i] = step(0.025, 0.075, C) * step(0.16, 0.34, L) * (0.6 + 2.4 * Math.min(0.2, C)); total += w[i];
      const x = hue[i] * BINS, j = Math.floor(x), f = x - j; hist[j % BINS] += w[i] * (1 - f); hist[(j + 1) % BINS] += w[i] * f;
    }
    if (total < n * 0.004) return [];
    const at = (i) => hist[(i + BINS * 2) % BINS], soft = Array.from({ length: BINS }, (_, i) => at(i) * 0.3 + (at(i - 1) + at(i + 1)) * 0.22 + (at(i - 2) + at(i + 2)) * 0.13);
    const peaks = []; for (let i = 0; i < BINS; i++) { const p = soft[i]; if (p > total * 0.004 && p >= soft[(i + BINS - 1) % BINS] && p > soft[(i + 1) % BINS]) peaks.push([p, i / BINS]); }
    peaks.sort((a, b) => b[0] - a[0]); const heads = []; for (const [, h] of peaks) if (heads.every((q) => gap(q, h) > 0.085)) heads.push(h);
    const out = heads.map((h) => ({ h, w: 0, px: [] }));
    for (let i = 0; i < n; i++) if (w[i] > 0) { let best = out[0], g = 1; for (const q of out) { const e = gap(q.h, hue[i]); if (e < g) { g = e; best = q; } } if (g < 0.11) { best.w += w[i]; best.px.push(i); } }
    const mean = (px, k) => { let r = 0, g = 0, b = 0, s = 0; for (const i of px) { const q = k(i); r += lin[d[i * 4]] * q; g += lin[d[i * 4 + 1]] * q; b += lin[d[i * 4 + 2]] * q; s += q; } return [r, g, b].map((v) => { v /= s; return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); }); };
    return out.filter((q) => q.px.length).map((q) => {
      q.px.sort((a, b) => str[b] * w[b] - str[a] * w[a]); const m = q.px.length, third = (k) => q.px.slice(Math.floor(m * k / 3), Math.max(Math.floor(m * k / 3) + 1, Math.floor(m * (k + 1) / 3)));
      /* the family's colour comes from its more vivid half, its shades from vivid to dull */
      return { c: mean(q.px.slice(0, Math.max(1, m >> 1)), (i) => w[i]), share: q.w / total, shades: [0, 1, 2].map((k) => mean(third(k), (i) => w[i])) };
    }).sort((a, b) => b.share - a.share);
  }

  /* [resting glow, bass, treble] */
  function resolve(fam) {
    if (!fam.length) return [[28, 28, 34], [255, 255, 255], [180, 190, 205]];
    const [h, s] = hsv(fam[0].c), bass = clean(rgb(h, Math.max(0.55, Math.min(1, s * 1.08)), 1));
    const next = fam.slice(1).find((f) => f.share >= 0.05 && gap(hsv(f.c)[0], h) >= 0.055);
    if (next) { const [h2, s2] = hsv(next.c), near = gap(h, h2) < 0.3; let mid = h; if (near) { mid = (h + h2) / 2; if (Math.abs(h - h2) > 0.5) mid = (mid + 0.5) % 1; } return [rgb(mid, 0.4, 0.4), bass, clean(rgb(h2, Math.max(0.55, Math.min(1, s2 * 1.08)), 1))]; }
    /* one colour only: treble is a pale tint of it, not a hue the cover doesn't have */
    return [rgb(h, 0.4, 0.4), bass, rgb(h, Math.min(0.32, s * 0.4), 1)];
  }

  /* everything a page needs from a loaded image: the palette and the six colours it was picked from */
  function from(img) {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d", { willReadFrequently: true });
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, q = Math.min(W, H);
    /* halve in steps so every part of a large cover is averaged in, not sampled */
    let src = img, x = (W - q) / 2, y = (H - q) / 2, size = q;
    while (size > 160) { const half = Math.max(80, Math.round(size / 2)), t = document.createElement("canvas"); t.width = t.height = half; const e = t.getContext("2d"); e.imageSmoothingQuality = "high"; e.drawImage(src, x, y, size, size, 0, 0, half, half); src = t; x = y = 0; size = half; }
    g.imageSmoothingQuality = "high"; g.drawImage(src, x, y, size, size, 0, 0, 64, 64);
    const fam = families(g.getImageData(0, 0, 64, 64).data);
    return { palette: resolve(fam), cands: shown(fam) };
  }
  /* six swatches: each family that matters gets its best colour first, then the leading ones show more shades */
  function shown(fam) {
    const main = fam.filter((f, i) => !i || f.share >= 0.05).slice(0, 4), out = main.map((f) => f.c); if (!main.length) return [[235, 235, 235], [190, 190, 192], [140, 140, 144], [96, 96, 100], [60, 60, 64], [34, 34, 38]];
    for (const k of [2, 1, 0]) for (const f of main) if (out.length < 6) out.push(f.shades[k]);
    while (out.length < 6) out.push(out[out.length - 1].map((v) => v * 0.72));
    return out;
  }
  window.__coverPalette = { from, families, resolve };
})();
