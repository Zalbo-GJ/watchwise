// Netflix content script: tells the service worker what is playing.
// Top frame only, /watch/ pages only. Classic script.
(function () {
  // Everything that depends on Netflix's player markup lives here. If Netflix
  // changes its DOM, fix this object first.
  const SELECTORS = {
    titleArea: '[data-uia="video-title"]',
    // Direct children of the title area: h4 = show, spans = "S2:E3" and episode name.
    titleParts: 'h4, span',
  };

  if (window.top !== window) return;
  if (window.__watchwiseNetflix) return;
  window.__watchwiseNetflix = true;

  const THROTTLE_MS = 1000;
  const W = globalThis.Watchwise || {};
  let lastSent = null; // JSON of the last parse sent
  let pending = null; // JSON read on the previous check, awaiting a second matching read
  let lastPath = location.pathname;
  let lastRun = 0;
  let timer = null;

  function readParts() {
    const area = document.querySelector(SELECTORS.titleArea);
    if (!area) return [];
    const nodes = area.querySelectorAll(SELECTORS.titleParts);
    const parts = [];
    for (const n of nodes) {
      const t = (n.textContent || "").trim();
      if (t && !parts.includes(t)) parts.push(t);
    }
    // Some layouts render the whole title as plain text in the area itself.
    if (!parts.length) {
      const t = (area.textContent || "").trim();
      if (t) parts.push(t);
    }
    return parts;
  }

  function readNetflix() {
    let parsed = null;
    try {
      const parts = readParts();
      if (parts.length && W.fromTitleParts) parsed = W.fromTitleParts(parts);
    } catch (e) {
      parsed = null;
    }
    if (!parsed && W.parseCandidates) {
      try {
        const p = W.parseCandidates([document.title]);
        // Only trust the page title when it names an episode; never guess a movie.
        if (p && p.show && typeof p.season === "number" && typeof p.episode === "number") {
          parsed = { ...p, kind: "episode" };
        }
      } catch (e) {
        parsed = null;
      }
    }
    return parsed;
  }

  function send(parsed) {
    try {
      const p = chrome.runtime.sendMessage({ type: "clues", site: "netflix", parsed });
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      // extension reloaded; nothing to do
    }
  }

  function check() {
    timer = null;
    lastRun = Date.now();
    if (!globalThis.chrome?.runtime?.id) return;
    if (location.pathname !== lastPath) {
      // SPA navigation (e.g. autoplay to the next episode): a different title may
      // be playing now. Tell the worker to drop the old clues and wait for a fresh read.
      lastPath = location.pathname;
      lastSent = null;
      pending = null;
      send(null);
    }
    if (!location.pathname.startsWith("/watch/")) return;
    // Netflix hides the title overlay when the mouse is idle: keep the last good parse.
    const parsed = readNetflix();
    if (!parsed) return;
    const json = JSON.stringify(parsed);
    if (json === lastSent) {
      pending = null;
      return;
    }
    // Send only after the same parse is read twice in a row (skips half-rendered overlays).
    if (json !== pending) {
      pending = json;
      schedule();
      return;
    }
    lastSent = json;
    pending = null;
    send(parsed);
  }

  // Throttle: at most one check per second, with a trailing run; never restarts the timer.
  function schedule() {
    if (timer) return;
    timer = setTimeout(check, Math.max(0, THROTTLE_MS - (Date.now() - lastRun)));
  }

  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
})();
