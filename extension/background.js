import "./parse.js";
import {
  newTabState, onProgress, onClues, cluesFromMedia, siteFromHostname, toDetection, ack, alreadyTracked, rateItem, resolveRateId,
  queueable, watchlistTarget, addWant, rememberSeason, normalizeShow, withSeasonMemory, dropUnqueueable, isDeclined, markDeclined,
  tabStatus, badgeFor, globalBadge, GLOBAL_PURPLE, detectionKeyOf, findTracked, syncPlan, newSyncState,
  recordHistory, forgetHistory, dueAlerts,
} from "./core.js";
import { siteForUrl, buildManualDetection, commandAction, buildPrefill, hasCompleteClues, promptRuns } from "./manual.js";

const MENU_ID = "log-to-watchwise";
const WANT_MENU_ID = "add-to-watchlist";
const APP_URL = "http://localhost:3010/*"; // live app tabs: popup search relay and background sync

const tabKey = (tabId) => `tab:${tabId}`;

async function loadTab(tabId) {
  const got = await chrome.storage.session.get(tabKey(tabId));
  return got[tabKey(tabId)] || newTabState();
}

// Every tab-state save refreshes the toolbar badge first.
async function saveTab(tabId, state) {
  const next = await refreshBadge(tabId, state);
  return chrome.storage.session.set({ [tabKey(tabId)]: next });
}

const sameBadge = (a, b) => !!a && !!b && a.text === b.text && a.color === b.color && a.title === b.title && !!a.none === !!b.none;

// Global badge: the queue length. `backedOff` is flipped by background sync (later task).
let backedOff = false;
let queueCount = null; // null until first read

async function currentQueueCount() {
  if (queueCount == null) {
    const { queue } = await chrome.storage.local.get("queue");
    queueCount = Array.isArray(queue) ? queue.length : 0;
  }
  return queueCount;
}

async function refreshGlobalBadge(queue) {
  if (Array.isArray(queue)) queueCount = queue.length;
  const badge = globalBadge(await currentQueueCount(), backedOff);
  try {
    await chrome.action.setBadgeText({ text: badge.text });
    await chrome.action.setBadgeBackgroundColor({ color: badge.color });
    await chrome.action.setTitle({ title: badge.title });
  } catch (e) {
    // badge API unavailable; ignore
  }
  // Chrome has no documented way to clear a tab-specific title, so tabs showing the
  // global look keep their hover title current by re-saving it.
  serial(refreshNoneTabs).catch(() => {});
}

async function refreshNoneTabs() {
  const all = await chrome.storage.session.get(null);
  for (const [key, state] of Object.entries(all)) {
    if (!key.startsWith("tab:") || !state || !state.badge || !state.badge.none) continue;
    const next = await refreshBadge(Number(key.slice(4)), state);
    if (next !== state) await chrome.storage.session.set({ [key]: next });
  }
}

