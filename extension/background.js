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
