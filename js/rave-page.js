import { SR, CHUNK, HZ, KNOBS, DZ_B, DZ_T, BASS_BINS, stereoFFT, envelopes, LayoutRenderer, Player } from "./rave-engine.js";
import { Room, SEGMENTS, Calm, expose } from "./rave-room.js";
import { showSong } from "./rave-models.js";

/* DWG 004, acts two to four. Act two follows the beat the cabin froze on through the engine; act three hands the engine
   to the visitor; one canvas over the page carries the 197 lights between the three. */
{
  const $ = (id) => document.getElementById(id);
  const rave = $("rave"), beat = $("beat"), yours = $("yours"), lives = $("lives"), pv = window.__pv || null;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, u) => a + (b - a) * u;
  const smooth = (u) => { u = clamp(u, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
  const spring = (u) => { u = clamp(u, 0, 1); return 1 - Math.pow(1 - u, 3) * Math.cos(u * 5.2); };   /* overshoots a little, then settles */
  const INK = "#ece9e0", DIM = "#a6a399", HOT = "#ff4a1c", ink = (a) => `rgba(236,233,224,${a})`;
  const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  /* bass and treble wear the cover's own two colours in every step, lifted just enough to read on black */
  const tint = (p) => { let c = song.palette[p]; while (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 54) c = c.map((v) => v + (255 - v) * 0.12); return css(c); };
  const ROLES0 = ["both", "both", "both", "both"], BEAT_ROOM = [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0]];   /* V3's automatic layout: one strip per wall */

  /* ---------------- songs: decode, analyse, colour ---------------- */
  let worker = null, jobs = 0; const waiting = new Map();
  function analyseOff(L, R, onP) {
    if (!worker) {
      worker = new Worker(new URL("./rave-worker.js", import.meta.url), { type: "module" });
      worker.onmessage = (e) => { const j = waiting.get(e.data.id); if (!j) return; if (e.data.A) { waiting.delete(e.data.id); j.ok(e.data.A); } else if (j.onP) j.onP(e.data.p); };
      worker.onerror = () => { for (const j of waiting.values()) j.no(new Error("engine")); waiting.clear(); worker = null; };
    }
    const id = ++jobs, a = L.slice(), b = R.slice();
    return new Promise((ok, no) => { waiting.set(id, { ok, no, onP }); worker.postMessage({ id, L: a, R: b }, [a.buffer, b.buffer]); });
  }
  const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  function coloursOf(img) {
    const c = document.createElement("canvas"); c.width = c.height = 48;
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = false;
    const s = Math.min(img.naturalWidth, img.naturalHeight); g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 48, 48);
    return { img, ...window.__coverPalette.from(img), tiny: c };
  }
  async function decode(buf) {
    const ctx = new OfflineAudioContext(2, 1, SR), a = await ctx.decodeAudioData(buf);
    return { L: a.getChannelData(0), R: a.numberOfChannels > 1 ? a.getChannelData(1) : a.getChannelData(0) };
  }
  const songs = new Map();
  function builtIn(i) {
    if (songs.has(i)) return songs.get(i);
    const t = window.__rave.tracks[i];
    const job = (async () => {
      const [pcm, img] = await Promise.all([fetch(t.src).then((r) => { if (!r.ok) throw new Error("missing"); return r.arrayBuffer(); }).then(decode), loadImg(t.cover)]);
      return { i, title: t.title, artist: t.artist, src: t.src, cover: t.cover, img, from: 0, ...pcm, ...coloursOf(img), A: await analyseOff(pcm.L, pcm.R) };
    })();
    songs.set(i, job); job.catch(() => songs.delete(i));
    return job;
  }

  /* ---------------- act two ---------------- */
  const steps = [...$("rvSteps").children], STEPS = steps.length, scope = $("rvScope"), time = $("rvTime"), clock = $("rvClock"), hear = $("rvHear");
  const BEFORE = 0.18, AFTER = 0.42, SLOW = 1 / 8;
  let song = null, env = null, envOld = null, beatF = 0, onset = 0, loud = 90, player = null, renderer = null, head = 0, held = false, idle = 0, step = -1, qb = 0, engine = "v3", loading = -1, failed = false;
  const live = new Audio(); live.preload = "auto";
  let hearing = false;
  const lit = new Float64Array(591), shine = new Float64Array(591);   /* what the strips look like, in act two and act three */
  const kind = () => steps[Math.max(0, step)].dataset.k, DEBUG = [-3, 5], LAST = STEPS - 1;
  /* a ramp from 0 to 1 while x goes from a to b */
  const ramp = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  /* seconds shown around the beat: the window opens out to eight seconds on the way to the debugger */
  const span = () => { const u = ramp(LAST - 0.66, LAST - 0.34, qb); return [lerp(-BEFORE, DEBUG[0], u), lerp(AFTER, DEBUG[1], u)]; };

  async function followSong(i) {
    if (loading === i) return; loading = i; failed = false;
    try {
      const s = await builtIn(i); if (loading !== i) return;
      song = s; env = envelopes(s.A, {}); envOld = envelopes(s.A, { trebleEngine: "legacy" });
      /* the samples are cut so their hardest hit lands three seconds in: find the steepest climb in bass output there */
      let best = 0; const a = Math.round(2.4 * HZ), b = Math.min(s.A.n - 200, Math.round(3.6 * HZ));
      for (let f = a; f < b; f++) { const q = env.bOut[f + 10] - env.bOut[f - 4]; if (q > best) { best = q; beatF = f; } }
      /* and from there, the frame where the light peaks: that is the beat the cabin holds */
      renderer = renderer || new LayoutRenderer(SEGMENTS, BEAT_ROOM, ROLES0, "independent");
      player = new Player(env, renderer, s.palette, {}); head = 0;
      let peak = 0, at = beatF; s.top = 0.05; for (let f = beatF; f < beatF + 45; f++) { let v = 0; s.top = Math.max(s.top, ...renderer.b, ...renderer.t); for (const q of player.at(f)) v += q; if (v > peak) { peak = v; at = f; } } onset = (beatF + 6 - at) / HZ; beatF = at;
      loud = 1; for (let f = beatF - 34; f < beatF + 79; f += 3) loud = Math.max(loud, ...fftB(s.L, s.R, (f + 1) * CHUNK));
      window.__beat = { leds: expose(player.at(beatF), new Float64Array(591)) };
      live.src = s.src;
    } catch (e) { if (loading === i) { failed = true; loading = -1; } }
  }
  const frameAt = (t) => clamp(beatF + Math.round(t * HZ), 0, env.bOut.length - 1);

  /* drawings are sharp to a point: tablets and slowed-down machines get fewer pixels, and the full-page canvas of lights fewer still */
  function sized(cv, most = 2) {
    const d = Math.min(devicePixelRatio || 1, most, window.__gfx.touch ? 1.5 : 2, 2 - window.__gfx.level * 0.33), w = cv.clientWidth, h = cv.clientHeight, W = Math.round(w * d), H = Math.round(h * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h];
  }
  const label = (g, s, x, y, c = DIM, align = "left", px = 12.5, w = 500) => { g.fillStyle = c; g.font = `${w} ${px}px "IBM Plex Mono", ui-monospace, monospace`; g.textAlign = align; g.fillText(s, x, y); };

  const peaks = { song: null, s0: 0, per: 0, d: new Float32Array(0) };
  function drawTime() {
    const [g, w, h] = sized(time), [a, b] = span(), x = (t) => (t - a) / (b - a) * w, mid = h / 2;
    if (!song) return;
    const s0 = (beatF / HZ + a) * SR, per = (b - a) * SR / w, bars = Math.floor(w / 3);
    g.strokeStyle = ink(0.16); g.lineWidth = 1; g.beginPath(); g.moveTo(0, mid); g.lineTo(w, mid); g.stroke();
    const now = x(head);
    if (peaks.song !== song || peaks.s0 !== s0 || peaks.per !== per || peaks.d.length !== bars) {
      peaks.song = song; peaks.s0 = s0; peaks.per = per; peaks.d = new Float32Array(bars);
      for (let i = 0; i < bars; i++) { const p = Math.floor(s0 + i * 3 * per); let m = 0; for (let k = 0, n = Math.max(1, 3 * per / 24); k < 24; k++) { const v = Math.abs(song.L[Math.floor(p + k * n)] || 0); if (v > m) m = v; } peaks.d[i] = m; }
    }
    const played = clamp(Math.ceil(now / 3), 0, bars);
    for (const [from, to, c] of [[0, played, INK], [played, bars, ink(0.36)]]) { g.fillStyle = c; g.beginPath(); for (let i = from; i < to; i++) { const y = Math.max(1, peaks.d[i] * mid * 0.96); g.rect(i * 3, mid - y, 2, y * 2); } g.fill(); }
    g.fillStyle = HOT; g.fillRect(now - 1, 0, 2, h);
    g.beginPath(); g.moveTo(now - 7, 0); g.lineTo(now + 7, 0); g.lineTo(now, 10); g.closePath(); g.fill();
  }

  /* what the engine is looking at. Each view gets the canvas, its size, the frame and how long the view has been up */
  const plots = { key: "", song: null, cv: document.createElement("canvas") };
  let fonts = 0; document.fonts?.addEventListener?.("loadingdone", () => { fonts++; });
  const fftB = stereoFFT(1024, true), avgB = new Float64Array(BASS_BINS.length); let mag = null, seenF = -1, seenS = null;
  const VIEWS = {
    hear(g, w, h, f) {
      const n = 2048, end = (f + 1) * CHUNK, m = 6, rows = [[song.L, "left"], [song.R, "right"]], rh = h / 2;
      const per = (w - m) / n, box = CHUNK * per, x1 = w - m;
      g.fillStyle = ink(0.07); g.fillRect(x1 - box, 26, box, h - 34); g.strokeStyle = HOT; g.lineWidth = 2; g.strokeRect(x1 - box, 26, box, h - 34);
      g.strokeStyle = ink(0.13); g.lineWidth = 1; for (let k = 2; k <= 8; k++) { g.beginPath(); g.moveTo(x1 - k * box, 26); g.lineTo(x1 - k * box, h - 8); g.stroke(); }
      rows.forEach(([d, name], r) => {
        const y0 = 26 + (h - 34) * (r + 0.5) / 2, amp = rh * 0.42;
        g.beginPath(); for (let i = 0; i < n; i += 2) { const y = y0 - clamp(d[end - n + i] || 0, -1, 1) * amp; i ? g.lineTo(m + i * per, y) : g.moveTo(m, y); }
        g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke(); label(g, name, m, Math.max(34, y0 - amp * 0.86));
      });
      label(g, "one slice", x1, 16, HOT, "right", 13, 600); label(g, `${(f * CHUNK / SR).toFixed(2)} s${w > 420 ? ` into ${song.title}` : " in"}`, m, 16);
    },
    split(g, w, h, f) {
      const top = 28, bot = h - 30, gap = 18, mid = w * 0.5, end = (f + 1) * CHUNK, nb = BASS_BINS.length;
      /* each bass bin's running average, rebuilt from the half second before this frame */
      if (f !== seenF || song !== seenS) { seenF = f; seenS = song; avgB.fill(0); for (let k = 60; k >= 0; k--) { mag = fftB(song.L, song.R, end - k * CHUNK); for (let j = 0; j < nb; j++) avgB[j] = k === 60 ? mag[j] : avgB[j] * 0.92 + mag[j] * 0.08; } }
      const Y = (v) => bot - (bot - top) * Math.min(1, Math.sqrt(v / loud) * 0.86), bw = (mid - gap) / nb;
      for (let j = 0; j < nb; j++) {
        const x = j * bw, yv = Y(mag[j]), ya = Y(avgB[j]);
        g.fillStyle = ink(0.17); g.fillRect(x + 3, Math.max(yv, ya), bw - 6, bot - Math.max(yv, ya));
        if (mag[j] > avgB[j]) { g.fillStyle = tint(1); g.fillRect(x + 3, yv, bw - 6, ya - yv); }
        g.fillStyle = INK; g.fillRect(x + 1, ya - 1, bw - 2, 2);
      }
      /* treble: how sharply the top end jumped, slice by slice, against the cutoff it has to clear */
      const t0 = mid + gap, tw = w - t0, back = 110, A = song.A, X = (k) => t0 + tw * (1 - k / back), peak = song.flux || (song.flux = Math.max(...A.flux.subarray(Math.max(0, beatF - 160), beatF + 90), ...A.thr.subarray(Math.max(0, beatF - 160), beatF + 90)));
      const V = (v) => bot - (bot - top - 16) * Math.min(1, v / peak), step = tw / back;
      for (let k = back - 1; k >= 0; k--) { const v = A.flux[f - k] || 0, c = A.thr[f - k] || 0; g.fillStyle = v > c && c > 0 ? tint(2) : ink(0.24); g.fillRect(X(k) - step, V(v), Math.max(1, step - 0.6), bot - V(v)); }
      g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); for (let k = back - 1; k >= 0; k--) { const y = V(A.thr[f - k] || 0); k === back - 1 ? g.moveTo(X(k), y) : g.lineTo(X(k), y); } g.stroke();
      g.fillStyle = ink(0.4); g.fillRect(0, bot, mid - gap, 1.5); g.fillRect(t0, bot, tw, 1.5);
      label(g, "Kick and bass", 0, 16, tint(1), "left", 13, 600); label(g, "Hi-hats and snares", t0, 16, tint(2), "left", 13, 600);
      label(g, "0 Hz", 0, h - 10); label(g, "250 Hz", mid - gap, h - 10, DIM, "right"); label(g, w > 520 ? "last half second" : "last 0.6 s", t0, h - 10); label(g, "now", w, h - 10, DIM, "right");
      { const y = V(A.thr[f - back + 2] || 0); const ly = Math.max(top + 14, y - 8); g.fillStyle = "#060608"; g.fillRect(t0, ly - 11, 50, 15); label(g, "cutoff", t0 + 2, ly, INK); }
      const ax = (nb - 0.5) * bw, ay = Y(avgB[nb - 1]);
      if (w > 520) { g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(ax, 46); g.lineTo(ax, ay - 2); g.stroke(); label(g, "average of the last 60 ms", mid - gap, 38, INK, "right"); }
    },
    colour(g, w, h, f, t) {
      const wide = w > 560 || h < 260, u = t, sz = wide ? Math.min(h * 0.82, w * (w > 560 ? 0.44 : 0.4)) : Math.min(h * 0.5, w * 0.62), x0 = 0, y0 = wide ? (h - sz) / 2 : 0;
      g.imageSmoothingEnabled = false;
      const n = 48, k = smooth(u * 1.6);
      g.drawImage(song.img, x0, y0, sz, sz);
      if (k > 0) { g.save(); g.beginPath(); g.rect(x0, y0, sz, sz * k); g.clip(); g.drawImage(song.tiny, 0, 0, n, n, x0, y0, sz, sz); g.restore(); if (k < 1) { g.fillStyle = HOT; g.fillRect(x0, y0 + sz * k - 1, sz, 2); } }
      const c = song.cands.slice(0, 6), names = ["Resting glow", "Bass", "Treble"], order = [1, 2, 0], bar = w > 560 || !wide ? 0.5 : 0.34;
      const px = wide ? sz + w * 0.07 : 0, pw = w - px, sw = pw / 6, sy = wide ? Math.max(y0, 22) : sz + 26, sh = wide ? sz * 0.16 : 26;
      label(g, "Colours on the cover", px, sy - 9);
      c.forEach((q, i) => { const e = spring((u - 0.3 - i * 0.05) * 2.4); g.fillStyle = css(q); g.fillRect(px + i * sw, sy + sh * (1 - e), sw - 5, sh * Math.max(0, e)); });
      const ry = sy + sh + (wide ? sz * 0.13 : 16), rh = ((wide ? y0 + sz : h) - ry) / 3;
      order.forEach((p, r) => {
        const e = spring((u - 0.5 - r * 0.1) * 2.2), y = ry + r * rh, bh = Math.max(12, rh - (wide && h > 260 ? 14 : 7));
        g.fillStyle = css(song.palette[p]); g.fillRect(px, y, Math.max(0, pw * bar * e), bh); label(g, names[p], px + pw * bar + (w > 560 ? 16 : 10), y + bh / 2 + 5, INK, "left", w > 560 ? 16 : 12, 600);
      });
    },
    paint(g, w, h, f) {
      const b = env.bOut[f], t = env.tOut[f], P = player; P.R.render(b, t, env.bw[f], env.tw[f], KNOBS.trebleZone, P.bg, P.c2, P.c3, P.raw);
      const bot = h - 46, top = 30, gap = 14, per = (w - gap * 3) / 197, Y = (v) => bot - (bot - top) * Math.min(1, v / song.top * 0.94);
      SEGMENTS.forEach(([a, z], s) => {
        const x = a * per + s * gap, W = (z - a) * per;
        for (const [d, c] of [[P.R.b, P.c2], [P.R.t, P.c3]]) {
          g.beginPath(); g.moveTo(x, bot); for (let i = a; i < z; i++) g.lineTo(x + (i - a + 0.5) * per, Y(d[i])); g.lineTo(x + W, bot); g.closePath();
          g.fillStyle = css(c, 0.42); g.fill(); g.strokeStyle = css(c); g.lineWidth = 2; g.stroke();
        }
        g.fillStyle = ink(0.4); g.fillRect(x, bot, W, 1.5);
        for (let i = a; i < z; i++) { g.fillStyle = css([lit[i * 3], lit[i * 3 + 1], lit[i * 3 + 2]]); g.fillRect(x + (i - a) * per + 0.4, bot + 8, per - 0.8, 12); }
        label(g, W > 90 ? `Strip ${s + 1}` : `${s + 1}`, x, h - 8);
      });
      const on = (v) => (v > 0.02 ? 1 : 0.65);
      g.globalAlpha = on(b); label(g, "Bass", 0, 16, css(P.c2), "left", 13, 600); g.globalAlpha = on(t); label(g, "Treble", 60, 16, css(P.c3), "left", 13, 600); g.globalAlpha = 1;
    },
    send(g, w, h, f, t) {
      const n = 593, cols = Math.max(20, Math.round(Math.sqrt(n * w / h * 0.62))), rows = Math.ceil(n / cols), top = w > 700 ? 30 : 46, cw = w / cols, ch = (h - top - 8) / rows, L = player.leds, S = lit;
      const px = Math.min(12.5, cw * 0.5, ch * 0.62), words = px > 7.5 && g.getTransform().a > g.canvas.width / w * 0.6, u = t * 1.2;
      g.textAlign = "center"; g.font = `500 ${px}px "IBM Plex Mono", ui-monospace, monospace`;
      for (let i = 0; i < n; i++) {
        const x = (i % cols) * cw, y = top + Math.floor(i / cols) * ch, led = Math.floor((i - 2) / 3), v = i < 2 ? 2 : Math.round((clamp(L[i - 2], 0, 255) / 255) ** 2 * 255), e = spring((u - (i / n) * 0.6) * 2.5);
        if (e <= 0) continue;
        g.fillStyle = i < 2 ? HOT : css([S[led * 3], S[led * 3 + 1], S[led * 3 + 2]]); const s = Math.min(1, e); g.fillRect(x + cw * (1 - s) / 2 + 0.8, y + ch * (1 - s) / 2 + 0.8, (cw - 1.6) * s, (ch - 1.6) * s);
        if (words && e > 0.7) { const q = i < 2 ? [255, 74, 28] : [S[led * 3], S[led * 3 + 1], S[led * 3 + 2]], lum = (q[0] / 255) ** 2.2 * 0.2126 + (q[1] / 255) ** 2.2 * 0.7152 + (q[2] / 255) ** 2.2 * 0.0722; g.fillStyle = lum > 0.18 ? "#050507" : "#fff"; g.fillText(v.toString(16).padStart(2, "0"), x + cw / 2, y + ch / 2 + px * 0.35); }
      }
      label(g, "One packet: 593 bytes", 0, 16, INK, "left", 13, 600); if (w > 700) label(g, "2 for the format and timeout, then red, green, blue for each LED", w, 16, DIM, "right"); else label(g, "2 of setup, then red, green, blue per LED", 0, 34);
    },
    debug(g, w, h, f) {
      const d = g.canvas.width / w, key = [w, h, d, engine, song.id, beatF, fonts].join(), a = DEBUG[0], n = Math.round((DEBUG[1] - a) * HZ), pl = w > 560 ? 128 : 0;
      if (plots.key !== key || plots.song !== song) {
        plots.key = key; plots.song = song; plots.cv.width = g.canvas.width; plots.cv.height = g.canvas.height;
        const q = plots.cv.getContext("2d"); q.setTransform(d, 0, 0, d, 0, 0); VIEWS.curves(q, w, h);
      }
      g.drawImage(plots.cv, 0, 0, w, h);
      g.fillStyle = HOT; g.fillRect(pl + (f - beatF - Math.round(a * HZ)) / n * (w - pl) - 1, 44, 2, h - 44);
    },
    /* everything on the debugger that stays put while the playhead moves */
    curves(g, w, h) {
      const E = engine === "v3" ? env : envOld, raw = song.A, [a, b] = DEBUG, f0 = beatF + Math.round(a * HZ), n = Math.round((b - a) * HZ), pl = w > 560 ? 128 : 0, W = w - pl, top = 44;
      const X = (k) => pl + k / n * W, db = (v) => 20 * Math.log10(Math.max(v, 1e-5)), at = (d, k) => d[clamp(f0 + k, 0, raw.n - 1)];
      const lanes = [
        ["Input level", [[ink(0.75), (k) => (db(at(raw.rmsL, k)) + 60) / 60]]],
        ["Bass drive", [[tint(1), (k) => Math.log10(Math.max(at(E.bDrive, k), 1e-3) / 1e-3) / 3.3]], Math.log10(DZ_B / 1e-3) / 3.3],
        ["Treble drive", [[tint(2), (k) => Math.log10(Math.max(at(E.tDrive, k), 1e-3) / 1e-3) / 3.3]], Math.log10(DZ_T / 1e-3) / 3.3],
        ["Light out", [[tint(1), (k) => at(E.bOut, k)], [tint(2), (k) => at(E.tOut, k)]]]
      ].filter((_, i) => h > 250 || i === 2 || i === 3), lh = (h - top) / lanes.length, stepPx = Math.max(1, Math.floor(n / W / 1.5));
      lanes.forEach(([name, series, dead], i) => {
        const y0 = top + i * lh + (pl ? 5 : 17), H = lh - (pl ? 12 : 21), Y = (v) => y0 + H * (1 - clamp(v, 0, 1));
        g.fillStyle = ink(0.045); g.fillRect(pl, y0, W, H);
        if (dead) { g.strokeStyle = "rgba(248,113,113,.7)"; g.lineWidth = 1; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(pl, Y(dead)); g.lineTo(w, Y(dead)); g.stroke(); g.setLineDash([]); if (H > 34) label(g, "cutoff", w - 6, Y(dead) + 14, DIM, "right", 11.5); }
        for (const [c, fn] of series) { g.beginPath(); for (let k = 0; k <= n; k += stepPx) { const y = Y(fn(k)); k ? g.lineTo(X(k), y) : g.moveTo(X(0), y); } g.strokeStyle = c; g.lineWidth = 1.5; g.stroke(); }
        label(g, name, 0, pl ? y0 + H / 2 + 4 : y0 - 5, INK, "left", pl ? 13 : 11.5);
      });
      const count = (d) => { let c = 0; for (let k = 1; k < n; k++) if (at(d, k) > 0.04 && at(d, k - 1) <= 0.04) c++; return c; }, was = count(envOld.tOut), is = count(env.tOut);
      label(g, w > 560 ? `Treble flashes in these 8 seconds: ${was} in 2.2, ${is} in V3` : `${engine === "v3" ? is : was} treble flashes`, 0, 22, INK, "left", w > 720 ? 14 : 12.5, 600);
    }
  };

  /* a view is full size near its own chapter. On the way to the next one it shrinks into the top left corner while that one
     grows out of the bottom right, so both can be read wherever the scroll stops */
  function drawScope() {
    const [g, w, h] = sized(scope);
    if (!song) { label(g, failed ? "Couldn't load the song. Scroll on, the next part still works." : "Listening to the song…", 0, h / 2, DIM, "left", 14); return; }
    const i = Math.min(LAST, Math.floor(qb)), roll = ramp(0.3, 0.7, qb - i);
    for (const [k, size, x, y] of [[i, 1 - roll, 0, 0], [i + 1, roll, 1, 1]]) {
      if (k > LAST || size < 0.04) continue;
      const z = roll > 0 && roll < 1 ? size * 0.97 : 1;
      g.save(); g.translate(x * w * (1 - z), y * h * (1 - z)); g.scale(z, z); g.globalAlpha = Math.min(1, size * 2.5);
      VIEWS[steps[k].dataset.k](g, w, h, frameAt(head), ramp(-0.8, -0.15, qb - k));   /* the last number: how far the view has built itself up */
      g.restore();
    }
  }

  function setHead(t) { const [a, b] = span(); head = clamp(t, a, b - 0.001); }
  function touchHead(e) { const r = time.getBoundingClientRect(), [a, b] = span(); setHead(a + (e.clientX - r.left) / r.width * (b - a)); held = true; idle = performance.now(); $("rvHint").textContent = ""; }
  let dragging = false;
  time.addEventListener("pointerdown", (e) => { stopHearing(); dragging = true; time.setPointerCapture(e.pointerId); touchHead(e); });
  time.addEventListener("pointermove", (e) => { if (dragging) touchHead(e); });
  for (const n of ["pointerup", "pointercancel"]) time.addEventListener(n, () => { dragging = false; idle = performance.now(); });
  time.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key]; const [a, b] = span();
    if (!d && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault(); stopHearing(); held = true; idle = performance.now(); setHead(d ? head + d / HZ * (e.shiftKey ? 10 : 1) : e.key === "Home" ? a : b);
  });
  function stopHearing() { if (!hearing) return; hearing = false; live.pause(); hearLabel(); }
  function hearLabel() { hear.innerHTML = `<span aria-hidden="true">▶</span> Hear ${kind() === "debug" ? "these 8 seconds" : "this beat"}`; }
  hear.addEventListener("click", async () => {
    if (hearing) { stopHearing(); return; }
    if (!song) return;
    stopRoom(); hearing = true; held = false; const [a] = span(); setHead(a);
    try { live.currentTime = Math.max(0, beatF / HZ + a); await live.play(); if (hearing) hear.innerHTML = '<span aria-hidden="true">■</span> Stop'; } catch (e) { stopHearing(); }
  });
  $("rvAb").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; engine = b.dataset.e; for (const q of $("rvAb").children) q.setAttribute("aria-pressed", String(q === b)); });

  /* styles are written only when their value is new */
  const styled = new Map(), put = (el, prop, v) => { let m = styled.get(el); if (!m) styled.set(el, m = {}); if (m[prop] !== v) { m[prop] = v; el.style.setProperty(prop, v); } };
  /* the words for each chapter hold while it is near, and travel with the scroll */
  function pose() {
    qb = window.__chapters.q(beat);
    const k = Math.round(qb);
    if (k !== step) {
      const was = step >= 0 && kind() === "debug"; step = k;
      steps.forEach((s, i) => { s.inert = i !== k; });
      if (was !== (kind() === "debug")) stopHearing();
      hearLabel();
    }
    steps.forEach((s, i) => { const d = i - qb, a = 1 - ramp(0.36, 0.495, Math.abs(d)); put(s, "opacity", a.toFixed(3)); put(s, "visibility", a > 0 ? "visible" : "hidden"); if (a > 0) put(s, "translate", `0 ${(d * (innerWidth > 900 ? 90 : 26)).toFixed(1)}px`); });
    const ab = ramp(LAST - 0.34, LAST - 0.16, qb); put($("rvAb"), "opacity", ab.toFixed(3)); put($("rvAb"), "visibility", ab > 0.02 ? "visible" : "hidden");
    setHead(head);
  }

  /* ---------------- act three ---------------- */
  const room = new Room($("rvRoom")), roomCv = $("rvRoom"), homes = [new Room($("rvDesk")), new Room($("rvCar"), "car")], au = new Audio(), picks = $("rvPicks");
  au.loop = true; au.preload = "auto";
  for (const q of homes) { q.fixed = true; q.view = 1; }
  const calm = new Calm();
  let mine = null, mEnv = null, mPlay = null, playing = false, silentT = 0, roles = ROLES0.slice(), mode = "independent", knobs = { responsiveness: KNOBS.responsiveness, brightness: KNOBS.brightness }, loadId = 0, ownUrl = "", ownCover = "";
  const status = (s) => { $("rvStatus").textContent = s; };
  const strips = () => new LayoutRenderer(SEGMENTS, room.lines, roles, mode);
  function relight(env2) { if (!mine) return; if (env2) mEnv = envelopes(mine.A, knobs); if (mPlay) mPlay.set(mEnv, strips(), mine.palette, knobs); else mPlay = new Player(mEnv, strips(), mine.palette, knobs); }
  function wear(s) {
    const keep = playing; stopRoom(); mine = s; relight(true); silentT = s.from;
    $("rvArt").src = s.cover; $("rvTitle").textContent = s.title; $("rvArtist").textContent = s.artist;
    [...picks.children].forEach((b, i) => b.setAttribute("aria-pressed", String(s.i === i)));
    showSong(s.img, s.title, s.artist); au.src = s.src; if (keep) startRoom();
  }
  async function choose(i) { const id = ++loadId; status(""); try { const s = await builtIn(i); if (id === loadId) wear(s); } catch (e) { if (id === loadId) status("That song didn't load. Try another one."); } }
  function stopRoom() { if (!playing) return; playing = false; silentT = au.currentTime; au.pause(); $("rvPlay").innerHTML = '<span aria-hidden="true">▶</span> Play'; }
  async function startRoom() {
    if (!mine) return; stopHearing(); window.__rave.rest();
    playing = true; const at = silentT;
    const seek = () => { try { au.currentTime = at; } catch (e) { /* not seekable yet */ } };
    if (au.readyState >= 1) seek(); else au.addEventListener("loadedmetadata", seek, { once: true });
    $("rvPlay").innerHTML = '<span aria-hidden="true">❚❚</span> Pause';
    try { await au.play(); } catch (e) { if (e.name !== "AbortError") stopRoom(); }
  }
  $("rvPlay").addEventListener("click", () => (playing ? stopRoom() : startRoom()));

  /* the cover and names an MP3 carries inside itself (ID3v2.3 and 2.4) */
  function readTags(buf) {
    const d = new Uint8Array(buf), out = {}; if (d[0] !== 73 || d[1] !== 68 || d[2] !== 51 || d[3] < 3) return out;
    const sync = (o) => (d[o] << 21) | (d[o + 1] << 14) | (d[o + 2] << 7) | d[o + 3], plain = (o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
    const end = Math.min(d.length, 10 + sync(6)); let o = 10; if (d[5] & 64) o += d[3] === 4 ? sync(10) : plain(10) + 4;
    const text = (a, b, enc) => new TextDecoder(["latin1", "utf-16", "utf-16be", "utf-8"][enc] || "latin1").decode(d.subarray(a, b)).replace(/\0+$/, "").split("\0")[0].trim();
    while (o + 10 < end && d[o]) {
      const id = String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]), n = d[3] === 4 ? sync(o + 4) : plain(o + 4), s = o + 10, e = s + n; if (!n || e > end) break;
      if (id === "TIT2") out.title = text(s + 1, e, d[s]); if (id === "TPE1") out.artist = text(s + 1, e, d[s]);
      if (id === "APIC" && !out.cover) {
        let q = s + 1; const wide = d[s] === 1 || d[s] === 2; const m0 = q; while (q < e && d[q]) q++; const mime = text(m0, q, 0); q += 2;
        if (wide) { while (q + 1 < e && (d[q] || d[q + 1])) q += 2; q += 2; } else { while (q < e && d[q]) q++; q++; }
        if (q < e) out.cover = new Blob([d.slice(q, e)], { type: mime.includes("/") ? mime : "image/jpeg" });
      }
      o = e;
    }
    return out;
  }
  async function takeSong(file) {
    const id = ++loadId;
    if (file.size > 120e6) { status("That file is too big for the browser. Try one under 120 MB."); return; }
    status("Reading your song…");
    try {
      const buf = await file.arrayBuffer(), tags = readTags(buf), pcm = await decode(buf); if (id !== loadId) return;
      if (pcm.L.length > SR * 60 * 15) { status("Songs up to 15 minutes work best. Try a shorter one."); return; }
      if (pcm.L.length < SR) { status("That clip is too short to analyse. Try one over a second long."); return; }
      const A = await analyseOff(pcm.L, pcm.R, (p) => { if (id === loadId) status(`Analysing your song, ${Math.round(p * 100)}%`); }); if (id !== loadId) return;
      let look = null, cover = mine ? mine.cover : window.__rave.tracks[0].cover, note = "No cover inside that file, so it's using the last one. Add yours with Change the cover.";
      if (tags.cover) { const u = URL.createObjectURL(tags.cover); try { look = coloursOf(await loadImg(u)); if (ownCover) URL.revokeObjectURL(ownCover); cover = ownCover = u; note = ""; } catch (e) { URL.revokeObjectURL(u); } }
      if (!look) look = mine ? { img: mine.img, cands: mine.cands, palette: mine.palette } : coloursOf(await loadImg(cover));
      if (id !== loadId) return;
      const old = ownUrl; ownUrl = URL.createObjectURL(file);
      wear({ i: -1, title: tags.title || file.name.replace(/\.[^.]+$/, ""), artist: tags.artist || "Your song", src: ownUrl, cover, from: 0, A, ...look });
      if (old) URL.revokeObjectURL(old);
      status(note); startRoom();
    } catch (e) { if (id === loadId) status("Your browser couldn't read that file. MP3, WAV and M4A usually work."); }
  }
  async function takeCover(file) {
    if (!mine) return; const u = URL.createObjectURL(file);
    try { const look = coloursOf(await loadImg(u)); mine = { ...mine, ...look, cover: u }; if (ownCover) URL.revokeObjectURL(ownCover); ownCover = u; $("rvArt").src = u; showSong(mine.img, mine.title, mine.artist); relight(false); status(""); }
    catch (e) { URL.revokeObjectURL(u); status("That image didn't open. Try a JPG or PNG."); }
  }
  $("rvSong").addEventListener("change", (e) => { if (e.target.files[0]) takeSong(e.target.files[0]); e.target.value = ""; });
  $("rvCover").addEventListener("change", (e) => { if (e.target.files[0]) takeCover(e.target.files[0]); e.target.value = ""; });
  let over = 0;
  yours.addEventListener("dragenter", (e) => { e.preventDefault(); over++; yours.classList.add("drop"); });
  yours.addEventListener("dragover", (e) => e.preventDefault());
  yours.addEventListener("dragleave", () => { if (--over <= 0) { over = 0; yours.classList.remove("drop"); } });
  yours.addEventListener("drop", (e) => {
    e.preventDefault(); over = 0; yours.classList.remove("drop");
    const fs = [...e.dataTransfer.files], a = fs.find((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|flac|wav|ogg)$/i.test(f.name)), c = fs.find((f) => f.type.startsWith("image/"));
    if (a) takeSong(a).then(() => c && takeCover(c)); else if (c) takeCover(c); else status("Drop a song or a cover image.");
  });

  function pickStrip(s) {
    room.active = s; $("rvStripName").textContent = `${room.L.names[s]} reacts to`;
    [...$("rvStrips").children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === s)));
    for (const b of $("rvRoles").children) b.setAttribute("aria-pressed", String(b.dataset.r === roles[s]));
  }
  function nameStrips() { [...$("rvStrips").children].forEach((b, i) => { b.textContent = room.L.names[i]; }); }
  for (let i = 0; i < SEGMENTS.length; i++) { const b = document.createElement("button"); b.type = "button"; b.addEventListener("click", () => pickStrip(i)); $("rvStrips").appendChild(b); }
  nameStrips();
  const MODES = { independent: "Every strip beats from its own middle.", overlay: "Where two strips meet, the light carries round the corner.", continuous: "All four act as one long strip." };
  $("rvModeNote").textContent = MODES[mode];
  function moved() { $("rvReset").hidden = false; $("rvTip").hidden = true; relight(false); }
  $("rvReset").addEventListener("click", () => { place(room.name); roomCv.focus(); });
  roomCv.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); const end = e.shiftKey ? 0 : 1, [x, y] = room.ends(room.active)[end]; room.move(room.active, end, x + d[0] * 14, y + d[1] * 14, true); moved();
  });
  $("rvSkip").addEventListener("click", () => { const y = spots.get(yours)[0]; if (window.__scrollToY && !still) window.__scrollToY(y, { dur: 1100 }); else scrollTo({ top: y, behavior: "instant" }); });
  function place(name) {
    room.use(name); nameStrips(); $("rvReset").hidden = true; $("rvTip").hidden = false; pickStrip(room.active); relight(false);
    for (const b of document.querySelectorAll(".rv-where button")) b.setAttribute("aria-pressed", String(b.dataset.l === name));
  }
  document.querySelector(".rv-where").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || b.dataset.l === room.name) return; swapT = performance.now(); swapTo = b.dataset.l; if (still) { place(swapTo); swapTo = ""; } });
  let swapT = 0, swapTo = "";
  $("rvRoles").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; roles[room.active] = b.dataset.r; pickStrip(room.active); relight(false); });
  $("rvModes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; for (const q of $("rvModes").children) q.setAttribute("aria-pressed", String(q === b)); $("rvModeNote").textContent = MODES[mode]; relight(false); });
  /* the knob's useful range is bunched near zero, so the slider spends most of its travel there */
  const resp = $("rvResp"), glow = $("rvGlow"); resp.value = Math.cbrt(KNOBS.responsiveness); glow.value = KNOBS.brightness;
  resp.addEventListener("input", () => { knobs.responsiveness = resp.value ** 3; relight(true); });
  glow.addEventListener("input", () => { knobs.brightness = +glow.value; relight(false); });

  let grab = null;
  const local = (e) => { const r = roomCv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  roomCv.addEventListener("pointerdown", (e) => {
    const p = local(e), q = room.pick(...p, e.pointerType === "touch" ? 26 : 14);
    if (!q) return;
    pickStrip(q.s); if (q.end >= 0) { grab = q; roomCv.setPointerCapture(e.pointerId); }
  });
  roomCv.addEventListener("pointermove", (e) => {
    const p = local(e);
    if (grab) { room.move(grab.s, grab.end, ...p); moved(); return; }
    const q = room.pick(...p); room.hover = q ? q.s : -1; roomCv.style.cursor = q ? (q.end >= 0 ? "grab" : "pointer") : "";
  });
  for (const n of ["pointerup", "pointercancel"]) roomCv.addEventListener(n, () => { grab = null; });
  roomCv.addEventListener("touchstart", (e) => { if (grab) e.preventDefault(); }, { passive: false });
  roomCv.addEventListener("touchmove", (e) => { if (grab) e.preventDefault(); }, { passive: false });

  /* where the four acts sit on the page, measured when the layout changes rather than on every frame */
  const spots = new Map();
  const measure = () => { for (const el of [rave, beat, yours, lives]) { const q = el.getBoundingClientRect(); spots.set(el, [q.top + scrollY, q.height]); } };
  const topOf = (el) => spots.get(el)[0] - scrollY, endOf = (el) => topOf(el) + spots.get(el)[1];
  { const ro = new ResizeObserver(measure); for (const el of [rave, beat, yours, lives]) ro.observe(el); addEventListener("resize", measure); measure(); }

  /* ---------------- the lights between the acts ---------------- */
  const fx = $("rvFx"), dock = $("rvStrip"), halo = document.createElement("canvas"); halo.width = 197; halo.height = 1;
  const hg = halo.getContext("2d"), hd = hg.createImageData(197, 1), buf = new Float64Array(591), softMask = document.createElement("canvas"), sg = softMask.getContext("2d");
  let up = 0, fold = 0, enter = 0, fxOn = false, from = null;
  const stag = (u, i, k = 0.35) => smooth((u - (i / 197) * k) / (1 - k));
  function stripAt(i) {
    /* docked where act two keeps it, even while act two is still on its way up */
    const r = dock.getBoundingClientRect(), s = beat.firstElementChild.getBoundingClientRect(), b = beat.getBoundingClientRect();
    const y = b.top > 0 ? r.top - s.top : r.top; return [r.left + (i + 0.5) / 197 * r.width, y + r.height / 2, r.width];
  }
  function drawFx() {
    /* every light is where the scroll says: in the car, on its way out of it, docked, or on its way into the room */
    const cabin = window.__cabin, vh = innerHeight, top = topOf(yours) / vh;
    up = cabin ? cabin.liftOf(window.__chapters.q(rave)) : +(topOf(beat) < vh);
    const w = 0.95 - top; fold = clamp(w / 0.6, 0, 1); enter = clamp((w - 0.6) / 0.3, 0, 1);
    const need = up > 0 && fold < 1; room.show = clamp((fold - 0.75) * 4, 0, 1);
    if (!need) { fxKey = ""; if (fxOn) { fxOn = false; sized(fx, 1); } return; }
    fxOn = true;
    const src = player && song ? lit : null, frozen = cabin && cabin.show;
    if (up >= 1 && fold <= 0 && src) {
      let sum = 0; for (let i = 0; i < 591; i++) sum = (sum * 31 + (src[i] | 0)) | 0;
      const r = dock.getBoundingClientRect(), key = `${sum},${r.left},${r.top},${r.width},${beat.getBoundingClientRect().top > 0},${innerWidth},${innerHeight}`;
      if (key === fxKey) return; fxKey = key;
    } else fxKey = "";
    const [g] = sized(fx, 1);
    for (let i = 0; i < 197; i++) for (let c = 0; c < 3; c++) { const a = frozen ? [frozen.rs, frozen.gs, frozen.bs][c][i] : 0, o = i * 3 + c; buf[o] = src ? (up < 1 ? lerp(a, src[o], up) : src[o]) : a; }
    if (up < 1 && cabin) from = cabin.leds();
    const w0 = stripAt(0)[2], base = stripAt(0), docked = up >= 1 && fold <= 0;
    if (up > 0.7 && fold < 0.3) {
      for (let i = 0; i < 197; i++) { for (let c = 0; c < 3; c++) hd.data[i * 4 + c] = buf[i * 3 + c]; hd.data[i * 4 + 3] = 255; } hg.putImageData(hd, 0, 0);
      const W = Math.round(w0 / 4), H = 24; if (softMask.width !== W) { softMask.width = W; softMask.height = H; }
      sg.globalCompositeOperation = "copy"; sg.drawImage(halo, 0, 0, W, H); sg.globalCompositeOperation = "destination-in";
      const q = sg.createLinearGradient(0, 0, 0, H); for (const [p, a] of [[0, 0], [0.3, 0.22], [0.5, 1], [0.7, 0.22], [1, 0]]) q.addColorStop(p, `rgba(0,0,0,${a})`); sg.fillStyle = q; sg.fillRect(0, 0, W, H);
      g.globalAlpha = 0.75 * smooth((up - 0.7) / 0.3) * (1 - smooth(fold / 0.3)); g.drawImage(softMask, base[0] - w0 / 394, base[1] - 38, w0, 76); g.globalAlpha = 1;
    }
    const rr = roomCv.getBoundingClientRect(), pitch = w0 / 197, size = Math.min(8, pitch * 0.72);
    for (let i = 0; i < 197; i++) {
      let [x, y] = stripAt2(i, base, w0);
      if (!docked) {
        if (up < 1 && from) { const u = stag(up, i), a = from[i]; const arc = Math.sin(u * Math.PI) * -innerHeight * 0.1; x = lerp(a[0], x, u); y = lerp(a[1], y, u) + arc; }
        if (fold > 0) { const u = stag(fold, i), p = room.ledPoint(i); y = lerp(y, rr.top + p[1], u) - Math.sin(u * Math.PI) * innerHeight * 0.08; x = lerp(x, rr.left + p[0], u); }
      }
      const fade = 1 - room.show; g.fillStyle = css([buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]], fade); g.fillRect(x - size / 2, y - size / 2, size, size);
    }
  }
  const stripAt2 = (i, base, w) => [base[0] + i / 197 * w, base[1]];

  /* ---------------- the loop ---------------- */
  for (const t of window.__rave.tracks) { const b = document.createElement("button"); b.type = "button"; b.className = "rv-pick"; b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", `${t.title}, ${t.artist}`); b.innerHTML = `<img src="${t.cover}" alt="" loading="lazy">`; b.addEventListener("click", () => choose([...picks.children].indexOf(b))); picks.appendChild(b); }
  pickStrip(0);
  if (!window.__cabin) rave.style.setProperty("--h", "100vh");   /* no 3D here: the title stands alone, with nothing to scroll through */
  const onScreen = (el) => endOf(el) > 0 && topOf(el) < innerHeight;
  const acts = [$("rvSteps"), scope.parentElement, time.parentElement];
  const drawn = { q: -1, song: null, look: "", now: "", f: -1, px: -1 };
  let odd = 0, rest = 0, fxKey = "";
  let last = 0, awake = false, woke = 0, countAt = 0, turn = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (pv && pv.k > 0) { if (awake) { awake = false; stopHearing(); stopRoom(); } return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!awake) { awake = true; woke = now; }
    const cabin = window.__cabin, nearBeat = topOf(beat) < innerHeight * 3;
    /* get the beat ready while the visitor is still in the cabin; if they jump straight here, follow any song */
    const t = cabin ? cabin.track : 0;
    if (!failed && ((cabin && now - woke > 600 && window.__chapters.q(rave) > 0.3) || nearBeat) && loading !== t && (!onScreen(beat) || loading < 0)) followSong(t);
    const b = onScreen(beat), y = onScreen(yours);
    if (hearing && !b) stopHearing();
    const h = onScreen(lives); if (playing && !y && !h) stopRoom();
    if (song && (b || up > 0)) {
      pose();
      const [a, z] = span();
      if (hearing) { setHead(live.currentTime - beatF / HZ); if (live.currentTime - beatF / HZ >= z - 0.02 || live.ended) { stopHearing(); } }
      else if (held) { if (!dragging && now - idle > 6000 && document.activeElement !== time) held = false; }
      else if (!still && b) { head += dt * (z - a > 2 ? 0.5 : SLOW * (0.3 + 0.7 * Math.min(1, Math.abs(head - (step < 2 ? onset : 0)) / 0.07)));   /* lingers where this step has the most to show: the kick itself, or the light it made */ if (head > z - 0.01) head = a; }
      expose(player.at(frameAt(head)), lit);
    }
    if (b) {
      /* the strip is already waiting; the words join it once they can't slide under it */
      const near = (1 - ramp(0.06, 0.28, topOf(beat) / innerHeight)).toFixed(3); for (const el of acts) put(el, "opacity", near);
      const g = window.__gfx, spare = kind() === "debug" && (g.touch || g.level > 0) && (odd ^= 1) && !dragging && qb === drawn.q;   /* the debugger's playhead runs at half rate on tablets and slow machines */
      if (!spare) {
        const same = drawn.q === qb && drawn.song === song && drawn.look === (drawn.now = [engine, g.level, fonts, failed, innerWidth, innerHeight, scope.clientWidth, scope.clientHeight].join()), f = song ? frameAt(head) : 0, px = song ? Math.round((head - span()[0]) / (span()[1] - span()[0]) * time.clientWidth * 2) : 0;
        if (!same || px !== drawn.px) drawTime();
        if (!same || f !== drawn.f) drawScope();
        drawn.q = qb; drawn.song = song; drawn.look = drawn.now; drawn.f = f; drawn.px = px;
      }
      if (song) { const ms = Math.round(head * 1000); clock.textContent = kind() === "debug" ? `${(head - span()[0]).toFixed(1)} s of 8 s` : Math.abs(ms) < 4 ? "the light peaks here" : `${Math.abs(ms)} ms ${ms < 0 ? "before" : "after"} the peak`; if (now - countAt > 250) { countAt = now; const [a, z] = span(); time.setAttribute("aria-valuenow", String(Math.round((head - a) / (z - a) * 100))); time.setAttribute("aria-valuetext", clock.textContent); } }
    }
    if (topOf(yours) < innerHeight * 1.5 && !mine && !loadId) choose(loading >= 0 ? loading : cabin ? cabin.track : 0);
    drawFx();
    if ((y || h) && mPlay) {
      if (playing) silentT = au.currentTime; else if (!still) { silentT += dt; if (silentT > mine.A.n / HZ - 0.2) silentT = mine.from; }
      shine.set(calm.apply(expose(mPlay.at(Math.floor(silentT * HZ)), shine), dt, still)); $("rvProg").style.scale = `${clamp(silentT * HZ / mine.A.n, 0, 1).toFixed(4)} 1`;
    }
    if (h) homes[turn ^= 1].draw(shine);   /* one room a frame is plenty */
    if (y) {
      room.view = smooth(enter);
      if (swapTo) { const u = (now - swapT) / 700; if (u > 0.5 && room.name !== swapTo) place(swapTo); room.view = smooth(enter) * (1 - Math.sin(clamp(u, 0, 1) * Math.PI)); if (u >= 1) swapTo = ""; }
      /* on tablets and slow machines a settled room is redrawn every other frame, and a moving one too if the machine is struggling */
      const g = window.__gfx, calmNow = enter === room.was && !swapTo && !grab; room.was = enter;
      if (g.level > 0 && !grab || g.touch && calmNow ? (rest ^= 1) : true) room.draw(shine);
    }

  }
  requestAnimationFrame(frame);
  addEventListener("pagehide", () => { live.pause(); au.pause(); });
}