// Progress arrives every ~2 s: call the badge APIs only when something changed.
async function refreshBadge(tabId, state, recent) {
  if (recent === undefined && state.logged) ({ recent = [] } = await chrome.storage.local.get("recent"));
  const badge = badgeFor(tabStatus(state, recent || []));
  const none = badge.text === "" && badge.title === "Watchwise";
  // A tab with no status of its own must not hide the global count: null clears the
  // tab-specific text so Chrome falls back to the global one.
  if (none) {
    badge.title = globalBadge(await currentQueueCount(), backedOff).title;
    badge.color = GLOBAL_PURPLE; // a tab colour would override the global one
    badge.none = true;
  }
  if (sameBadge(badge, state.badge)) return state;
  try {
    await chrome.action.setBadgeText({ tabId, text: none ? null : badge.text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await chrome.action.setTitle({ tabId, title: badge.title });
  } catch (e) {
    return state; // tab gone
  }
  return { ...state, badge };
}

// Toasts only where the card runs (Netflix, switched-on sites), unless switched off.
// "off" (switched off / not a card page) won't change mid-detection; "gone" might be transient.
async function toastsAllowed(tabId) {
  const { settings = {} } = await chrome.storage.local.get("settings");
  if (settings && settings.toasts === false) return "off";
  const { sites = {} } = await chrome.storage.local.get("sites");
  try {
    return promptRuns((await chrome.tabs.get(tabId)).url, sites) ? "yes" : "off";
  } catch (e) {
    return "gone";
  }
}

// Returns "sent", "off" or "failed".
async function sendToast(tabId, kind, detection) {
  const allowed = await toastsAllowed(tabId);
  if (allowed !== "yes") return allowed === "off" ? "off" : "failed";
  const needsSeason = detection.kind === "episode" && detection.season == null;
  try {
    await chrome.tabs.sendMessage(tabId, { type: "toast", kind, detection, needsSeason }, { frameId: 0 });
    return "sent";
  } catch (e) {
    return "failed"; // no content script listening; try again on the next message
  }
}

const recognisable = (c) => !!c && (hasCompleteClues(c) || (c.kind === "episode" && c.season == null));

// Once per detection per tab. `toasted` lives in session tab state, so a worker
// restart doesn't repeat it; clues -> null -> new clues (autoplay) toasts again.
// `toastSkipped` remembers "toasts off / not a card page" for this detection, so
// progress every ~2 s doesn't re-check storage and the tab.
async function maybeRecognisedToast(tabId, state) {
  const c = state.clues;
  if (!recognisable(c)) return state;
  const key = detectionKeyOf(c);
  if (state.toasted === key || state.toastSkipped === key || (state.logged && state.logged.key === key)) return state;
  const r = await sendToast(tabId, "recognised", toDetection(state, Date.now(), false));
  if (r === "sent") return { ...state, toasted: key };
  if (r === "off") return { ...state, toastSkipped: key };
  return state;
}

const markLogged = (state, d, key = detectionKeyOf(d)) => ({ ...state, logged: { id: d.id, key } });

// The tab's detected show and a typed title name the same show, unless clearly different.
function sameShow(c, d) {
  const seen = c && c.show ? normalizeShow(c.show) : "";
  const typed = normalizeShow(d.show);
  return !!seen && !!typed && (seen.includes(typed) || typed.includes(seen));
}

// A manual log from a tab. "Set season" on a season-less episode, or a "Wrong?"
// correction of the same show: the tab's clues follow what was typed, so the badge
// shows it logged. A correction to anything else declines the wrong detection, so
// the 85% auto-save skips it. Returns the new state and the key `logged` holds.
function followManualLog(state, d) {
  const c = state.clues;
  const key = c ? detectionKeyOf(c) : null;
  const correcting = key != null && state.correctingKey === key;
  let s = state.correctingKey != null ? { ...state, correctingKey: null } : state;
  if (correcting && detectionKeyOf(d) !== key) s = markDeclined(s, c);
  const sameSeries = !!c && c.kind === "episode" && d.kind === "episode" && c.site === d.site && sameShow(c, d);
  let clues = null;
  if (sameSeries && c.season == null && c.episode === d.episode) {
    clues = { ...c, season: d.season, seasonFrom: "memory" };
  } else if (sameSeries && correcting) {
    clues = { ...c, season: d.season, episode: d.episode, episodeTitle: d.episode === c.episode ? c.episodeTitle : null };
    delete clues.seasonFrom;
  }
  if (!clues) return { state: s, key: detectionKeyOf(d) };
  const next = detectionKeyOf(clues);
  return { state: { ...s, clues, toasted: next }, key: next };
}

// A detection queued from a tab: remember it for the badge and tell the page.
async function loggedFromTab(tabId, d, manual = false) {
  if (tabId == null) return;
  let state;
  try {
    await chrome.tabs.get(tabId);
    state = await loadTab(tabId);
  } catch (e) {
    return; // tab gone
  }
  const r = manual ? followManualLog(state, d) : { state, key: detectionKeyOf(d) };
  await saveTab(tabId, markLogged(r.state, d, r.key));
  await sendToast(tabId, "logged", d);
}

// Every detection goes through here. Returns "queued", "already" (12 h dedupe)
// or "invalid" (e.g. an episode with no season, which the app can't take yet).
async function addToQueue(d) {
  if (!queueable(d)) return "invalid";
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  if (alreadyTracked(queue, recent, d, Date.now())) return "already";
  const { history = [] } = await chrome.storage.local.get("history");
  await chrome.storage.local.set({ queue: [...queue, d], history: recordHistory(history, d, Date.now()) });
  return "queued";
}

async function getSeasonMemory() {
  const { seasonMemory = {} } = await chrome.storage.local.get("seasonMemory");
  return seasonMemory;
}

// Netflix page-reader parse: fill a missing season from memory, keep memory current.
async function applySeasonMemory(msg) {
  if (msg.site !== "netflix" || !msg.parsed) return msg;
  const memory = await getSeasonMemory();
  const r = withSeasonMemory(msg.parsed, memory, Date.now());
  if (r.memory !== memory) await chrome.storage.local.set({ seasonMemory: r.memory });
  return r.parsed === msg.parsed ? msg : { ...msg, parsed: r.parsed };
}

async function siteOfTab(tabId) {
  if (tabId == null) return "manual";
  try {
    return siteForUrl((await chrome.tabs.get(tabId)).url);
  } catch (e) {
    return "manual"; // tab gone
  }
}

async function handleManualLog(msg) {
  const site = await siteOfTab(msg.tabId);
  const built = buildManualDetection(msg.detection, site, Date.now());
  if (built.error) return { result: "invalid", error: built.error };
  const d = built.detection;
  const result = await addToQueue(d);
  if (result === "queued") {
    // The popup's "Not right?" is the same correction as the page's "Wrong?".
    if (msg.correcting) await markCorrecting(msg.tabId);
    await loggedFromTab(msg.tabId, d, true);
  }
  if (site === "netflix" && d.kind === "episode") {
    // Key the memory by the name the page reader sees, so later episodes find it,
    // unless the typed title is clearly a different show.
    const c = (await loadTab(msg.tabId)).clues;
    const show = c && c.site === "netflix" && c.kind === "episode" && sameShow(c, d) ? c.show : d.show;
    const memory = await getSeasonMemory();
    const next = rememberSeason(memory, show, d.season, d.episode, Date.now());
    if (next !== memory) await chrome.storage.local.set({ seasonMemory: next });
  }
  return result === "queued" ? { result, id: d.id } : { result };
}

// Popup "Undo" (and queue Remove): take a still-queued item back out. Tabs that
// logged it forget it, and the item is declined on them and on the asking tab, so the
// 85% auto-save doesn't log it again. "gone" = already synced, "missing" = neither.
async function handleUndoLog(msg) {
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  const item = queue.find((d) => d && d.id === msg.id);
  if (!item) return { result: recent.some((d) => d && d.id === msg.id) ? "gone" : "missing" };
  const { history = [] } = await chrome.storage.local.get("history");
  await chrome.storage.local.set({ queue: queue.filter((d) => d !== item), history: forgetHistory(history, msg.id) });
  const all = await chrome.storage.session.get(null);
  const ids = new Set();
  for (const [k, state] of Object.entries(all)) {
    if (k.startsWith("tab:") && state && state.logged && state.logged.id === msg.id) ids.add(Number(k.slice(4)));
  }
  if (msg.tabId != null) ids.add(msg.tabId);
  for (const tabId of ids) {
    try {
      await chrome.tabs.get(tabId);
    } catch (e) {
      continue; // tab gone
    }
    const state = await loadTab(tabId);
    const mine = !!state.logged && state.logged.id === msg.id;
    let next = markDeclined(mine ? { ...state, logged: null } : state, item);
    // The tab's detection too, when that is what was logged (a corrected title).
    if (mine && state.clues && state.logged.key === detectionKeyOf(state.clues)) next = markDeclined(next, state.clues);
    await saveTab(tabId, next);
  }
  return { result: "undone" };
}

// chrome.action.openPopup needs Chrome 127+.
async function openPopup() {
  try {
    await chrome.action.openPopup();
    return true;
  } catch (e) {
    return false;
  }
}

async function activeTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  } catch (e) {
    return null;
  }
}

