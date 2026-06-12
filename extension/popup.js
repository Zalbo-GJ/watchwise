import "./parse.js";
import { planGrant, addSite, removeSite, siteKind, originPattern } from "./sites.js";
import { tabStatus, weekSummary, weekText } from "./core.js";
import {
  nowCard, formPrefill, formToInput, prefillFor, resultMessage, tabIdFromSearch, formFocusFor, formStart, logNowInput,
  latestOnly, focusHandoff, pickDefault, episodeOptions, seasonOptions, searchView, posterUrl, typeLabel, pickHint, seasonDefault,
  shouldSearch, SEARCH_DELAY_MS, searchingView, undoMessage, syncText, shortcutText, upNext, upNextText, itemLabel,
} from "./manual.js";

const WATCHWISE_URL = "http://localhost:3010/#/shelf";
const $ = (id) => document.getElementById(id);
const openWatchwise = () => chrome.tabs.create({ url: WATCHWISE_URL });

const scriptIds = (origin) => {
  const h = origin.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { top: `ww-top-${h}`, video: `ww-video-${h}` };
};

async function getSites() {
  const { sites = {} } = await chrome.storage.local.get("sites");
  return sites;
}

async function unregister(ids) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids });
  const have = existing.map((s) => s.id);
  if (have.length) await chrome.scripting.unregisterContentScripts({ ids: have });
}

async function registerVideo(origin, matches) {
  const ids = scriptIds(origin);
  await unregister([ids.video]);
  await chrome.scripting.registerContentScripts([{
    id: ids.video, js: ["readers/video.js"], matches, allFrames: true,
    runAt: "document_idle", persistAcrossSessions: true,
  }]);
}

async function registerSite(origin, patterns) {
  const ids = scriptIds(origin);
  await unregister([ids.top]);
  await chrome.scripting.registerContentScripts([{
    id: ids.top, js: ["parse.js", "readers/general.js", "prompt.js"], css: ["prompt.css"],
    matches: [originPattern(origin)], allFrames: false,
    runAt: "document_idle", persistAcrossSessions: true,
  }]);
  await registerVideo(origin, patterns);
}

async function injectNow(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId }, files: ["parse.js", "readers/general.js", "prompt.js"],
    });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["prompt.css"] });
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, files: ["readers/video.js"],
    });
  } catch {
    // The page may block injection; the registration still applies on next load.
  }
}

async function disableSite(origin) {
  const { sites, revoke } = removeSite(await getSites(), origin);
  const old = scriptIds(origin);
  await unregister([old.top, old.video]);
  await chrome.storage.local.set({ sites });
  if (revoke.length) await chrome.permissions.remove({ origins: revoke });
  // Sites that still use a shared player keep a working video registration.
  for (const [o, s] of Object.entries(sites)) {
    await registerVideo(o, [originPattern(o), ...(s.players || [])]);
  }
}

function setError(msg) {
  $("site-error").textContent = msg || "";
  $("site-error").hidden = !msg;
}

function playerHosts(patterns, page) {
  return patterns.filter((p) => p !== page).map((p) => new URL(p.replace("/*", "/")).host);
}

function showPlayers(hosts) {
  const el = $("site-players");
  el.hidden = hosts.length === 0;
  el.textContent = hosts.length
    ? `This site plays video from ${hosts.join(", ")} — that's included too.`
    : "";
}

// A disclosure button and the element it shows (aria-controls). Returns open(bool).
function disclosure(btn, { onOpen } = {}) {
  const panel = $(btn.getAttribute("aria-controls"));
  const set = (open) => {
    btn.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open && onOpen) onOpen();
  };
  btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
  return set;
}

