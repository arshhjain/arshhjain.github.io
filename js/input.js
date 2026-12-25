/* How the site is being used right now, for the outlines and the drags. Shared by every page. */
(() => {
  "use strict";
  const root = document.documentElement;
  let host = null; try { if (window.parent !== window) host = window.parent.document.documentElement; } catch (e) { /* framed by another site */ }
  /* html.keys: the keyboard is in use, so the focus outline is worth showing. A project runs in a frame of the home page,
     and the home page has to know too, because the focus goes back to it when the project closes. */
  const keys = (on) => { root.classList.toggle("keys", on); if (host) host.classList.toggle("keys", on); };
  window.addEventListener("keydown", (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) keys(true); }, true);
  window.addEventListener("pointerdown", () => keys(false), true);

  /* anything that is dragged: no text gets selected on the way, and no picture or link is dragged off in its place */
  const DRAG = ".td-card, .f1w-knob, .cx-grip, #cadCanvas, #rvRoom, #rvTime, #f1Chart, #f1wBars, .ruler, #lpSvg, .lbl, .thr, .mc, .cb-track, input[type=range]";
  const hold = (on) => root.classList.toggle("dragging", on);
  window.addEventListener("pointerdown", (e) => { if (e.isPrimary && !e.button && e.target.closest && e.target.closest(DRAG)) hold(true); }, true);
  for (const n of ["pointerup", "pointercancel", "blur"]) window.addEventListener(n, () => hold(false), true);
  /* inside a drawing, a press would start selecting its labels; the focus that press would have given is given by hand */
  document.addEventListener("mousedown", (e) => { const d = e.target.closest && e.target.closest("svg.ruler, #lpSvg, .lbl, .thr, .mc, #f1Chart"); if (d) { e.preventDefault(); if (d.tabIndex >= 0) d.focus({ preventScroll: true }); } });
  document.addEventListener("dragstart", (e) => { if (e.target.closest && e.target.closest("img, svg, canvas, #projects, " + DRAG)) e.preventDefault(); });
})();
