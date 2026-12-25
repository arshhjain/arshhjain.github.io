/* Moving between pages when a project page was loaded on its own address (a shared link, a reload). From the home page
   there is no page change at all: js/index.js opens the project in place. */
(() => {
  "use strict";
  if (window.__pv) return;   /* running inside the home page */
  const IDS = ["lecturelens", "turbine", "f1", "rave", "cad"];
  /* A project opened from the home page shares its history with it, so stepping back to "/" from a reloaded project page
     only changes the address. Load what the address says. */
  if (!window.__index && window.parent === window) {
    const born = location.pathname, st = history.state;
    if (st && st.p) {
      /* the browser would put back the home page's scroll position here, not the project's */
      history.scrollRestoration = "manual";
      const put = () => window.scrollTo({ top: st.at || 0, behavior: "instant" });
      put(); window.addEventListener("load", () => { put(); requestAnimationFrame(put); });
      const note = () => { if (location.pathname === born && history.state && history.state.at !== Math.round(scrollY)) history.replaceState({ p: st.p, at: Math.round(scrollY) }, ""); };
      let t = 0;
      window.addEventListener("load", () => setTimeout(() => {
        window.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(note, 250); }, { passive: true });
        window.addEventListener("pagehide", note);
      }, 100));
    }
    window.addEventListener("popstate", () => {
      if (location.pathname === born) return;
      /* tells the home page which project to come back to */
      try { sessionStorage.setItem("ix-back", idOf(born)); } catch (e) { /* storage off */ }
      location.reload();
    });
  }
  const here = document.body.dataset.id || "home", root = document.documentElement, ix = window.__index;
  const idOf = (url) => {
    const seg = new URL(url, location.origin).pathname.split("/").filter(Boolean);
    if (!seg.length || seg[0] === "index.html") return "home";
    return seg.length === 1 && IDS.includes(seg[0]) ? seg[0] : "";
  };
  const hash = location.hash.slice(1);
  /* links to the old one-page sections go to the pages that replaced them */
  if (here === "home" && IDS.includes(hash)) { location.replace(hash + "/"); return; }

  const refId = () => {
    const act = window.navigation && navigation.activation, prev = (act && act.from && act.from.url) || document.referrer;
    return prev && new URL(prev).origin === location.origin ? idOf(prev) : "";
  };
  if (here === "home" && ix && hash === "projects" && IDS.includes(refId())) {
    history.replaceState(null, "", location.pathname);
    ix.arrive(refId());
  } else if (here === "home" && ix) {
    let back = "";
    try { back = sessionStorage.getItem("ix-back") || ""; sessionStorage.removeItem("ix-back"); } catch (e) { /* storage off */ }
    if (IDS.includes(back)) {
      history.scrollRestoration = "manual";
      ix.arrive(back);
      window.addEventListener("load", () => { ix.arrive(back); setTimeout(() => { history.scrollRestoration = "auto"; }, 300); });
    }
  }

  const visible = (el) => { const r = el.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); };
  let named = [];
  function name(list) {
    named.forEach((el) => { el.style.viewTransitionName = ""; });
    named = [];
    for (const [el, n] of list) if (el) { el.style.viewTransitionName = n; named.push(el); }
  }
  function pageNames() {
    const sticky = document.querySelector(".project .pin > .sticky"), foot = document.querySelector(".project .sheet-foot");
    if (!sticky) return [];
    if (visible(sticky) < visible(foot)) return [];
    const h = sticky.querySelector(".sheet-head h3");
    return [[h && h.offsetParent && visible(h) > 0 ? h : null, "title"]];
  }
  const homeNames = (id) => (ix && id ? [[ix.title(id), "title"]] : []);
  window.addEventListener("pageswap", (e) => {
    if (e.viewTransition) for (const p of [e.viewTransition.ready, e.viewTransition.finished, e.viewTransition.updateCallbackDone]) p.catch(() => {});   /* a page without transitions on the other side cancels it */
    if (!e.viewTransition || !e.activation || !e.activation.entry) return;
    const to = idOf(e.activation.entry.url);
    name(here === "home" ? homeNames(IDS.includes(to) ? to : "") : to === "home" ? pageNames() : []);
  });
  window.addEventListener("pagereveal", (e) => {
    if (!e.viewTransition) return;
    e.viewTransition.ready.catch(() => {});
    const from = refId();
    if (here === "home") name(homeNames(IDS.includes(from) ? from : ""));
    else if (from === "home") name(pageNames());
    else if (from) root.classList.add("vt-next");
    e.viewTransition.finished.catch(() => {}).then(() => { name([]); root.classList.remove("vt-next"); });
  });
})();