// Alt+Shift+W: ask on the page now (skipping the 85% wait, not the dedupe), else open the form.
async function handleCommand() {
  const tab = await activeTab();
  if (tab && tab.id != null) {
    const state = await loadTab(tab.id);
    const { sites = {}, queue = [], recent = [] } = await chrome.storage.local.get(["sites", "queue", "recent"]);
    if (commandAction(state, tab.url, sites) === "ask") {
      const detection = toDetection(state, Date.now(), false);
      if (queueable(detection) && !alreadyTracked(queue, recent, detection, Date.now())) {
        try {
          await chrome.tabs.sendMessage(tab.id, { type: "ask", detection }, { frameId: 0 });
          await saveTab(tab.id, { ...state, asked: true });
          return;
        } catch (e) {
          // no card on this page; fall back to the form
        }
      }
    }
  }
  await openPopup();
}

// Right-click "Log to Watchwise": prefill the form, then open it.
async function handleMenuClick(info, tab) {
  const tabId = tab && tab.id != null && tab.id >= 0 ? tab.id : null;
  const state = tabId != null ? await loadTab(tabId) : null;
  const prefill = buildPrefill(info, tabId != null ? tab : null, state, globalThis.Watchwise?.parseCandidates, Date.now());
  await chrome.storage.session.set({ manualPrefill: prefill });
  await openForm(tabId);
}

