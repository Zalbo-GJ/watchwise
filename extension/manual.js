// Manual logging (popup form, Alt+Shift+W, right-click menu). Pure, no chrome.* here.
// ES module, shared by the service worker and the popup.
import { siteFromHostname, seasonFor } from "./core.js";
import { siteKind } from "./sites.js";

export const PREFILL_MS = 2 * 60 * 1000;
export const SEASON_HINT = "Set the season once — later episodes fill it in";

const isPosInt = (n) => Number.isInteger(n) && n >= 1;

function toInt(v) {
  if (typeof v === "string" && /^\s*\d+\s*$/.test(v)) return Number(v);
  return v;
}

function cleanText(v) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

// "netflix" on Netflix, the hostname on other web pages, else "manual".
export function siteForUrl(url) {
  const kind = siteKind(url);
  if (kind === "netflix") return "netflix";
  if (kind === "other") return siteFromHostname(new URL(url).hostname);
  return "manual";
}

// Same shape as toDetection, marked confirmed and source "manual".
export function buildManualDetection(input, site, now, makeId = () => crypto.randomUUID()) {
  const i = input || {};
  const show = cleanText(i.show);
  if (!show) return { error: "Enter a title." };
  const kind = i.kind === "episode" ? "episode" : i.kind === "movie" || i.kind === "film" ? "movie" : null;
  if (!kind) return { error: "Pick Episode or Film." };
  const d = { id: makeId(), site: site || "manual", kind, show, year: Number.isInteger(i.year) ? i.year : null };
  if (kind === "episode") {
    const season = toInt(i.season);
    const episode = toInt(i.episode);
    if (!isPosInt(season)) return { error: "Enter the season (1 or more)." };
    if (!isPosInt(episode)) return { error: "Enter the episode (1 or more)." };
    d.season = season;
    d.episode = episode;
  }
  if (i.tmdbId != null || i.mediaType != null) {
    // A picked search result: the app saves straight to this TMDB title.
    if (!isPosInt(i.tmdbId) || (i.mediaType !== "tv" && i.mediaType !== "movie")) return { error: "Pick the title again." };
    if ((kind === "episode") !== (i.mediaType === "tv")) {
      return { error: i.mediaType === "tv" ? "That's a series: pick Episode." : "That's a film: pick Film." };
    }
    d.tmdbId = i.tmdbId;
    d.mediaType = i.mediaType;
  }
  d.confirmed = true;
  d.source = "manual";
  d.watchedAt = new Date(now).toISOString();
  return { detection: d };
}

export function hasCompleteClues(clues) {
  if (!clues || !clues.show) return false;
  if (clues.kind === "movie") return true;
  return clues.kind === "episode" && isPosInt(clues.season) && isPosInt(clues.episode);
}

// prompt.js runs on Netflix and on sites the user switched on.
export function promptRuns(url, sites) {
  const kind = siteKind(url);
  if (kind === "netflix") return true;
  if (kind !== "other") return false;
  return Boolean(sites && sites[new URL(url).origin]);
}

// Keyboard shortcut: show the in-page card now, or open the popup form.
export function commandAction(tabState, url, sites) {
  return tabState && hasCompleteClues(tabState.clues) && promptRuns(url, sites) ? "ask" : "popup";
}

function parseTitle(parse, text) {
  if (typeof parse !== "function" || !text) return null;
  try {
    const p = parse([text]);
    return p && p.show ? p : null;
  } catch {
    return null;
  }
}

const trackable = (url) => {
  const kind = siteKind(url);
  return kind === "netflix" || kind === "other";
};

// Right-click menu: what to put in the form. Selection, else the detected show,
// else the parsed tab title.
export function buildPrefill(info, tab, tabState, parse, now) {
  const base = { tabId: tab && tab.id != null ? tab.id : null, at: now };
  const sel = cleanText(info && info.selectionText).slice(0, 200);
  if (sel) {
    const p = parseTitle(parse, sel);
    if (p && isPosInt(p.season) && isPosInt(p.episode)) {
      return { ...base, from: "selection", title: p.show, kind: "episode", season: p.season, episode: p.episode };
    }
    return { ...base, from: "selection", title: sel };
  }
  const c = tabState && tabState.clues;
  if (c && c.show) {
    const p = { ...base, from: "detected", title: c.show, kind: c.kind, season: c.season ?? null, episode: c.episode ?? null, year: c.year ?? null };
    if (c.site) p.site = c.site;
    if (c.seasonFrom) p.seasonFrom = c.seasonFrom;
    return p;
  }
  const p = tab && trackable(tab.url) ? parseTitle(parse, tab.title) : null;
  if (p) return { ...base, from: "title", ...fieldsFromParse(p) };
  return { ...base, from: "none", title: "" };
}

