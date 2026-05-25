// Reports playback progress of the largest playing <video> in this frame.
// Classic content script, runs in all frames.
(function () {
  if (window.__watchwiseVideo) return;
  window.__watchwiseVideo = true;

  const INTERVAL_MS = 2000;
  const alive = () => {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  };

  const tracked = new Set();
  let lastSent = 0;

  function area(v) {
    const r = v.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return w * h;
  }

  function pickVideo(includePaused) {
    let best = null;
    let bestArea = 0;
    for (const v of document.querySelectorAll("video")) {
      if (!(v.duration > 0)) continue;
      if (!includePaused && (v.paused || v.ended)) continue;
      const a = area(v);
      if (a > bestArea) {
        best = v;
        bestArea = a;
      }
    }
    return best;
  }

  function send(video, force) {
    if (!alive()) return;
    const now = Date.now();
    if (!force && now - lastSent < INTERVAL_MS) return;
    lastSent = now;
    const msg = {
      type: "progress",
      key: location.href + "|" + (video.currentSrc || ""),
      currentTime: video.currentTime,
      duration: video.duration,
      paused: video.paused,
    };
    const m = navigator.mediaSession && navigator.mediaSession.metadata;
    if (m) msg.media = { title: m.title, artist: m.artist, album: m.album };
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch (e) {
      // extension was reloaded; nothing to do
    }
  }

  function onTime(e) {
    if (pickVideo() === e.target) send(e.target, false);
  }
  function onStop(e) {
    if (pickVideo(true) === e.target) send(e.target, true);
  }

  function attach(v) {
    if (tracked.has(v)) return;
    tracked.add(v);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("pause", onStop);
    v.addEventListener("ended", onStop);
  }

  function scan() {
    if (!alive()) return;
    document.querySelectorAll("video").forEach(attach);
  }

  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 500);
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
