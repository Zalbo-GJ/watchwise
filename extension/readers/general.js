// General reader for sites the user switched on: sends title clues to the
// service worker. Top frame only. Classic script, loaded after parse.js.
(function () {
  const W = (globalThis.Watchwise = globalThis.Watchwise || {});

  // Candidate strings, most specific first. Pure apart from reading the page.
  function buildCandidates(env) {
    const out = [];
    const add = (s) => {
      if (typeof s !== "string") return;
      const t = s.trim();
      if (t && !out.includes(t)) out.push(t);
    };
    const md = env.mediaMetadata;
    if (md) {
      if (md.title && md.album) add(`${String(md.album).trim()} ${String(md.title).trim()}`);
      add(md.title);
    }
    add(env.title);
    add(env.ogTitle);
    add(env.pathname);
    return out;
  }
  W.buildCandidates = buildCandidates;

  // The message for the service worker, with the film signal the general
  // parser needs (og:type "video.movie").
  function buildClueMessage(env, site) {
    const candidates = buildCandidates(env);
    if (!candidates.length) return null;
    return {
      type: "clues",
      site,
      candidates,
      ogType: String(env.ogType || "").trim().toLowerCase(),
    };
  }
  W.buildClueMessage = buildClueMessage;

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.top !== window) return;
  if (window.__watchwiseGeneral) return;
  window.__watchwiseGeneral = true;

  const THROTTLE_MS = 1000;
  let lastSent = null;
  let lastRun = 0;
  let timer = null;

  function readEnv() {
    let md = null;
    try {
      md = navigator.mediaSession && navigator.mediaSession.metadata;
    } catch (e) {
      md = null;
    }
    const og = document.querySelector('meta[property="og:title"]');
    const ogType = document.querySelector('meta[property="og:type"]');
    return {
      mediaMetadata: md ? { title: md.title, album: md.album } : null,
      title: document.title,
      ogTitle: og ? og.getAttribute("content") : "",
      ogType: ogType ? ogType.getAttribute("content") : "",
      pathname: location.pathname,
    };
  }

  function check() {
    timer = null;
    lastRun = Date.now();
    if (!globalThis.chrome?.runtime?.id) return;
    const msg = buildClueMessage(readEnv(), location.hostname);
    if (!msg) return;
    const json = JSON.stringify(msg);
    if (json === lastSent) return;
    lastSent = json;
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      // extension reloaded; nothing to do
    }
  }

  // At most one check per second, with a trailing run.
  function schedule() {
    if (timer) return;
    timer = setTimeout(check, Math.max(0, THROTTLE_MS - (Date.now() - lastRun)));
  }

  const watchTitle = () => {
    const t = document.querySelector("title");
    if (t) new MutationObserver(schedule).observe(t, { childList: true, characterData: true, subtree: true });
  };
  watchTitle();
  // <title> can be replaced wholesale; also watch the head for that.
  if (document.head) new MutationObserver(schedule).observe(document.head, { childList: true });
  // SPA URL changes.
  window.addEventListener("popstate", schedule);
  window.addEventListener("hashchange", schedule);
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      schedule();
    }
  }, 1000);
  schedule();
})();