async function renderSite(tab) {
  const kind = siteKind(tab && tab.url);
  const section = $("site");
  section.hidden = false;
  const note = $("site-note");
  if (kind === "netflix") {
    note.textContent = "Netflix is tracked automatically";
    return;
  }
  if (kind !== "other") {
    note.textContent = "Can't track this page";
    return;
  }
  const origin = new URL(tab.url).origin;
  const pagePattern = originPattern(origin);
  const toggle = $("site-toggle");
  $("site-switch").hidden = false;
  note.textContent = new URL(origin).host;

  const sites = await getSites();
  toggle.checked = Boolean(sites[origin]);
  if (sites[origin]) showPlayers(playerHosts(sites[origin].players || [], pagePattern));

  // Work out what to ask for before the click so the request keeps the user gesture.
  let origins = [pagePattern];
  try {
    const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) || [];
    origins = planGrant(origin, frames.map((f) => f.url));
  } catch {
    // Fall back to the page origin alone.
  }
  if (!sites[origin]) showPlayers(playerHosts(origins, pagePattern));

  toggle.addEventListener("change", () => {
    setError("");
    if (toggle.checked) {
      // Must be the first thing called in the handler: it needs the click's user gesture.
      const asked = chrome.permissions.request({ origins });
      toggle.disabled = true;
      asked
        .then(async (granted) => {
          if (!granted) throw new Error("denied");
          await registerSite(origin, origins);
          await chrome.storage.local.set({ sites: addSite(await getSites(), origin, origins) });
          await injectNow(tab.id);
          showPlayers(playerHosts(origins, pagePattern));
        })
        .catch((e) => {
          toggle.checked = false;
          setError(e.message === "denied" ? "Permission wasn't granted, so this site isn't tracked." : "Couldn't switch tracking on for this site.");
        })
        .finally(() => { toggle.disabled = false; });
    } else {
      toggle.disabled = true;
      disableSite(origin)
        .then(() => showPlayers([]))
        .catch(() => {
          toggle.checked = true;
          setError("Couldn't switch tracking off for this site.");
        })
        .finally(() => { toggle.disabled = false; });
    }
  });
}

async function getTabState(tab) {
  if (!tab || tab.id == null) return null;
  try {
    return await chrome.runtime.sendMessage({ type: "getTab", tabId: tab.id });
  } catch {
    return null;
  }
}

const seasonsCache = new Map(); // tvId -> seasons reply, shared by the form and Up next
let upNextItem = null; // what Log it logs: {input}
let upNextGate = 0;
let nowLoggedId = null; // the item the card's Undo takes back
let popupTab = null; // the tab this popup is about (set in init)

// Redraw the card and the lists after a log, an undo or a Remove.
async function refresh() {
  const fresh = await getTabState(popupTab);
  await Promise.all([renderNow(fresh), renderLists()]);
}

async function renderNow(state) {
  let recent = [];
  let queue = [];
  try {
    ({ recent = [], queue = [] } = await chrome.storage.local.get(["recent", "queue"]));
  } catch {
    // Show the card without the saved state.
  }
  const status = tabStatus(state, recent);
  nowLoggedId = state && state.logged ? state.logged.id : null;
  const queued = nowLoggedId != null && queue.some((d) => d.id === nowLoggedId);
  const card = nowCard(status, state && state.clues, { queued });
  const empty = card.statusText === "Nothing playing";
  $("now").hidden = empty;
  if (empty) return card;
  $("now-status").dataset.state = status.state;
  $("now-title").textContent = card.title;
  $("now-sub").textContent = card.sub;
  $("now-sub").hidden = !card.sub;
  $("now-status").textContent = card.statusText;
  $("now-bar").hidden = !card.showBar;
  // The bar runs to the 85% mark, where the show is logged.
  $("now-fill").style.width = `${card.percent * 0.85}%`;
  $("now-bar").setAttribute("aria-valuenow", String(card.percent));
  $("now-log").hidden = !card.actions.includes("log");
  $("now-fix").hidden = !card.actions.includes("fix");
  $("now-season").hidden = !card.actions.includes("season");
  $("now-undo").hidden = !card.actions.includes("undo");
  $("now-actions").hidden = card.actions.length === 0;
  // Not awaited: the seasons request can take seconds and must not hold the rest of the popup.
  renderUpNext(status.state, [...queue, ...recent].find((d) => d.id === nowLoggedId)).catch(() => {});
  return card;
}

