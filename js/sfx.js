/* Site sounds: a handful of short, quiet, physical sounds, synthesised with Web Audio (no files to load).
   Off until the visitor turns them on with the SOUND switch in the top bar; the choice is remembered.
   One sound per real event, never on hover or scroll ticks:
     pencil stroke   the exploded view drawing itself (hero)
     paper slide     a project sheet stepping to its next state
     pencil scratch  the "not" being written into "Form not over function"
     scanner beep    the drone locking on in the turbine sheet
     cache chime     a LectureLens cache hit (at most one every 1.6 s)
     car pass        an F1 race settling on the lap chart
   Rave Mode's music has its own switch and is not touched here. */
(() => {
  const btn = document.getElementById("sfxBtn");
  let ctx = null, master = null, noiseBuf = null;
  let on = false;
  try { on = localStorage.getItem("sfx") === "on"; } catch (e) { /* storage blocked */ }

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function noise(t, dur, { type = "bandpass", f = 3000, q = 1, f2 = null, gain = 0.2, attack = 0.01, release = null, rate = 1 } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = rate;
    const flt = ctx.createBiquadFilter();
    flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (release ?? dur));
    src.connect(flt).connect(g).connect(master);
    src.start(t, Math.random() * 1.5, dur + 0.05);
    return g;
  }
  function tone(t, dur, { type = "sine", f = 880, f2 = null, gain = 0.1, attack = 0.005 } = {}) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  const SOUNDS = {
    /* graphite dragged across paper: band-passed noise with a slow wobble in pressure */
    pencil(t) {
      const g = noise(t, 0.34, { f: 4200, f2: 3000, q: 2.2, gain: 0.12, attack: 0.03 });
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 23; lg.gain.value = 0.04;
      lfo.connect(lg).connect(g.gain);
      lfo.start(t); lfo.stop(t + 0.4);
    },
    /* a sheet sliding off the stack: soft low swell, a little air on top */
    paper(t) {
      noise(t, 0.26, { type: "lowpass", f: 900, f2: 2400, q: 0.7, gain: 0.16, attack: 0.07 });
      noise(t + 0.04, 0.2, { f: 6500, q: 1.5, gain: 0.03, attack: 0.05 });
    },
    /* three quick strokes: the hand writing "not" */
    scratch(t) {
      [0, 0.09, 0.2].forEach((dt, i) => noise(t + dt, 0.07, { f: 5200 - i * 500, q: 3, gain: 0.11, attack: 0.008 }));
    },
    /* targeting beep: two short pips, then a rising lock tone */
    scan(t) {
      tone(t, 0.06, { type: "square", f: 1760, gain: 0.025 });
      tone(t + 0.11, 0.06, { type: "square", f: 1760, gain: 0.025 });
      tone(t + 0.24, 0.22, { f: 1320, f2: 2640, gain: 0.05 });
    },
    /* cache hit: a small two-note bell */
    chime(t) {
      tone(t, 0.32, { f: 1568, gain: 0.05 });
      tone(t + 0.07, 0.38, { f: 2349, gain: 0.04 });
      tone(t, 0.25, { f: 3136, gain: 0.012 });
    },
    /* a car going past: buzzy tone with a Doppler drop, filtered, swelling and fading */
    pass(t) {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator();
      o.type = "sawtooth"; o2.type = "sawtooth";
      o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(205, t + 0.9);
      o2.frequency.setValueAtTime(333, t); o2.frequency.exponentialRampToValueAtTime(207, t + 0.9);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(700, t); lp.frequency.linearRampToValueAtTime(1600, t + 0.4); lp.frequency.linearRampToValueAtTime(500, t + 0.95);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.38);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
      o.connect(lp); o2.connect(lp); lp.connect(g).connect(master);
      o.start(t); o2.start(t); o.stop(t + 1.05); o2.stop(t + 1.05);
      noise(t + 0.25, 0.5, { f: 1200, q: 0.8, gain: 0.04, attack: 0.15 });
    },
    /* the switch itself */
    click(t) {
      noise(t, 0.03, { f: 2800, q: 4, gain: 0.12, attack: 0.002 });
      tone(t, 0.04, { f: 1200, gain: 0.03, attack: 0.002 });
    }
  };

  const last = {};
  function play(name, minGap = 0) {
    if (!on || document.hidden) return;
    if (!ensureCtx()) return;
    if (ctx.state === "suspended") ctx.resume();
    const now = performance.now();
    if (minGap && last[name] && now - last[name] < minGap) return;
    last[name] = now;
    SOUNDS[name](ctx.currentTime + 0.01);
  }
  window.__sfx = { play };

  /* ---------- switch ---------- */
  function render() {
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(on));
    btn.querySelector(".sound-label").textContent = on ? "SOUND: ON" : "SOUND: OFF";
  }
  if (btn) {
    btn.addEventListener("click", () => {
      on = !on;
      try { localStorage.setItem("sfx", on ? "on" : "off"); } catch (e) { /* storage blocked */ }
      render();
      if (on) { ensureCtx(); ctx.resume(); play("click"); }
    });
    render();
  }
  /* a remembered "on" still needs a gesture before the browser lets audio start */
  const unlock = () => { if (on && ensureCtx() && ctx.state === "suspended") ctx.resume(); };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);

  /* ---------- hooks: watch the page's own state, so no other script needs to know about sound ---------- */
  const hero = document.getElementById("hero");
  if (hero) {
    let wasOpen = false;
    new MutationObserver(() => {
      const x = parseFloat(hero.style.getPropertyValue("--x")) || 0;
      if (!wasOpen && x > 0.08) { wasOpen = true; play("pencil"); setTimeout(() => play("pencil"), 380); }
      else if (wasOpen && x < 0.02) wasOpen = false;
    }).observe(hero, { attributes: true, attributeFilter: ["style"] });
  }

  /* sheet steppers: their counter changes exactly once per state, whether the visitor scrolled or clicked */
  const watchSteppers = () => {
    document.querySelectorAll(".stepper .step-count b").forEach((b) => {
      if (b.dataset.sfx) return;
      b.dataset.sfx = "1";
      let prev = b.textContent;
      new MutationObserver(() => {
        if (b.textContent !== prev) { prev = b.textContent; play("paper", 250); }
      }).observe(b, { childList: true, characterData: true, subtree: true });
    });
  };
  watchSteppers();
  window.addEventListener("load", watchSteppers);

  const principle = document.getElementById("principle");
  if (principle) {
    const mo = new MutationObserver(() => {
      if (principle.classList.contains("in")) { setTimeout(() => play("scratch"), 520); mo.disconnect(); }
    });
    mo.observe(principle, { attributes: true, attributeFilter: ["class"] });
  }

  const scanCap = document.querySelectorAll("#turbine .tb-cap")[2];
  if (scanCap) {
    let had = scanCap.classList.contains("more");
    new MutationObserver(() => {
      const has = scanCap.classList.contains("more");
      if (has && !had) play("scan");
      had = has;
    }).observe(scanCap, { attributes: true, attributeFilter: ["class"] });
  }

  const hits = document.getElementById("llHits");
  if (hits) {
    let prev = hits.textContent;
    new MutationObserver(() => {
      const n = parseInt(hits.textContent, 10) || 0, p = parseInt(prev, 10) || 0;
      prev = hits.textContent;
      if (n > p) play("chime", 1600);
    }).observe(hits, { childList: true, characterData: true, subtree: true });
  }

  const f1 = document.getElementById("f1Chart");
  if (f1) {
    let had = f1.classList.contains("settled");
    new MutationObserver(() => {
      const has = f1.classList.contains("settled");
      if (has && !had) play("pass");
      had = has;
    }).observe(f1, { attributes: true, attributeFilter: ["class"] });
  }
})();
