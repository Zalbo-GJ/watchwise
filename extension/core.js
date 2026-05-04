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

export function cluesFromMedia(media) {
  if (!media) return [];
  const { title, artist, album } = media;
  const out = [];
  const prefix = album || artist;
  if (prefix && title) out.push(`${prefix} ${title}`);
  if (title) out.push(title);
  if (album) out.push(album);
  return out;
}

export function toDetection(tabState, now, confirmed, makeId = () => crypto.randomUUID()) {
  const c = tabState.clues;
  const d = {
    id: makeId(),
    site: c.site,
    kind: c.kind,
    show: c.show,
    year: c.year ?? null,
  };
  if (c.kind === "episode") {
    d.season = c.season;
    d.episode = c.episode;
    if (c.episodeTitle) d.episodeTitle = c.episodeTitle;
    if (c.seasonFrom) d.seasonFrom = c.seasonFrom;
  }
  d.confirmed = !!confirmed;
  d.watchedAt = new Date(now).toISOString();
  return d;
}

// The episode name only tells season-less episodes apart; with a season it is
// ignored, so a manual log matches the same episode saved from the player.
function dedupeKey(d) {
  const name = d.season == null ? String(d.episodeTitle ?? "").toLowerCase() : "";
  const key = [d.site, String(d.show).toLowerCase(), d.season ?? "", d.episode ?? "", name].join("|");
  // Two different picks with the same title and S/E are different items.
  return d.tmdbId != null ? `${key}|tmdb:${d.tmdbId}` : key;
}

// Dedupe against both the queue and `recent` (already acked), so a synced
// item isn't queued again within 12 h of its watchedAt.
export function alreadyTracked(queue, recent, d, now) {
  return findTracked(queue, recent, d, now) != null;
}

// The queued or recent item that makes `d` a dedupe hit, or null.
export function findTracked(queue, recent, d, now) {
  const key = dedupeKey(d);
  const near = (q) => dedupeKey(q) === key && Math.abs(now - Date.parse(q.watchedAt)) < DEDUPE_MS;
  return (queue || []).find(near) || (recent || []).find(near) || null;
}

export function enqueue(queue, d, now, recent = []) {
  return alreadyTracked(queue, recent, d, now) ? queue : [...queue, d];
}

export function ack(state, id, result, now = Date.now()) {
  const item = state.queue.find((q) => q.id === id);
  if (!item) return state;
  return {
    queue: state.queue.filter((q) => q.id !== id),
    recent: [{ ...item, result, ackedAt: new Date(now).toISOString() }, ...state.recent].slice(0, RECENT_MAX),
  };
}

// Quick rating from the card. Still queued: set the rating on it. Already
// acked (and not undone): queue a "rate" item that points at it by `ref`.
// It copies the fields queueable() and the app's validator need.
export function rateItem(queue, recent, id, rating, now, makeId = () => crypto.randomUUID()) {
  const list = Array.isArray(queue) ? queue : [];
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { queue: list, changed: false };
  if (list.some((q) => q.id === id)) {
    return { queue: list.map((q) => (q.id === id ? { ...q, rating } : q)), changed: true };
  }
  const src = (recent || []).find((r) => r.id === id && r.result !== "undone" && r.action !== "rate");
  if (!src) return { queue: list, changed: false };
  const item = { id: makeId(), action: "rate", ref: id, rating, kind: src.kind, show: src.show, site: src.site };
  for (const k of ["season", "episode", "tmdbId", "mediaType"]) if (src[k] != null) item[k] = src[k];
  item.confirmed = true;
  item.watchedAt = new Date(now).toISOString();
  return { queue: [...list, item], changed: true };
}

// Which item a card's rating belongs to: the card's own id, or, when its Yes
// was deduped against an earlier log, the queued/recent item that won.
export function resolveRateId(queue, recent, id, detection, now) {
  const has = (list) => (list || []).some((q) => q.id === id);
  if (has(queue) || has(recent) || !detection) return id;
  const live = (recent || []).filter((r) => r.result !== "undone" && r.action !== "rate"); // an undone item or a rate item must not shadow a saved one
  const tracked = findTracked(queue, live, detection, now);
  return tracked ? tracked.id : id;
}

export function siteFromHostname(host) {
  const h = String(host || "").toLowerCase();
  return h === "netflix.com" || h.endsWith(".netflix.com") ? "netflix" : h;
}