function fieldsFromParse(p) {
  const episodic = isPosInt(p.season) && isPosInt(p.episode);
  return {
    title: p.show,
    kind: episodic ? "episode" : "movie",
    season: episodic ? p.season : null,
    episode: episodic ? p.episode : null,
    year: Number.isInteger(p.year) ? p.year : null,
  };
}

// The stored prefill applies only to its own tab and for 2 minutes.
// A prefill made without a tab (popup window opened with no ?tab) applies to a
// popup that has no ?tab query either.
export function prefillFor(prefill, tabId, now, { fromQuery = false } = {}) {
  if (!prefill) return null;
  const sameTab = prefill.tabId === tabId || (prefill.tabId == null && !fromQuery);
  if (!sameTab) return null;
  const age = now - prefill.at;
  return age >= 0 && age <= PREFILL_MS ? prefill : null;
}

function formValues(show, kind, season, episode, year) {
  const k = kind === "episode" || kind === "movie" ? kind : isPosInt(episode) ? "episode" : "movie";
  return {
    show: show || "",
    kind: k,
    season: isPosInt(season) ? season : null,
    episode: isPosInt(episode) ? episode : null,
    year: Number.isInteger(year) ? year : null,
  };
}

// Detected clues, with a Netflix episode's missing season taken from memory.
function fromClues(clues, memory) {
  const v = formValues(clues.show, clues.kind, clues.season, clues.episode, clues.year);
  let remembered = clues.seasonFrom === "memory";
  let hint = "";
  if (clues.site === "netflix" && v.kind === "episode" && v.season == null) {
    v.season = seasonFor(memory, clues.show, clues.episode);
    if (v.season != null) remembered = true;
    else hint = SEASON_HINT;
  }
  return { ...v, remembered, hint };
}

// What the popup form starts with.
export function formPrefill({ clues, memory, prefill, url, tabTitle, parse } = {}) {
  if (prefill && prefill.from === "detected") return fromClues({ ...prefill, show: prefill.title }, memory);
  if (prefill) {
    return { ...formValues(prefill.title, prefill.kind, prefill.season, prefill.episode, prefill.year), remembered: false, hint: "" };
  }
  if (clues && clues.show) return fromClues(clues, memory);
  const p = trackable(url) ? parseTitle(parse, tabTitle) : null;
  const f = p ? fieldsFromParse(p) : { title: "" };
  return { ...formValues(f.title, f.kind, f.season, f.episode, f.year), remembered: false, hint: "" };
}

// Form fields (strings) to the manualLog message. The prefilled year is kept only
// while the title is unchanged. A picked search result adds its TMDB id, type and year.
export function formToInput(values, prefilled, pick) {
  const kind = values.kind === "episode" ? "episode" : "movie";
  const num = (v) => {
    const n = toInt(v);
    return isPosInt(n) ? n : null;
  };
  const sameTitle = prefilled && cleanText(values.show) === cleanText(prefilled.show);
  const input = {
    kind,
    show: values.show,
    season: kind === "episode" ? num(values.season) : null,
    episode: kind === "episode" ? num(values.episode) : null,
    year: sameTitle && Number.isInteger(prefilled.year) ? prefilled.year : null,
  };
  if (pick) {
    if (Number.isInteger(pick.year)) input.year = pick.year;
    input.tmdbId = pick.id;
    input.mediaType = pick.mediaType;
  }
  return input;
}

// --- Title search (through the open Watchwise tab) ---

export const SEARCH_MIN = 2;

// Swapping a field for another (number box <-> list): where focus goes, or null to leave it.
export function focusHandoff(active, hidden, replacement) {
  return active && hidden && active === hidden ? replacement : null;
}

export const SEARCH_DELAY_MS = 300;
const MAX_RESULTS = 6;
const POSTER_BASE = "https://image.tmdb.org/t/p/";
const POSTER_SIZES = ["w92", "w185"];

export const shouldSearch = (query) => cleanText(query).length >= SEARCH_MIN;

// Request ids for the popup's searches: only the newest one's answer is used.
export function latestOnly() {
  let latest = 0;
  return {
    next: () => ++latest,
    accept: (id) => id === latest,
  };
}

