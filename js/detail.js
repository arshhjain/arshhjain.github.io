/* Deep dives (/lecturelens/geek/ and friends). "Back to the project" returns to the exact spot the visitor left, by going
   back in the browser's history. Opened any other way (a shared link, a new tab) it is an ordinary link. */
(() => {
  "use strict";
  const project = new URL("../", location.href).pathname;
  const from = document.referrer && new URL(document.referrer);
  const cameFrom = !!from && from.origin === location.origin && from.pathname === project;
  /* jumps to a sheet on this page add history entries of their own, so count how many there are to step over */
  let depth = history.state && history.state.deep ? history.state.deep : 1;
  history.replaceState({ deep: depth }, "");
  window.addEventListener("hashchange", () => {
    if (history.state && history.state.deep) depth = history.state.deep;
    else history.replaceState({ deep: ++depth }, "");
  });
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a || a.target || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.pathname !== project || a.origin !== location.origin || !cameFrom || history.length <= depth) return;
    e.preventDefault(); history.go(-depth);
  });

  /* the hints on the figures say what a finger can do */
  if (matchMedia("(hover: none)").matches) for (const el of document.querySelectorAll(".try")) el.textContent = el.textContent.replace(/HOVER/g, "TAP").replace(/Hover/g, "Tap").replace(/hover/g, "tap").replace(/CLICK/g, "TAP").replace(/Click/g, "Tap").replace(/click/g, "tap");

  /* words shorter than the window can wait beside a taller figure */
  const fit = () => { for (const c of document.querySelectorAll(".sheet-body:not(.single) > .copy")) c.classList.toggle("stay", c.offsetHeight < innerHeight - 110); };
  fit(); addEventListener("resize", fit); if (document.fonts) document.fonts.ready.then(fit);

  /* the top bar shows which sheet is being read; a sheet that isn't in the bar marks nothing */
  const marks = [...document.querySelectorAll(".topbar nav a")].map((a) => ({ a, el: document.getElementById(a.hash.slice(1)) })).filter((m) => m.el);
  const sheets = [...document.querySelectorAll(".sheet")];
  let now = null, raf = 0;
  const look = () => {
    raf = 0;
    const cur = sheets.findLast((s) => s.getBoundingClientRect().top <= innerHeight * 0.4) || null;
    if (cur === now) return;
    now = cur;
    for (const m of marks) if (m.el === cur) m.a.setAttribute("aria-current", "true"); else m.a.removeAttribute("aria-current");
  };
  addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(look); }, { passive: true });
  look();
})();