const isPosInt = (n) => Number.isInteger(n) && n >= 1;

// The app can't take an episode without a season yet: never queue one.
export function queueable(d) {
  if (!d) return false;
  if (d.action === "want" || d.action === "rate") return true; // action items carry no season
  return d.kind !== "episode" || (isPosInt(d.season) && isPosInt(d.episode));
}

// Remembered Netflix seasons. memory: { [normalizedShow]: { season, lastEpisode, updatedAt } }
export function normalizeShow(show) {
  return String(show ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function rememberSeason(memory, show, season, episode, now = Date.now()) {
  const key = normalizeShow(show);
  const mem = memory || {};
  if (!key || !isPosInt(season)) return mem;
  const lastEpisode = isPosInt(episode) ? episode : null;
  const old = mem[key];
  if (old && old.season === season && old.lastEpisode === lastEpisode) return mem;
  return { ...mem, [key]: { season, lastEpisode, updatedAt: now } };
}

export function seasonFor(memory, show, episode) {
  const m = memory && memory[normalizeShow(show)];
  if (!m || !isPosInt(m.season)) return null;
  // E1 after a later episode: the next season has started.
  if (episode === 1 && m.lastEpisode > 1) return m.season + 1;
  return m.season;
}

// Netflix page-reader parse: an S:E read updates the memory; an episode with no
// season takes the remembered one (marked seasonFrom "memory").
export function withSeasonMemory(parsed, memory, now = Date.now()) {
  const mem = memory || {};
  if (!parsed || !parsed.show || !isPosInt(parsed.episode)) return { parsed, memory: mem };
  if (isPosInt(parsed.season)) {
    return { parsed, memory: rememberSeason(mem, parsed.show, parsed.season, parsed.episode, now) };
  }
  if (parsed.season != null) return { parsed, memory: mem };
  const season = seasonFor(mem, parsed.show, parsed.episode);
  if (season == null) return { parsed, memory: mem };
  return {
    parsed: { ...parsed, season, seasonFrom: "memory" },
    memory: rememberSeason(mem, parsed.show, season, parsed.episode, now),
  };
}

// Items an earlier build queued without a season: the app can't take them.
export function dropUnqueueable(queue) {
  const list = Array.isArray(queue) ? queue : [];
  const kept = list.filter(queueable);
  return kept.length === list.length ? queue : kept;
}

// A "No" on the card, remembered per detection on the tab, so the Netflix
// auto-save at 85% doesn't save it anyway.
const DECLINED_MAX = 20;
export function isDeclined(tabState, d) {
  return Boolean(tabState && Array.isArray(tabState.declined) && d && tabState.declined.includes(dedupeKey(d)));
}

export function markDeclined(tabState, d) {
  const list = (tabState && Array.isArray(tabState.declined)) ? tabState.declined : [];
  const key = dedupeKey(d);
  if (list.includes(key)) return tabState;
  return { ...tabState, declined: [...list, key].slice(-DECLINED_MAX) };
}

// What the toolbar badge, hover title and toasts show for a tab. Cheap: it runs
// on every progress message.
export function statusLabel(d) {
  if (d.episode == null) return d.show;
  return `${d.show} · ${d.season == null ? "" : `S${d.season} `}E${d.episode}`;
}

// Same key as dedupe/declined; for clues or a detection. `toasted` and `logged.key` hold it.
export function detectionKeyOf(d) {
  return dedupeKey(d);
}

export function tabStatus(tabState, recent) {
  const c = tabState && tabState.clues;
  if (!c) return { state: "none", percent: 0, label: "" };
  const label = statusLabel(c);
  const lg = tabState.logged;
  const id = lg && lg.key === dedupeKey(c) ? lg.id : null;
  if (id) {
    const saved = (recent || []).some((r) => r.id === id && r.result === "saved");
    return { state: saved ? "saved" : "logged", percent: 0, label };
  }
  if (c.kind === "episode" && c.season == null) return { state: "needs", percent: 0, label };
  const total = WATCHED_AT * (tabState.duration || 0);
  const percent = total > 0 ? Math.round(Math.min((tabState.lastTime || 0) / total, 1) * 100) : 0;
  return { state: "tracking", percent, label };
}

const BADGE_BLUE = "#3B82F6";
const BADGE_AMBER = "#F59E0B";
const BADGE_GREEN = "#22C55E";

export function badgeFor(status) {
  const { state, percent, label } = status;
  if (state === "tracking") return { text: `${percent}%`, color: BADGE_BLUE, title: `Tracking ${label} — ${percent}%` };
  if (state === "needs") return { text: "?", color: BADGE_AMBER, title: `${label} — set the season` };
  if (state === "logged") return { text: "✓", color: BADGE_GREEN, title: `Logged ${label} — saves when Watchwise is open` };
  if (state === "saved") return { text: "✓", color: BADGE_GREEN, title: "Saved to Watchwise" };
  return { text: "", color: BADGE_BLUE, title: "Watchwise" };
}

export const GLOBAL_PURPLE = "#7c3aed";

// The toolbar badge when no tab-specific state claims it: how many detections wait to sync.
export function globalBadge(queued, backedOff) {
  if (!(queued > 0)) return { text: "", color: GLOBAL_PURPLE, title: "Watchwise" };
  return {
    text: queued > 99 ? "99+" : String(queued),
    color: GLOBAL_PURPLE,
    title: backedOff ? "Waiting \u2014 start Watchwise to sync" : `${queued} waiting to sync`,
  };
}

// --- Background-tab sync ---
// When items wait in the queue and no Watchwise tab is open, the worker opens the app
// in an inactive tab, the bridge drains the queue, and the tab is closed again.
export const SYNC_DEBOUNCE_MS = 15000; // back-to-back logs share one tab
export const SYNC_READY_MS = 30000; // no ready/ack by then: the app is down
export const SYNC_MAX_MS = 90000; // hard close
export const SYNC_BACKOFF_MS = 1800000; // after a failure, wait 30 min (or for the user)
export const SYNC_STALE_MS = 120000; // still queued 2 min after a change, even with an app tab

export function newSyncState() {
  return { tabId: null, openedAt: 0, readyAt: 0, adopted: false, backoffUntil: 0, lastQueueChange: 0, queued: 0, pendingAt: 0 };
}

// Pure state machine. Extra state fields: `queued` (last known count) and `pendingAt`
// (when the next open is due; 0 = none). A `tick` may carry the worker's current
// `appTabLive` / `bgSync`. Returns the same state object when nothing changed.
export function syncPlan(state, event, now) {
  const s0 = { ...newSyncState(), ...(state || {}) };
  const hasTab = s0.tabId != null;
  const forget = (s) => ({ ...s, tabId: null, openedAt: 0, readyAt: 0 });
  // Next open no sooner than `at`, and never before the back-off ends.
  const pend = (s, at) => {
    const when = Math.max(at, s.backoffUntil || 0);
    return { state: { ...s, pendingAt: when }, actions: [{ do: "schedule", at: when }] };
  };
  const backOff = (s) => {
    const closed = s.tabId != null ? [{ do: "close", tabId: s.tabId }] : [];
    const next = { ...forget(s), backoffUntil: now + SYNC_BACKOFF_MS, pendingAt: 0 };
    if (!(next.queued > 0)) return { state: next, actions: closed };
    const p = pend(next, next.backoffUntil);
    return { state: p.state, actions: [...closed, ...p.actions] };
  };
  const same = { state, actions: [] };

  switch (event && event.type) {
    case "queueChanged": {
      const s = { ...s0, queued: event.queued, lastQueueChange: now };
      if (hasTab) {
        // Emptied without an ack (e.g. a purge): nothing left for the ready tab to do.
        if (s.readyAt && !(event.queued > 0)) return { state: forget(s), actions: [{ do: "close", tabId: s0.tabId }] };
        return { state: s, actions: [] }; // one tab at a time; its checks are scheduled
      }
      if (!event.bgSync || !(event.queued > 0)) return { state: { ...s, pendingAt: 0 }, actions: [] };
      return pend(s, now + (event.appTabLive ? SYNC_STALE_MS : SYNC_DEBOUNCE_MS));
    }
    case "tick": {
      if (hasTab) {
        if (!s0.readyAt && now >= s0.openedAt + SYNC_READY_MS) return backOff(s0);
        if (now >= s0.openedAt + SYNC_MAX_MS) {
          const closed = { do: "close", tabId: s0.tabId };
          if (!(s0.queued > 0)) return { state: forget(s0), actions: [closed] };
          // Items left: one retry in 30 min (not a back-off: the app was up).
          const p = pend(forget(s0), now + SYNC_BACKOFF_MS);
          return { state: p.state, actions: [closed, ...p.actions] };
        }
        return { state, actions: [{ do: "schedule", at: s0.openedAt + (s0.readyAt ? SYNC_MAX_MS : SYNC_READY_MS) }] };
      }
      if (!s0.pendingAt) return same;
      if (event.bgSync === false || !(s0.queued > 0)) return { state: { ...s0, pendingAt: 0 }, actions: [] };
      if (now < s0.pendingAt) return { state, actions: [{ do: "schedule", at: s0.pendingAt }] }; // early alarm
      if (event.appTabLive && now < s0.lastQueueChange + SYNC_STALE_MS) return pend(s0, s0.lastQueueChange + SYNC_STALE_MS);
      return { state: { ...s0, pendingAt: 0 }, actions: [{ do: "open" }] };
    }
    case "opened":
      return {
        state: { ...s0, tabId: event.tabId, openedAt: now, readyAt: 0, adopted: false, pendingAt: 0 },
        actions: [{ do: "schedule", at: now + SYNC_READY_MS }],
      };
    case "ready":
      if (!hasTab || s0.readyAt) return same;
      return { state: { ...s0, readyAt: now }, actions: [{ do: "schedule", at: s0.openedAt + SYNC_MAX_MS }] };
    case "acked": {
      const s = { ...s0, queued: event.queued };
      if (!hasTab) return { state: s, actions: [] };
      if (!(event.queued > 0)) return { state: forget(s), actions: [{ do: "close", tabId: s0.tabId }] };
      return s.readyAt ? { state: s, actions: [] } : { state: { ...s, readyAt: now }, actions: [{ do: "schedule", at: s0.openedAt + SYNC_MAX_MS }] };
    }
    case "activated":
      // The user switched to it: it's theirs now. Forget it and never close it.
      if (!hasTab || event.tabId !== s0.tabId) return same;
      return { state: { ...forget(s0), adopted: true }, actions: [] };
    case "closed":
      if (!hasTab || event.tabId !== s0.tabId) return same;
      return { state: forget(s0), actions: [] };
    case "navError":
      // tabId null = tabs.create threw (no tab to match).
      if ((event.tabId ?? null) !== s0.tabId) return same;
      return backOff(s0);
    case "userAppTab": {
      if (!s0.backoffUntil) return same;
      const s = { ...s0, backoffUntil: 0 };
      // The user's own tab drains the queue; re-check later in case it doesn't.
      if (!hasTab && s.queued > 0 && s.pendingAt) return pend({ ...s, pendingAt: 0 }, now + SYNC_STALE_MS);
      return { state: s, actions: [] };
    }
    default:
      return same;
  }
}

// "Add to watchlist" from any page: what the right-click points at, or null.
const clean = (t) => String(t ?? "").replace(/[\u200E\u200F]/g, "").replace(/\s+/g, " ").trim();

function fromUrl(url, title) {
  const u = String(url || "");
  const t = clean(title);
  let m = u.match(/themoviedb\.org\/(movie|tv)\/(\d+)/);
  if (m) {
    const out = { show: t.split(/ [—-] | \(/)[0].trim(), tmdbId: Number(m[2]), mediaType: m[1], kind: m[1] === "tv" ? "episode" : "movie" };
    return out;
  }
  m = u.match(/imdb\.com\/title\/(tt\d+)/);
  if (m) {
    const head = t.replace(/\s+-\s+IMDb.*$/i, "");
    const p = head.match(/^(.*?)\s*\(([^)]*?)(\d{4})[^)]*\)/);
    const out = { show: (p ? p[1] : head).trim() };
    if (p) out.year = Number(p[3]);
    out.imdbId = m[1];
    if (p && /series/i.test(p[2])) Object.assign(out, { kind: "episode", mediaType: "tv" });
    else out.kind = "movie";
    return out;
  }
  if (/letterboxd\.com\/film\/[^/?#]+/.test(u)) {
    const p = t.match(/^(.*?)\s*\((\d{4})\)/);
    const out = { show: (p ? p[1] : t.replace(/\s+(directed by|•).*$/i, "")).trim() };
    if (p) out.year = Number(p[2]);
    out.kind = "movie";
    return out;
  }
  return null;
}

export function watchlistTarget({ url, title, selectionText, linkUrl, linkText } = {}) {
  const hit = (linkUrl && fromUrl(linkUrl, linkText)) || (!linkUrl && fromUrl(url, title)) || null;
  if (hit && (hit.show || hit.tmdbId != null || hit.imdbId)) return hit;
  const sel = clean(selectionText);
  if (!sel) return null;
  const m = sel.match(/^(.*?)\s*\((\d{4})\)\s*$/);
  const name = (m ? m[1] : sel).trim();
  if (!name) return null;
  return m ? { show: name, year: Number(m[2]), kind: "movie" } : { show: name, kind: "movie" };
}

const wantKey = (w) => ["want", w.tmdbId ?? "", w.imdbId ?? "", String(w.show ?? "").toLowerCase(), w.year ?? ""].join("|");

// Queue a want unless one for the same title is queued or was synced in the last 12 h.
export function addWant(queue, recent, target, now, makeId = () => crypto.randomUUID()) {
  const list = Array.isArray(queue) ? queue : [];
  const item = { id: makeId(), action: "want", site: "watchlist", confirmed: true, watchedAt: new Date(now).toISOString(), ...target };
  const key = wantKey(item);
  const near = (q) => q.action === "want" && wantKey(q) === key && Math.abs(now - Date.parse(q.watchedAt)) < DEDUPE_MS;
  if (list.some(near) || (recent || []).some(near)) return { queue: list, item, added: false };
  return { queue: [...list, item], item, added: true };
}

// ---- history ("This week" line) ----
const HISTORY_DAYS = 60;

export function recordHistory(history, d, now) {
  const list = Array.isArray(history) ? history : [];
  const cutoff = now - HISTORY_DAYS * 86400000;
  const kept = list.filter((r) => r && Date.parse(r.at) >= cutoff);
  if (!d || (d.action && d.action !== "watched")) return kept;
  return [...kept, { id: d.id, at: d.watchedAt, kind: d.kind }];
}

export function forgetHistory(history, id) {
  return (Array.isArray(history) ? history : []).filter((r) => r && r.id !== id);
}

const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

export function weekSummary(history, now) {
  const rows = (Array.isArray(history) ? history : []).filter((r) => r && Number.isFinite(Date.parse(r.at)));
  const today = dayStart(now);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  let episodes = 0;
  let movies = 0;
  const days = new Set();
  for (const r of rows) {
    const t = Date.parse(r.at);
    const d = dayStart(t);
    days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    if (t >= monday.getTime() && t <= now) {
      if (r.kind === "movie") movies++;
      else episodes++;
    }
  }
  const has = (d) => days.has(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  let cur = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (has(today) ? 0 : 1));
  let streak = 0;
  while (has(cur)) {
    streak++;
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 1);
  }
  return { episodes, movies, streak };
}

export function weekText(sum) {
  const parts = [];
  if (sum.episodes) parts.push(`${sum.episodes} episode${sum.episodes === 1 ? "" : "s"}`);
  if (sum.movies) parts.push(`${sum.movies} movie${sum.movies === 1 ? "" : "s"}`);
  if (sum.streak) parts.push(`${sum.streak}-day streak`);
  return parts.length ? `This week: ${parts.join(" · ")}` : "";
}

// New-episode alerts. `today` is the local "YYYY-MM-DD". An item is due once it has aired and
// hasn't been notified; `notified` maps "tmdbId:season:episode" to the date it was notified and
// forgets entries after 60 days.
const ALERT_DAYS = 60;
const STALE_DAYS = 7; // older than this is marked notified but not shown (no stale bursts on first sync)

export function dueAlerts(upcoming, notified, today) {
  const cutoff = Date.parse(today) - ALERT_DAYS * 86400000;
  const kept = {};
  for (const [k, v] of Object.entries(notified && typeof notified === "object" ? notified : {})) {
    const t = Date.parse(v);
    if (Number.isFinite(t) && t >= cutoff) kept[k] = v;
  }
  const staleBefore = Date.parse(today) - STALE_DAYS * 86400000;
  const due = [];
  for (const it of Array.isArray(upcoming) ? upcoming : []) {
    if (!it || typeof it.airDate !== "string" || it.airDate > today) continue;
    const key = `${it.tmdbId}:${it.season}:${it.episode}`;
    if (kept[key]) continue;
    kept[key] = today;
    if (Date.parse(it.airDate) >= staleBefore) due.push(it);
  }
  return { due, notified: kept };
}
