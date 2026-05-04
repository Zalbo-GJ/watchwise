// Pure service-worker logic: no chrome.* here, so it is testable in Node.
const MIN_DURATION = 180;
const MAX_STEP = 10;
const WATCHED_AT = 0.85;
const PLAYED_SHARE = 0.5;
const DEDUPE_MS = 12 * 60 * 60 * 1000;
const RECENT_MAX = 20;

export function newTabState() {
  return { key: null, duration: 0, lastTime: 0, playedSeconds: 0, fired: false, clues: null, asked: false,
    logged: null, toasted: null, badge: null };
}

function resetPlayed(state) {
  return { ...state, playedSeconds: 0, fired: false, asked: false };
}

export function onProgress(tabState, msg, now) {
  // Ads, previews and trailers must not reset or replace the tracked video.
  if (!(msg.duration >= MIN_DURATION)) return { tabState };
  let s = { ...tabState };
  if (msg.key !== s.key) {
    s = { ...resetPlayed(s), key: msg.key, lastTime: msg.currentTime };
  }
  const delta = msg.currentTime - s.lastTime;
  if (delta > 0 && delta <= MAX_STEP) s.playedSeconds += delta;
  s.lastTime = msg.currentTime;
  s.duration = msg.duration;
  const reached =
    !s.fired &&
    msg.duration >= MIN_DURATION &&
    msg.currentTime >= WATCHED_AT * msg.duration &&
    s.playedSeconds >= PLAYED_SHARE * msg.duration;
  if (reached) {
    s.fired = true;
    return { tabState: s, event: "threshold" };
  }
  return { tabState: s };
}

export function onClues(tabState, msg, parse) {
  let parsed = msg.parsed && msg.parsed.show ? msg.parsed : null;
  if (!parsed && Array.isArray(msg.candidates) && typeof parse === "function") {
    // Film signals: og:type "video.movie" (or a "(YYYY)" year, checked by the
    // parser). A media session alone isn't one on other sites (YouTube, music
    // players set it too); on Netflix everything playing is a film or episode.
    const movie = msg.ogType === "video.movie" || (msg.source === "media" && msg.site === "netflix");
    parsed = parse(msg.candidates, { movie });
  }
  if (!parsed || !parsed.show) {
    // Drop the old video's position too, so the next clues don't show its percent.
    return tabState.clues ? { ...resetPlayed(tabState), clues: null, key: null, lastTime: 0, duration: 0 } : tabState;
  }
  const isNum = (n) => typeof n === "number";
  const episodeTitle = typeof parsed.episodeTitle === "string" && parsed.episodeTitle.trim() ? parsed.episodeTitle : null;
  // Without a season, the episode name lets the app find it on TMDB.
  const episodic = isNum(parsed.episode) && (isNum(parsed.season) || !!episodeTitle);
  const clues = {
    site: msg.site,
    source: msg.source || null,
    show: parsed.show,
    season: isNum(parsed.season) ? parsed.season : null,
    episode: isNum(parsed.episode) ? parsed.episode : null,
    episodeTitle,
    year: isNum(parsed.year) ? parsed.year : null,
    kind: episodic ? "episode" : "movie",
  };
  // Season filled in from the remembered-season store (see withSeasonMemory).
  if (parsed.seasonFrom === "memory" && isNum(parsed.season)) clues.seasonFrom = "memory";
  const old = tabState.clues;
  const changed = !!old && (old.show !== clues.show || old.season !== clues.season || old.episode !== clues.episode ||
      (old.episodeTitle ?? null) !== clues.episodeTitle);
  const base = changed ? { ...resetPlayed(tabState), logged: null, toasted: null, toastSkipped: null, correctingKey: null } : tabState;
  return { ...base, clues };
}