// From the page's toast. "Wrong?"/"Set season" (correcting) remember the detection
// being corrected, so the manual log that follows can decline it.
async function markCorrecting(tabId) {
  if (tabId == null) return;
  const state = await loadTab(tabId);
  if (state.clues) {
    await chrome.storage.session.set({ [tabKey(tabId)]: { ...state, correctingKey: detectionKeyOf(state.clues) } });
  }
}

async function handleOpenForm(tabId, msg) {
  if (msg.correcting) await markCorrecting(tabId);
  await openForm(tabId, msg.focus === "season" ? "season" : msg.correcting ? "title" : null);
}

// The popup form; a popup window for the tab when openPopup isn't available.
// `focus` "season" asks the form to focus the season field.
async function openForm(tabId, focus = null) {
  if (focus) await chrome.storage.session.set({ formFocus: { field: focus, tabId, at: Date.now() } });
  else await chrome.storage.session.remove("formFocus");
  if (await openPopup()) return;
  try {
    const params = [];
    if (tabId != null) params.push(`tab=${tabId}`);
    if (focus) params.push(`focus=${focus}`);
    const query = params.length ? `?${params.join("&")}` : "";
    await chrome.windows.create({ url: chrome.runtime.getURL(`popup.html${query}`), type: "popup", width: 380, height: 600 });
  } catch (e) {
    // nothing else to try
  }
}

function createMenu() {
  const done = () => void chrome.runtime.lastError;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      { id: MENU_ID, title: "Log to Watchwise", contexts: ["page", "selection", "video", "link"] },
      done
    );
    chrome.contextMenus.create(
      { id: WANT_MENU_ID, title: "Add to Watchwise watchlist", contexts: ["page", "link", "selection"] },
      done
    );
  });
}

// Right-click "Add to Watchwise watchlist": queue a want for what was clicked.
// Nothing recognisable falls back to the prefilled form.
async function handleWantClick(info, tab) {
  const target = watchlistTarget({
    url: (tab && tab.url) || info.pageUrl, title: tab && tab.title,
    selectionText: info.selectionText, linkUrl: info.linkUrl, linkText: info.linkText,
  });
  if (!target) return handleMenuClick(info, tab);
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  const r = addWant(queue, recent, target, Date.now());
  if (!r.added) return;
  await chrome.storage.local.set({ queue: r.queue });
  const name = target.show ? (target.year ? `${target.show} (${target.year})` : target.show) : "";
  try {
    const p = chrome.notifications.create({
      type: "basic", iconUrl: "icons/icon128.png", title: "Added to your watchlist",
      message: name ? `${name} \u2014 saved once Watchwise syncs` : "Saved once Watchwise syncs",
    });
    if (p && p.catch) p.catch(() => {});
  } catch (e) {
    // the notification is a courtesy
  }
}