export function normTitle(s) {
  if (typeof s !== "string") return "";
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// The detected show's exact match of the right type, to pre-select; else null.
// Only a single candidate counts: several exact matches are narrowed by the
// prefilled year (+-1) when there is one, and left for the user if still ambiguous.
export function pickDefault(results, detectedShow, kind, year) {
  const want = normTitle(detectedShow);
  if (!want || !Array.isArray(results)) return null;
  const type = kind === "episode" ? "tv" : kind === "movie" ? "movie" : null;
  let hits = results.filter((r) => r && normTitle(r.title) === want && (!type || r.mediaType === type));
  if (hits.length > 1 && Number.isInteger(year)) {
    hits = hits.filter((r) => Number.isInteger(r.year) && Math.abs(r.year - year) <= 1);
  }
  return hits.length === 1 ? hits[0] : null;
}

export const typeLabel = (mediaType) => (mediaType === "tv" ? "Series" : "Film");

export function posterUrl(path, size = "w92") {
  const w = POSTER_SIZES.includes(size) ? size : "w92";
  return typeof path === "string" && /^\/[\w.-]+$/.test(path) ? `${POSTER_BASE}${w}${path}` : null;
}

export function seasonOptions(seasons) {
  if (!Array.isArray(seasons)) return [];
  return seasons.map((s) => {
    const base = `Season ${s.season}`;
    const name = cleanText(s.name);
    return { value: s.season, label: name && name !== base ? `${base} · ${name}` : base };
  });
}

export function episodeOptions(season) {
  if (!season || !Array.isArray(season.episodes)) return [];
  return season.episodes.map((e) => {
    const name = cleanText(e.name);
    return { value: e.episode, label: name ? `Episode ${e.episode} · ${name}` : `Episode ${e.episode}` };
  });
}

// What the result list shows for an appRequest search reply.
export function searchView(reply) {
  if (reply && reply.ok) {
    const items = Array.isArray(reply.data) ? reply.data.slice(0, MAX_RESULTS) : [];
    return items.length ? { state: "results", items, text: "" } : { state: "empty", items: [], text: "No matches. Try the original title or fewer words." };
  }
  const error = reply && reply.error;
  if (error === "no-app") return { state: "no-app", items: [], text: "Open Watchwise to search" };
  if (error === "reload-app") return { state: "reload-app", items: [], text: "Reload the Watchwise tab" };
  if (!reply || error === "timeout") return { state: "timeout", items: [], text: "Watchwise didn't answer" };
  return { state: "error", items: [], text: "Search isn't working right now" };
}

// Shown in the search note while a request is in flight.
export const searchingView = () => ({ state: "searching", items: [], text: "Searching…" });

export function resultMessage(reply) {
  const r = reply && reply.result;
  if (r === "queued") return "Logged ✓";
  if (r === "already") return "Already logged in the last 12 hours";
  if (r === "invalid") return reply.error || "Check the title, season and episode.";
  return "Couldn't log that. Try again.";
}

// The popup's Undo, from the worker's undoLog reply.
export function undoMessage(reply) {
  const r = reply && reply.result;
  if (r === "undone") return "Undone";
  if (r === "gone") return "Already saved — undo it in Watchwise";
  if (r === "missing") return "Already removed";
  return "Couldn't undo that. Try again.";
}

export const syncText = (n) => `${n} waiting to sync`;

// popup.html?tab=<id> when opened in its own window.
export function tabIdFromSearch(search) {
  const v = new URLSearchParams(search || "").get("tab");
  return v && /^\d+$/.test(v) ? Number(v) : null;
}

// "Set season" on the page: focus the season field. The popup window gets
// ?focus=season; the toolbar popup reads a session flag the worker set for the tab.
export function focusSeason(search, flag, tabId, now) {
  return formFocusFor(search, flag, tabId, now) === "season";
}

// Which field the form opens on: "season" (Set season), "title" (Wrong?) or null.
const FOCUS_FIELDS = ["season", "title"];
export function formFocusFor(search, flag, tabId, now) {
  const q = new URLSearchParams(search || "").get("focus");
  if (FOCUS_FIELDS.includes(q)) return q;
  const fresh = flag && FOCUS_FIELDS.includes(flag.field) && flag.tabId === tabId && now - flag.at < PREFILL_MS;
  return fresh ? flag.field : null;
}

// The popup's form starts closed only for a plain open over a detected show; a
// right-click prefill, Wrong?/Set season, or nothing detected opens it.
export function formStart({ detected, prefill, focus }) {
  if (focus) return { open: true, focus };
  if (prefill || !detected) return { open: true, focus: "title" };
  return { open: false, focus: null };
}

// Log now: the detected item. A search pick is used only when it is that title and
// type; the year comes from the clues when they have one.
export function logNowInput(detected, pick) {
  const type = detected.kind === "episode" ? "tv" : "movie";
  const fits = pick && normTitle(pick.title) === normTitle(detected.show) && pick.mediaType === type;
  const input = formToInput({
    show: detected.show, kind: detected.kind, season: detected.season, episode: detected.episode,
  }, detected, fits ? pick : null);
  if (Number.isInteger(detected.year)) input.year = detected.year;
  return input;
}

const NOW_STATUS = {
  tracking: "Tracking", needs: "Needs the season", logged: "Logged ✓", saved: "Saved ✓",
};

// The card's buttons per state: "log" (Log now), "fix" (Not right?), "season" (Set season), "undo".
const NOW_ACTIONS = { tracking: ["log", "fix"], needs: ["season"], logged: ["undo"], saved: [] };

// The popup's "Now watching" card, from core.tabStatus() and the tab's clues.
// `queued` false: the logged item has left the queue, so there is nothing to undo here.
export function nowCard(status, clues, { queued = true } = {}) {
  const state = status && status.state;
  if (!NOW_STATUS[state]) return { title: "", sub: "", statusText: "Nothing playing", percent: 0, showBar: false, actions: [] };
  const c = clues || {};
  const parts = [];
  if (c.kind === "episode" && c.episode != null) {
    parts.push(c.season == null ? `E${c.episode}${c.episodeTitle ? ` · ${c.episodeTitle}` : ""}` : `S${c.season} · E${c.episode}`);
  }
  if (c.site) parts.push(c.site === "netflix" ? "Netflix" : c.site);
  return {
    title: c.show || status.label || "",
    sub: parts.join(" · "),
    statusText: NOW_STATUS[state],
    percent: state === "tracking" ? status.percent || 0 : 0,
    showBar: state === "tracking",
    actions: state === "logged" && !queued ? [] : NOW_ACTIONS[state],
  };
}

// Under Season/Episode: results are listed but no series is picked yet, so the
// fields are plain numbers. Picking one turns them into lists.
export function pickHint({ kind, picked, results }) {
  return kind === "episode" && !picked && results > 0
    ? "Pick the right title above to choose its season and episode."
    : "";
}

// The season list starts on the known season, else the first, so the episode
// list is filled at once (the episode itself is still the user's choice).
export function seasonDefault(options, want) {
  if (!Array.isArray(options) || !options.length) return null;
  return options.some((o) => o.value === want) ? want : options[0].value;
}

export function shortcutText(commands) {
  const c = (commands || []).find((x) => x && x.name === "log-now");
  return `Shortcut: ${(c && c.shortcut) || "Not set"}`;
}

// The episode after season/episode, from the app's seasons data (or null data:
// guess e+1). Null when caught up or the position isn't in the data.
export function upNext(seasons, season, episode) {
  if (!isPosInt(season) || !isPosInt(episode)) return null;
  if (!Array.isArray(seasons) || !seasons.length) return { season, episode: episode + 1, name: "" };
  const at = seasons.findIndex((s) => s.season === season);
  if (at < 0) return null;
  const eps = seasons[at].episodes || [];
  const i = eps.findIndex((e) => e.episode === episode);
  const pick = (s, e) => ({ season: s, episode: e.episode, name: cleanText(e.name) });
  if (i < 0) {
    const e = eps.find((x) => x.episode === episode + 1);
    return e ? pick(season, e) : null;
  }
  if (i + 1 < eps.length) return pick(season, eps[i + 1]);
  const nextSeason = seasons.slice(at + 1).find((s) => s.episodes && s.episodes.length);
  return nextSeason ? pick(nextSeason.season, nextSeason.episodes[0]) : null;
}

export const upNextText = (n) => `Up next: S${n.season} E${n.episode}${n.name ? ` · ${n.name}` : ""}`;

// A queue/recent row in the popup: plain log, "Rated 4★ · …" or "Watchlist · …".
export function itemLabel(d) {
  const item = d || {};
  const name = item.show || "Unknown";
  if (item.action === "want") return `Watchlist \u00B7 ${name}`;
  let se = "";
  if (item.episode != null) {
    se = item.season == null ? ` E${item.episode}${item.episodeTitle ? ` \u00B7 ${item.episodeTitle}` : ""}` : ` S${item.season}\u00B7E${item.episode}`;
  }
  if (item.action === "rate") return `Rated ${item.rating}\u2605 \u00B7 ${name}${se}`;
  return `${name}${se}`;
}
