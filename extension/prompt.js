// In-page "Mark as watched?" card. Top frame only. Classic script.
// Shown when the service worker sends {type:"ask", detection}.
(function () {
  const W = (globalThis.Watchwise = globalThis.Watchwise || {});

  // Pieces of the question; the card renders `show` in bold.
  function promptParts(d) {
    const isEpisode = d.kind === "episode" || (typeof d.season === "number" && typeof d.episode === "number");
    const tail = isEpisode ? ` ${W.episodeLabel(d)} as watched?` : " as watched?";
    return { before: "Mark ", show: d.show, after: tail };
  }
  function promptText(d) {
    const p = promptParts(d);
    return p.before + p.show + p.after;
  }
  // "S2·E3", or "E6 · Red Handed" when Netflix showed no season.
  function episodeLabel(d) {
    if (d.season == null) return `E${d.episode}${d.episodeTitle ? ` · ${d.episodeTitle}` : ""}`;
    return `S${d.season}·E${d.episode}`;
  }
  function detectionKey(d) {
    const key = [String(d.show).toLowerCase(), d.season ?? "", d.episode ?? ""];
    if (d.episodeTitle) key.push(String(d.episodeTitle).toLowerCase());
    return key.join("|");
  }
  // Mirrors core.js statusLabel: "Show · S3 E6", "Show · E6", or "Show" for films.
  function toastLabel(d) {
    if (d.episode == null) return d.show;
    return `${d.show} · ${d.season == null ? "" : `S${d.season} `}E${d.episode}`;
  }
  function toastText(kind, d, needsSeason) {
    const label = toastLabel(d);
    if (kind === "logged") return { text: `✓ Logged — ${label}`, button: null };
    if (needsSeason) return { text: `Watchwise sees ${label} — `, button: "Set season" };
    return { text: `▶ Watchwise is tracking — ${label}`, button: "Wrong?" };
  }
  W.toastText = toastText;
  W.episodeLabel = episodeLabel;
  W.promptParts = promptParts;
  W.promptText = promptText;
  W.detectionKey = detectionKey;

  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.top !== window) return;
  if (window.__watchwisePrompt) return;
  window.__watchwisePrompt = true;
  if (!globalThis.chrome?.runtime?.onMessage) return;

  const AUTO_HIDE_MS = 30000;
  const TOAST_MS = 4000;
  const RATE_MS = 8000;
  const CSS = `
    :host { all: initial; }
    .card, .toast {
      box-sizing: border-box; color: #f6f4ff;
      background: rgba(21, 16, 39, 0.92); border: 1px solid rgba(255, 255, 255, 0.12);
      -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
      box-shadow: 0 24px 60px -20px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(124, 58, 237, 0.18);
      font: 14px/1.45 Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 330px; max-width: calc(100vw - 32px); margin: 0 20px 20px 0; padding: 16px;
      border-radius: 16px; animation: ww-in .22s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .brand {
      display: inline-block; margin-bottom: 8px; font-size: 11px; font-weight: 800;
      letter-spacing: .14em; text-transform: uppercase;
      background: linear-gradient(90deg, #f472b6, #fb923c); -webkit-background-clip: text; background-clip: text; color: transparent;
    }
    .q { margin: 0 0 14px; font-size: 15px; line-height: 1.4; }
    .q strong { font-weight: 700; color: #fff; }
    .row { display: flex; gap: 8px; justify-content: flex-end; }
    button {
      font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; border-radius: 10px;
      min-height: 36px; padding: 0 16px; color: #f6f4ff;
      border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.04);
      transition: background .15s ease;
    }
    button:hover { background: rgba(255, 255, 255, 0.1); }
    button.yes { background: #7c3aed; border-color: #7c3aed; color: #fff; }
    button.yes:hover { background: #6d28d9; }
    button:focus-visible { outline: 2px solid #f472b6; outline-offset: 2px; }
    .toast {
      width: max-content; max-width: min(440px, calc(100vw - 40px)); margin: 0 20px 84px 0; padding: 8px 8px 8px 14px;
      display: flex; align-items: center; gap: 10px; border-radius: 14px; font-size: 13px;
      border-left: 3px solid #7c3aed;
      animation: ww-in .22s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .toast button { min-height: 30px; padding: 0 12px; font-size: 12px; white-space: nowrap; }
    .toast .x {
      min-height: 30px; width: 30px; padding: 0; border: 0; background: transparent;
      color: #aba6c9; font-size: 18px; line-height: 1;
    }
    .toast .x:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
    .stars { display: flex; gap: 4px; justify-content: flex-start; }
    .stars button { min-height: 36px; width: 36px; padding: 0; font-size: 20px; line-height: 1; color: #aba6c9; }
    .stars button:hover { color: #f472b6; background: rgba(124, 58, 237, 0.25); }
    @keyframes ww-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .toast, .card { animation: none; } button { transition: none; } }
  `;

  // Replaced elements (video etc.) cannot render child nodes, so never attach to them.
  const NO_CHILDREN = new Set(["VIDEO", "IFRAME", "IMG", "CANVAS"]);
  function hostParent() {
    const fs = document.fullscreenElement;
    if (fs && !NO_CHILDREN.has(fs.tagName)) return fs;
    return document.documentElement;
  }

  const shown = new Map(); // key -> { host, close }
  const answered = new Set(); // keys already answered; never ask again

  // Returns the worker's reply (a promise), or undefined when the extension is gone.
  function send(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && p.catch) return p.catch(() => undefined);
      return p;
    } catch (e) {
      // extension reloaded
      return undefined;
    }
  }

  let toast = null; // { host, close }

  // Returns false when the card is up (the card wins).
  function showToast(msg) {
    if (shown.size) return false;
    if (!msg.detection) return true;
    if (toast) toast.close();
    const { text, button } = toastText(msg.kind, msg.detection, !!msg.needsSeason);
    const host = document.createElement("div");
    host.id = "watchwise-toast-host";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    const span = document.createElement("span"); // text set once on the page, so it is announced
    el.append(span);
    let action = null;
    if (button) {
      action = document.createElement("button");
      action.type = "button";
      action.textContent = button;
      el.append(action);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "x";
    x.setAttribute("aria-label", "Close");
    x.textContent = "×";
    el.append(x);
    root.append(style, el);

    let timer = null;
    function close() {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onFullscreen);
      host.remove();
      if (toast && toast.host === host) toast = null;
    }
    function onKey(e) {
      if (e.key === "Escape" && document.activeElement === host) close();
    }
    function onFullscreen() {
      const parent = hostParent();
      if (host.parentNode !== parent) parent.appendChild(host);
    }
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onFullscreen);
    el.addEventListener("mouseenter", () => clearTimeout(timer));
    el.addEventListener("mouseleave", () => {
      clearTimeout(timer);
      timer = setTimeout(close, TOAST_MS);
    });
    x.addEventListener("click", close);
    if (action) {
      action.addEventListener("click", () => {
        // A correction: the worker declines this detection if a different one is logged.
        send(msg.needsSeason ? { type: "openForm", correcting: true, focus: "season" } : { type: "openForm", correcting: true });
        close();
      });
    }
    timer = setTimeout(close, TOAST_MS);
    hostParent().appendChild(host); // never focused
    span.textContent = text;
    toast = { host, close };
    return true;
  }

  function show(detection) {
    if (toast) toast.close();
    const key = detectionKey(detection);
    const parts = promptParts(detection);

    const host = document.createElement("div");
    host.id = "watchwise-prompt-host";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = CSS;
    const card = document.createElement("div");
    card.className = "card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Watchwise");
    const brand = document.createElement("div");
    brand.className = "brand";
    brand.textContent = "Watchwise";
    const q = document.createElement("p");
    q.className = "q";
    const strong = document.createElement("strong");
    strong.textContent = parts.show;
    q.append(parts.before, strong, parts.after);
    const row = document.createElement("div");
    row.className = "row";
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "yes";
    yes.textContent = "✓ Yes";
    const no = document.createElement("button");
    no.type = "button";
    no.className = "no";
    no.textContent = "✗ No";
    row.append(no, yes);
    card.append(brand, q, row);
    root.append(style, card);

    let focusEl = yes;
    let timer = null;
    function close() {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("keydown", onRateKey, true);
      document.removeEventListener("fullscreenchange", onFullscreen);
      host.remove();
      shown.delete(key);
    }
    function answer(a) {
      if (answered.has(key)) return; // a second click while the reply is pending
      answered.add(key);
      const reply = send({ type: "confirm", answer: a, detection });
      if (a !== "yes") return close();
      // Rate only when the Yes was queued or already tracked; "invalid" has nowhere to put it.
      Promise.resolve(reply).then((r) => {
        if (r && r.result === "invalid") return close();
        if (host.parentNode) rateView();
        return undefined;
      });
    }
    // After Yes: a quick 1-5 rating for a few seconds, then the card goes.
    function rateView() {
      clearTimeout(timer);
      q.textContent = "Saved ✓ · Rate it?";
      const stars = document.createElement("div");
      stars.className = "stars";
      for (let n = 1; n <= 5; n++) {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", `Rate ${n} out of 5`);
        b.textContent = "★";
        b.addEventListener("click", () => {
          send({ type: "rate", id: detection.id, rating: n, detection });
          close();
        });
        stars.append(b);
      }
      row.remove();
      card.append(stars);
      document.removeEventListener("keydown", onKey, true);
      document.addEventListener("keydown", onRateKey, true);
      timer = setTimeout(close, RATE_MS);
      try {
        focusEl = stars.children[0];
        focusEl.focus({ preventScroll: true });
      } catch (e) {
        // ignore
      }
    }
    function onRateKey(e) {
      if (e.key === "Escape" && document.activeElement === host) close();
    }
    function onKey(e) {
      // Only when focus is on the card, so the site's own Esc handling keeps working.
      if (e.key === "Escape" && document.activeElement === host) answer("no");
    }
    function onFullscreen() {
      const parent = hostParent();
      if (host.parentNode !== parent) {
        parent.appendChild(host);
        try {
          focusEl.focus({ preventScroll: true });
        } catch (e) {
          // ignore
        }
      }
    }
    document.addEventListener("fullscreenchange", onFullscreen);
    yes.addEventListener("click", () => answer("yes"));
    no.addEventListener("click", () => answer("no"));
    document.addEventListener("keydown", onKey, true);
    timer = setTimeout(close, AUTO_HIDE_MS); // auto-hide saves nothing

    // Inside the fullscreen element when it can hold children, so it stays visible.
    hostParent().appendChild(host);
    try {
      yes.focus({ preventScroll: true });
    } catch (e) {
      // ignore
    }
    shown.set(key, { host, close });
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === "toast") {
      sendResponse({ shown: showToast(msg) });
      return false;
    }
    if (!msg || msg.type !== "ask" || !msg.detection) return false;
    const key = detectionKey(msg.detection);
    if (!shown.has(key) && !answered.has(key)) show(msg.detection);
    sendResponse({ shown: true });
    return false;
  });
})();