async function handleDecline(tabId, detection) {
  await saveTab(tabId, markDeclined(await loadTab(tabId), detection));
}

// Worker startup: drop queued episodes without a season (left by an earlier build).
async function purgeQueue() {
  const { queue } = await chrome.storage.local.get("queue");
  if (!Array.isArray(queue)) return;
  const kept = dropUnqueueable(queue);
  if (kept !== queue) await chrome.storage.local.set({ queue: kept });
}

async function handleAck(msg) {
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  const next = ack({ queue, recent }, msg.id, msg.result);
  await chrome.storage.local.set({ queue: next.queue, recent: next.recent });
  // Tabs that queued this item show "saved". Closed tabs have no session state.
  const all = await chrome.storage.session.get(null);
  for (const [k, state] of Object.entries(all)) {
    if (!k.startsWith("tab:") || !state || !state.logged || state.logged.id !== msg.id) continue;
    const updated = await refreshBadge(Number(k.slice(4)), state, next.recent);
    if (updated !== state) await chrome.storage.session.set({ [k]: updated });
  }
  // After the badges: a sync failure must not cost the tabs their "saved" state.
  try {
    await syncStep({ type: "acked", queued: next.queue.length });
  } catch (e) {
    console.warn("Watchwise: background sync step failed", e);
  }
}

// A star click on the card. Rate items skip the 12 h dedupe on purpose.
async function handleRate(msg) {
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  const r = rateItem(queue, recent, resolveRateId(queue, recent, msg.id, msg.detection, Date.now()), msg.rating, Date.now());
  if (r.changed) await chrome.storage.local.set({ queue: r.queue });
}

async function handleConfirmYes(tabId, detection) {
  const d = { ...detection, confirmed: true };
  const result = await addToQueue(d);
  if (result === "queued") await loggedFromTab(tabId, d);
  return { ok: true, result };
}

async function handleTabMessage(tabId, msg) {
  let state = await loadTab(tabId);
  if (msg.type === "clues") {
    state = onClues(state, await applySeasonMemory(msg), globalThis.Watchwise?.parseGeneral);
  } else {
    if (!state.clues && msg.media) {
      let site = "";
      try {
        site = siteFromHostname(new URL((await chrome.tabs.get(tabId)).url).hostname);
      } catch (e) {
        // tab gone; leave site empty
      }
      if (site) {
        state = onClues(state, { site, source: "media", candidates: cluesFromMedia(msg.media) }, globalThis.Watchwise?.parseGeneral);
      }
    }
    const r = onProgress(state, msg, Date.now());
    state = r.tabState;
    if (r.event === "threshold") {
      const detection = state.clues ? toDetection(state, Date.now(), false) : null;
      if (!state.clues) {
        // No idea what this is: stay quiet, and let it fire again once clues arrive.
        state = { ...state, fired: false };
      } else if (!queueable(detection)) {
        // Episode with no season yet: neither queued nor asked. New clues (a season
        // from memory or the popup form) reset the tab and let it fire again.
      } else if (state.logged && state.logged.key === detectionKeyOf(detection)) {
        // Already logged from this tab (e.g. by hand under a slightly different title).
      } else if (state.clues.site === "netflix" && state.clues.source !== "media") {
        // Skipped when the user said No on the card for this episode (Alt+Shift+W).
        if (!isDeclined(state, detection)) {
          const d = { ...detection, confirmed: true };
          const result = await addToQueue(d);
          if (result === "queued") {
            state = markLogged(state, d);
            await saveTab(tabId, state);
            state = await loadTab(tabId); // keeps the badge saveTab just stored
            await sendToast(tabId, "logged", d);
          } else if (result === "already") {
            // Queued or synced within 12 h: show that item's logged/saved state.
            const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
            const hit = findTracked(queue, recent, d, Date.now());
            if (hit) state = markLogged(state, hit);
          }
        }
      } else if (!state.asked) {
        const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
        if (alreadyTracked(queue, recent, detection, Date.now())) {
          // queued or synced within 12 h: don't ask again
          state = { ...state, asked: true };
        } else {
          try {
            await chrome.tabs.sendMessage(tabId, { type: "ask", detection }, { frameId: 0 });
            state = { ...state, asked: true };
          } catch (e) {
            // prompt not delivered: leave asked false and fire again so we retry
            state = { ...state, fired: false };
          }
        }
      }
    }
  }
  state = await maybeRecognisedToast(tabId, state);
  await saveTab(tabId, state);
}