// "Up next" under a logged/saved episode. Seasons come through the app when the
// item has a TMDB id; otherwise (or if the app is closed) the next number is guessed.
async function renderUpNext(state, item) {
  const gate = ++upNextGate;
  const el = $("up-next");
  upNextItem = null;
  el.hidden = true;
  if (!["logged", "saved"].includes(state) || !item || item.kind !== "episode" || !Number.isInteger(item.season)) return;
  let data = null;
  if (item.tmdbId != null) {
    let reply = seasonsCache.get(item.tmdbId);
    if (!reply) reply = await appRequest({ op: "seasons", tvId: item.tmdbId });
    if (reply && reply.ok && Array.isArray(reply.data) && reply.data.length) {
      seasonsCache.set(item.tmdbId, reply);
      data = reply.data;
    }
  }
  if (gate !== upNextGate) return;
  const next = upNext(data, item.season, item.episode);
  if (!next) return;
  const pick = item.tmdbId != null && item.mediaType ? { id: item.tmdbId, mediaType: item.mediaType } : null;
  const input = formToInput({ show: item.show, kind: "episode", season: next.season, episode: next.episode }, null, pick);
  if (Number.isInteger(item.year)) input.year = item.year;
  upNextItem = { input };
  $("up-next-text").textContent = upNextText(next);
  el.hidden = false;
}

// A settings flag switch: absent = on.
async function initSettingToggle(id, flag) {
  const toggle = $(id);
  try {
    const { settings = {} } = await chrome.storage.local.get("settings");
    toggle.checked = !(settings && settings[flag] === false);
  } catch {
    // Default on.
  }
  toggle.addEventListener("change", async () => {
    try {
      const { settings = {} } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({ settings: { ...settings, [flag]: toggle.checked } });
    } catch {
      toggle.checked = !toggle.checked;
    }
  });
}

const initToasts = () => initSettingToggle("toasts-toggle", "toasts");
const initBgSync = () => initSettingToggle("bgsync-toggle", "bgSync");
const initAlerts = () => initSettingToggle("alerts-toggle", "episodeAlerts");

const label = itemLabel;

function resultTag(r) {
  if (typeof r === "string") return r;
  return r && typeof r.status === "string" ? r.status : "";
}

function li(title, tag, button) {
  const item = document.createElement("li");
  const t = document.createElement("span");
  t.className = "title";
  t.textContent = title;
  item.appendChild(t);
  if (tag) {
    const g = document.createElement("span");
    g.className = "tag";
    g.textContent = tag;
    item.appendChild(g);
  }
  if (button) item.appendChild(button);
  return item;
}

async function renderWeek() {
  const el = $("week-line");
  let text = "";
  try {
    const { history = [] } = await chrome.storage.local.get("history");
    text = weekText(weekSummary(history, Date.now()));
  } catch {
    // No line without the history.
  }
  el.textContent = text;
  el.hidden = !text;
}

async function renderLists() {
  renderWeek();
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  $("queue").hidden = queue.length === 0;
  $("queue-title").textContent = syncText(queue.length);
  const ql = $("queue-list");
  ql.replaceChildren();
  for (const d of queue) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn ghost";
    b.textContent = "Remove";
    // Through the worker (one at a time with other writes), so tabs that logged it forget it.
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await chrome.runtime.sendMessage({ type: "undoLog", id: d.id, tabId: popupTab && popupTab.id != null ? popupTab.id : null });
      } catch {
        // popup closing; the list redraws next time
      }
      await refresh();
    });
    ql.appendChild(li(label(d), "", b));
  }
  const last = recent.slice(0, 5); // recent is stored newest first
  const rl = $("recent-list");
  rl.replaceChildren();
  for (const d of last) rl.appendChild(li(label(d), resultTag(d.result)));
  $("recent-empty").hidden = last.length > 0;
}

// A right-click prefill for this tab, used once.
async function takePrefill(tabId) {
  try {
    const { manualPrefill } = await chrome.storage.session.get("manualPrefill");
    const fromQuery = tabIdFromSearch(location.search) != null;
    const p = prefillFor(manualPrefill, tabId, Date.now(), { fromQuery });
    if (p) await chrome.storage.session.remove("manualPrefill");
    return p;
  } catch {
    return null;
  }
}

// The worker's "focus a field" flag for this tab (or ?focus=season|title), used once:
// "season" after Set season, "title" after Wrong? on the page.
async function takeFormFocus(tabId) {
  try {
    const { formFocus } = await chrome.storage.session.get("formFocus");
    if (formFocus) await chrome.storage.session.remove("formFocus");
    return formFocusFor(location.search, formFocus, tabId, Date.now());
  } catch {
    return formFocusFor(location.search, null, tabId, Date.now());
  }
}