// Handlers run one at a time so read-modify-write on storage never interleaves.
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

serial(purgeQueue);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.queue) {
    const queue = changes.queue.newValue || [];
    refreshGlobalBadge(queue);
    serial(() => syncQueueChanged(Array.isArray(queue) ? queue.length : 0)).catch(() => {});
  }
  if (area === "local" && changes.settings) {
    const was = !((changes.settings.oldValue || {}).bgSync === false);
    const now = !((changes.settings.newValue || {}).bgSync === false);
    if (!was && now) serial(kickSync).catch(() => {});
  }
});
serial(restoreBackoff);
refreshGlobalBadge();

// Background-tab sync: with items queued and no Watchwise tab open, open the app in an
// inactive tab, let the bridge drain the queue, then close it. State machine: syncPlan.
// One alarm "sync" carries every scheduled check. Chrome's alarm minimum (~30 s in
// production) means the 15 s debounce fires at that minimum; syncPlan accepts late ticks.
const SYNC_URL = "http://localhost:3010/#/shelf?sync=1";
const SYNC_ALARM = "sync";

async function loadSync() {
  const { syncTab } = await chrome.storage.session.get("syncTab");
  return syncTab || newSyncState();
}

async function bgSyncOn() {
  const { settings = {} } = await chrome.storage.local.get("settings");
  return !(settings && settings.bgSync === false);
}

async function appTabLive(exceptTabId = null) {
  try {
    const tabs = await chrome.tabs.query({ url: APP_URL, discarded: false });
    return (tabs || []).some((t) => t && t.id != null && t.id !== exceptTabId);
  } catch (e) {
    return false;
  }
}

async function openSyncTab() {
  let windowId;
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
    if (win && win.id != null) windowId = win.id;
  } catch (e) {
    // no normal window: let Chrome pick
  }
  const opts = { url: SYNC_URL, active: false };
  if (windowId != null) opts.windowId = windowId;
  return chrome.tabs.create(opts);
}

function setBackedOff(state) {
  const off = (state.backoffUntil || 0) > Date.now();
  if (off === backedOff) return;
  backedOff = off;
  refreshGlobalBadge(); // not awaited: it queues its own serial job
}

// Feeds one event (and any it leads to) through syncPlan. Runs inside a serial job.
async function syncStep(first) {
  const events = [first];
  let state = await loadSync();
  while (events.length) {
    const r = syncPlan(state, events.shift(), Date.now());
    if (r.state !== state) {
      state = r.state;
      await chrome.storage.session.set({ syncTab: state });
    }
    for (const a of r.actions) {
      if (a.do === "schedule") {
        try {
          await chrome.alarms.create(SYNC_ALARM, { when: a.at });
        } catch (e) {
          // alarms unavailable
        }
      } else if (a.do === "close") {
        try {
          await chrome.tabs.remove(a.tabId);
        } catch (e) {
          // already gone
        }
      } else if (a.do === "open") {
        try {
          const tab = await openSyncTab();
          events.push(tab && tab.id != null ? { type: "opened", tabId: tab.id } : { type: "navError", tabId: null });
        } catch (e) {
          events.push({ type: "navError", tabId: null });
        }
      }
    }
  }
  setBackedOff(state);
}

async function syncQueueChanged(queued) {
  await syncStep({ type: "queueChanged", queued, appTabLive: await appTabLive(), bgSync: await bgSyncOn() });
}

// Items already waiting (browser start, install, bgSync switched back on) get a check too.
async function kickSync() {
  const { queue } = await chrome.storage.local.get("queue");
  await syncQueueChanged(Array.isArray(queue) ? queue.length : 0);
}

async function syncTick() {
  const { tabId } = await loadSync();
  await syncStep({ type: "tick", appTabLive: await appTabLive(tabId), bgSync: await bgSyncOn() });
}

// The bridge saw the app's `ready`: the sync tab is up, or the user opened Watchwise.
async function handleAppReady(tabId) {
  const { tabId: syncTabId } = await loadSync();
  await syncStep(tabId != null && tabId === syncTabId ? { type: "ready" } : { type: "userAppTab" });
}

// Worker restart: the badge title follows a back-off still in force.
async function restoreBackoff() {
  setBackedOff(await loadSync());
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === EPISODES_ALARM) return serial(checkEpisodes);
  if (!alarm || alarm.name !== SYNC_ALARM) return undefined;
  return serial(syncTick);
});

chrome.tabs.onActivated.addListener((info) => {
  if (!info || info.tabId == null) return undefined;
  return serial(() => syncStep({ type: "activated", tabId: info.tabId }));
});

chrome.webNavigation.onErrorOccurred.addListener((details) => {
  if (!details || details.frameId !== 0) return undefined;
  return serial(() => syncStep({ type: "navError", tabId: details.tabId }));
});

// Popup search: relay to a Watchwise tab. Read-only, so it skips `serial`.
const APP_TIMEOUT_MS = 5000;
const APP_SEASONS_TIMEOUT_MS = 15000; // one request per season, so long shows take a while
let appReqCounter = 0;

async function relayAppRequest(msg) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: APP_URL, discarded: false });
  } catch (e) {
    tabs = [];
  }
  // Newest first: a stale tab (orphaned bridge after an extension reload) is tried last.
  const live = (tabs || []).filter((t) => t && t.id != null)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (!live.length) return { ok: false, error: "no-app" };
  const req = { type: "appRequest", reqId: `r${Date.now()}-${++appReqCounter}`, op: msg.op };
  if (msg.query !== undefined) req.query = msg.query;
  if (msg.tvId !== undefined) req.tvId = msg.tvId;
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: "timeout" }),
      msg.op === "seasons" ? APP_SEASONS_TIMEOUT_MS : APP_TIMEOUT_MS);
  });
  const answer = (async () => {
    for (const tab of live) {
      try {
        const r = await chrome.tabs.sendMessage(tab.id, req, { frameId: 0 });
        if (r && typeof r === "object") return r;
      } catch (e) {
        // no receiver in this tab: try the next
      }
    }
    return { ok: false, error: "reload-app" };
  })();
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return false;
  if (msg.type === "appRequest") {
    if (msg.op !== "search" && msg.op !== "seasons") return false;
    relayAppRequest(msg).then((r) => {
      try {
        sendResponse(r);
      } catch (e) {
        // popup closed
      }
    });
    return true;
  }
  const tabId = sender.tab ? sender.tab.id : msg.tabId;
  let job;
  switch (msg.type) {
    case "progress":
    case "clues":
      if (!sender.tab) return false;
      job = () => handleTabMessage(tabId, msg);
      break;
    case "confirm":
      if (!msg.detection) return false;
      if (msg.answer === "yes") {
        job = () => handleConfirmYes(sender.tab ? tabId : null, msg.detection);
      } else if (sender.tab) {
        job = () => handleDecline(tabId, msg.detection);
      } else {
        return false;
      }
      break;
    case "rate":
      job = () => handleRate(msg);
      break;
    case "ack":
      job = () => handleAck(msg);
      break;
    case "openForm":
      job = () => handleOpenForm(sender.tab ? sender.tab.id : null, msg);
      break;
    case "getTab":
      job = () => loadTab(msg.tabId);
      break;
    case "manualLog":
      // From the popup. Use msg.tabId: a popup opened in its own window has a sender tab of its own.
      job = () => handleManualLog(msg);
      break;
    case "undoLog":
      job = () => handleUndoLog(msg);
      break;
    case "upcoming":
      if (!sender.tab || !Array.isArray(msg.items)) return false;
      job = () => handleUpcoming(msg.items);
      break;
    case "appReady":
      if (!sender.tab) return false;
      job = () => handleAppReady(sender.tab.id);
      break;
    default:
      return false;
  }
  serial(job).then(
    (result) => sendResponse(
      msg.type === "getTab" || msg.type === "manualLog" || msg.type === "undoLog" || (msg.type === "confirm" && result) ? result : { ok: true }
    ),
    (err) => sendResponse({ ok: false, error: String(err) })
  );
  return true;
});

// New-episode alerts: the app pushes the upcoming list; a daily alarm (and startup, and every
// new list) notifies each episode that has aired, once.
const EPISODES_ALARM = "episodes";

const localToday = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

async function checkEpisodes() {
  const { upcoming = [], notified = {}, settings = {} } = await chrome.storage.local.get(["upcoming", "notified", "settings"]);
  if (settings && settings.episodeAlerts === false) return;
  const r = dueAlerts(upcoming, notified, localToday());
  for (const it of r.due) {
    try {
      const p = chrome.notifications.create(`ep:${it.tmdbId}:${it.season}:${it.episode}`, {
        type: "basic", iconUrl: "icons/icon128.png", title: "New episode",
        message: `${it.show} S${it.season} E${it.episode} is out`,
      });
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      // the notification is a courtesy
    }
  }
  if (r.due.length || Object.keys(r.notified).length !== Object.keys(notified).length) {
    await chrome.storage.local.set({ notified: r.notified });
  }
}

async function handleUpcoming(items) {
  await chrome.storage.local.set({ upcoming: items });
  await checkEpisodes();
}

async function setupEpisodes() {
  try {
    await chrome.alarms.create(EPISODES_ALARM, { periodInMinutes: 1440 });
  } catch (e) {
    // alarms unavailable
  }
  await checkEpisodes();
}

chrome.notifications.onClicked.addListener((id) => {
  const m = /^ep:(\d+):/.exec(String(id));
  if (!m) return undefined;
  return chrome.tabs.create({ url: `http://localhost:3010/#/title/tv/${m[1]}` });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  serial(async () => {
    await chrome.storage.session.remove(tabKey(tabId));
    await syncStep({ type: "closed", tabId });
  });
});

// A full page load (or reload) resets the tab's badge in Chrome, so drop the cached
// one; the next message redraws it. A different origin is a different video.
async function handleCommitted(tabId, url) {
  const got = await chrome.storage.session.get(tabKey(tabId));
  const state = got[tabKey(tabId)];
  if (!state) return;
  let origin = "null";
  try {
    origin = new URL(url).origin;
  } catch (e) {
    // treat as a new origin
  }
  let site = "manual";
  try {
    site = siteForUrl(url);
  } catch (e) {
    // not a web page
  }
  const moved = state.origin ? state.origin !== origin : !!state.clues && state.clues.site !== site;
  const next = moved ? { ...newTabState(), declined: state.declined, origin } : { ...state, badge: null, origin };
  await chrome.storage.session.set({ [tabKey(tabId)]: next });
}

chrome.webNavigation.onCommitted.addListener((details) => {
  if (!details || details.frameId !== 0) return undefined;
  return serial(() => handleCommitted(details.tabId, details.url));
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "log-now") return undefined;
  return serial(handleCommand);
});

chrome.runtime.onInstalled.addListener(() => {
  createMenu();
  serial(setupEpisodes);
  serial(kickSync).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  createMenu();
  serial(setupEpisodes);
  serial(kickSync).catch(() => {});
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === WANT_MENU_ID) return serial(() => handleWantClick(info, tab));
  if (info.menuItemId !== MENU_ID) return undefined;
  return serial(() => handleMenuClick(info, tab));
});
